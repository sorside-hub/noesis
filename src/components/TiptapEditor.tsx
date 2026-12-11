import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import { useNoesis } from '../context/NoesisContext';
import { useEditorFormatState } from '../hooks/useEditorFormatState';
import { ManualNoteType, NoteType, TagSuggestionResult, WritingAssistAction } from '../types';
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Heading1,
  Heading2,
  Heading3,
  Quote,
  List,
  ListOrdered,
  Link as LinkIcon,
  Image as ImageIcon,
  Star,
  Copy,
  MoreVertical,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Check,
  Trash2,
  PanelRight,
  PanelRightClose,
  Plus,
  X,
  ArrowUpRight,
  Sliders,
  Archive,
  BarChart2,
  FileText,
  Sparkles,
  Database,
  Feather,
  Loader2,
  Undo2,
  Redo2,
  MessageSquareText,
  Search,
  BookOpen,
  Globe,
  Pencil,
  FolderKanban,
} from 'lucide-react';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { fetchAllVectorEmbeddings, VectorMapResult } from '../lib/supabase';
import { cleanTextForEmbedding } from '../lib/cloudflareEmbedding';
import {
  computeRelatedNoteSuggestions,
  collectWorkspaceTags,
  requestSuggestTags,
  requestSuggestTitle,
  MAX_AI_TAGS_PER_ITEM,
} from '../lib/discoverAi';
import { TagSuggestionsPanel } from './TagSuggestionsPanel';
import { BookMetadataPanel } from './BookMetadataPanel';
import { WikilinkMenu, WikilinkCandidate } from './WikilinkMenu';
import {
  WikilinkTriggerMatch,
  applyWikilinkOnSelectionOrCursor,
  detectWikilinkTrigger,
  extractWikilinksFromHtml,
  hasWikilinkToTarget,
  insertWikilinkAtRange,
  isWikilinkAllowedUri,
  parseWikilinkHref,
} from '../lib/wikilinks';
import {
  applyWebLinkToEditor,
  computeFloatingPopoverStyle,
  formatWebUrlDisplay,
  normalizeWebUrl,
} from '../lib/webLinks';
import {
  EditorAiSheet,
  SlashCommandMenu,
  SlashCommandItem,
  SlashTriggerMatch,
  EditorAiSnapshot,
  captureEditorAiSnapshot,
  applyAiHtmlToEditor,
  detectSlashCommandTrigger,
} from './EditorAiAssistant';
import { useVirtualKeyboardOpen } from '../hooks/useVirtualKeyboardOpen';
import { useBackOverlay } from '../hooks/useBackOverlay';
import { MobileBottomSheet } from './MobileBottomSheet';
import { useScrollRestoration } from '../hooks/useScrollRestoration';
import { createTiptapClipboardProps, copyFormattedNoteToClipboard } from '../lib/tiptapClipboard';
import { FindInNoteExtension, findInNotePluginKey } from '../lib/tiptapFind';

interface TiptapEditorProps {
  isFullScreen?: boolean;
  onToggleFullScreen?: () => void;
}

export const TiptapEditor: React.FC<TiptapEditorProps> = () => {
  const {
    activeNote,
    updateNote,
    flushNoteSave,
    flushNoteOnExit,
    deleteNote,
    discardNoteIfEmpty,
    toggleFavoriteNote,
    toggleArchiveNote,
    linkRelatedNote,
    unlinkRelatedNote,
    notes,
    fragments,
    projects,
    approvedConnections,
    unlinkDiscoverConnection,
    openFragmentDrawer,
    openProject,
    setActiveNoteId,
    setActiveView,
    navigateBack,
    backTargetLabel,
    exitDeletedNote,
    startUpdateSynthesis,
    createNote,
    manualEmbedNote,
    manualRemoveEmbedNote,
    toggleExcludeNoteFromEmbed,
    isCloudflareConnected,
    isSupabaseConnected,
    openQuickJump,
  } = useNoesis();

  const proseScrollRef = useScrollRestoration<HTMLDivElement>(
    activeNote?.id ? `tiptap:${activeNote.id}` : null
  );

  const [title, setTitle] = useState(activeNote?.title || '');
  const [isGeneratingTitle, setIsGeneratingTitle] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const titleRef = React.useRef(title);
  titleRef.current = title;
  const [isEmbeddingLoading, setIsEmbeddingLoading] = useState(false);
  const [embedNotice, setEmbedNotice] = useState<string | null>(null);
  const [isEditorFocused, setIsEditorFocused] = useState(false);
  const isKeyboardOpen = useVirtualKeyboardOpen();
  const activeNoteIdRef = React.useRef(activeNote?.id);
  const blurTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushNoteSaveRef = React.useRef(flushNoteSave);
  flushNoteSaveRef.current = flushNoteSave;
  const flushNoteOnExitRef = React.useRef(flushNoteOnExit);
  flushNoteOnExitRef.current = flushNoteOnExit;
  const updateNoteRef = React.useRef(updateNote);
  updateNoteRef.current = updateNote;
  const notesRef = React.useRef(notes);
  notesRef.current = notes;
  const fragmentsRef = React.useRef(fragments);
  fragmentsRef.current = fragments;
  const setActiveNoteIdRef = React.useRef(setActiveNoteId);
  setActiveNoteIdRef.current = setActiveNoteId;
  const openFragmentDrawerRef = React.useRef(openFragmentDrawer);
  openFragmentDrawerRef.current = openFragmentDrawer;

  useEffect(() => {
    activeNoteIdRef.current = activeNote?.id;
  }, [activeNote?.id]);

  // When switching notes or leaving the editor, discard if empty or flush & auto-embed on exit
  useEffect(() => {
    return () => {
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current);
      }
      if (activeNoteIdRef.current) {
        const wasDiscarded = discardNoteIfEmpty(activeNoteIdRef.current);
        if (!wasDiscarded) {
          void flushNoteOnExitRef.current(activeNoteIdRef.current, true);
        }
      }
    };
  }, []);
  const [showLinkDialog, setShowLinkDialog] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkDialogMode, setLinkDialogMode] = useState<'url' | 'wikilink'>('url');
  const [wikilinkDialogQuery, setWikilinkDialogQuery] = useState('');
  const [showImageDialog, setShowImageDialog] = useState(false);
  const [imageCaption, setImageCaption] = useState('');
  const [copiedNotification, setCopiedNotification] = useState(false);
  const [showActionMenu, setShowActionMenu] = useState(false);
  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const [showFindBar, setShowFindBar] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findActiveIndex, setFindActiveIndex] = useState(0);
  const [findMatchCount, setFindMatchCount] = useState(0);
  const findInputRef = React.useRef<HTMLInputElement | null>(null);
  const shouldScrollToFindMatchRef = React.useRef(false);
  const [showInspector, setShowInspector] = useState(false);
  const [showMobileInspector, setShowMobileInspector] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'metadata' | 'related'>('metadata');
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  // Inspector states
  const [newTagInput, setNewTagInput] = useState('');
  const [sourceInput, setSourceInput] = useState(activeNote?.source || '');
  const [searchRelatedQuery, setSearchRelatedQuery] = useState('');
  const [showLinkSearchDropdown, setShowLinkSearchDropdown] = useState(false);
  const [vectorMap, setVectorMap] = useState<VectorMapResult | null>(null);
  const [isSuggestingTags, setIsSuggestingTags] = useState(false);
  const [tagSuggestError, setTagSuggestError] = useState<string | null>(null);
  const [tagSuggestResult, setTagSuggestResult] = useState<TagSuggestionResult | null>(null);
  const [pendingTagSuggestions, setPendingTagSuggestions] = useState<string[]>([]);
  const [showAiSheet, setShowAiSheet] = useState(false);
  const showAiSheetRef = React.useRef(false);
  showAiSheetRef.current = showAiSheet;
  const [aiInitialTab, setAiInitialTab] = useState<'edit' | 'ask'>('edit');
  const [aiSnapshot, setAiSnapshot] = useState<EditorAiSnapshot | null>(null);
  const [aiAutoRunAction, setAiAutoRunAction] = useState<WritingAssistAction | null>(null);
  const [slashTrigger, setSlashTrigger] = useState<SlashTriggerMatch | null>(null);
  const [wikilinkTrigger, setWikilinkTrigger] = useState<WikilinkTriggerMatch | null>(null);
  const [activeWikilinkPopover, setActiveWikilinkPopover] = useState<{
    kind: 'note' | 'fragment' | 'web';
    id: string;
    href?: string;
    title: string;
    coords: { left: number; top: number; bottom: number };
  } | null>(null);
  const [desktopSelectionCoords, setDesktopSelectionCoords] = useState<{
    left: number;
    top: number;
  } | null>(null);

  const closeFindBar = useCallback(() => {
    setShowFindBar(false);
    setFindQuery('');
    setFindActiveIndex(0);
    setFindMatchCount(0);
    shouldScrollToFindMatchRef.current = false;
  }, []);

  useBackOverlay(showMobileInspector, () => setShowMobileInspector(false), 'tiptap-mobile-inspector');
  useBackOverlay(showDeleteModal, () => setShowDeleteModal(false), 'tiptap-delete-modal');
  useBackOverlay(showLinkDialog, () => setShowLinkDialog(false), 'tiptap-link-dialog');
  useBackOverlay(showImageDialog, () => setShowImageDialog(false), 'tiptap-image-dialog');
  useBackOverlay(showActionMenu, () => setShowActionMenu(false), 'tiptap-action-menu');
  useBackOverlay(showTypeMenu, () => setShowTypeMenu(false), 'tiptap-type-menu');
  useBackOverlay(showFindBar, closeFindBar, 'tiptap-find-bar');
  useBackOverlay(showLinkSearchDropdown, () => setShowLinkSearchDropdown(false), 'tiptap-link-related-dropdown');

  // Lazy-load stored vector map when opening Link Note dropdown so Saran Terkait can use BGE-M3 vectors
  useEffect(() => {
    if (!showLinkSearchDropdown || vectorMap !== null || !isSupabaseConnected) return;
    fetchAllVectorEmbeddings()
      .then((res) => {
        if (res) setVectorMap(res);
      })
      .catch(console.warn);
  }, [showLinkSearchDropdown, vectorMap, isSupabaseConnected]);

  // Sync title, source, and reset inspector tab back to Metadata when switching notes
  useEffect(() => {
    if (activeNote) {
      setTitle(activeNote.title);
      setSourceInput(activeNote.source || '');
    }
    setInspectorTab('metadata');
    setShowTypeMenu(false);
    setShowActionMenu(false);
    closeFindBar();
    setShowLinkSearchDropdown(false);
    setSearchRelatedQuery('');
    setIsGeneratingTitle(false);
    setTitleError(null);
    setIsSuggestingTags(false);
    setTagSuggestError(null);
    setTagSuggestResult(null);
    setPendingTagSuggestions([]);
    setShowAiSheet(false);
    setAiInitialTab('edit');
    setAiSnapshot(null);
    setAiAutoRunAction(null);
    setSlashTrigger(null);
    setWikilinkTrigger(null);
    setActiveWikilinkPopover(null);
    setShowLinkDialog(false);
    setLinkDialogMode('url');
    setWikilinkDialogQuery('');
    setDesktopSelectionCoords(null);
  }, [activeNote?.id]);

  const clipboardProps = useMemo(
    () => createTiptapClipboardProps({ minHeadingLevel: 1, maxHeadingLevel: 3 }),
    []
  );

  const editor = useEditor({
    enableCoreExtensions: {
      clipboardTextSerializer: false,
    },
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3],
        },
      }),
      Underline,
      Link.configure({
        openOnClick: false,
        protocols: ['noesis'],
        isAllowedUri: (url, ctx) => isWikilinkAllowedUri(url, ctx.defaultValidate),
        HTMLAttributes: {
          class: 'text-[#9A3412] dark:text-[#EA580C] underline decoration-[#9A3412]/40 hover:decoration-[#9A3412]',
        },
      }),
      Placeholder.configure({
        placeholder: 'Write your thoughts, observations, or draft an essay...',
      }),
      FindInNoteExtension,
    ],
    content: activeNote?.content || '',
    editorProps: {
      attributes: {
        class:
          'tiptap max-w-none focus:outline-none min-h-[180px] md:min-h-[460px] text-[16px] leading-[1.85] text-[#292524] dark:text-[#E7E5E4] font-normal selection:bg-[#9A3412]/15 selection:text-[#9A3412] dark:selection:bg-[#C2410C]/30 dark:selection:text-[#FDBA74]',
      },
      scrollThreshold: { top: 24, right: 0, bottom: 32, left: 0 },
      scrollMargin: { top: 24, right: 0, bottom: 32, left: 0 },
      handleClick: (_view, _pos, event) => {
        const anchor = (event.target as HTMLElement | null)?.closest?.('a');
        if (!anchor) {
          setActiveWikilinkPopover(null);
          return false;
        }
        const rawHref = anchor.getAttribute('href');
        const parsed = parseWikilinkHref(rawHref);
        if (parsed) {
          event.preventDefault();
          if (event.metaKey || event.ctrlKey) {
            setActiveWikilinkPopover(null);
            if (parsed.kind === 'note') {
              setActiveNoteIdRef.current(parsed.id);
            } else {
              openFragmentDrawerRef.current(parsed.id);
            }
            return true;
          }
          const rect = anchor.getBoundingClientRect();
          const resolvedTitle =
            parsed.kind === 'note'
              ? notesRef.current.find((n) => n.id === parsed.id)?.title?.trim() ||
                anchor.textContent?.trim() ||
                'Untitled Note'
              : fragmentsRef.current.find((f) => f.id === parsed.id)?.title?.trim() ||
                anchor.textContent?.trim() ||
                'Untitled Fragment';

          setActiveWikilinkPopover({
            kind: parsed.kind,
            id: parsed.id,
            title: resolvedTitle,
            coords: { left: rect.left, top: rect.top, bottom: rect.bottom },
          });
          return false;
        }

        const safeWebHref = normalizeWebUrl(rawHref);
        if (safeWebHref) {
          event.preventDefault();
          const rect = anchor.getBoundingClientRect();
          setActiveWikilinkPopover({
            kind: 'web',
            id: safeWebHref,
            href: safeWebHref,
            title: formatWebUrlDisplay(safeWebHref),
            coords: { left: rect.left, top: rect.top, bottom: rect.bottom },
          });
          return false;
        }

        setActiveWikilinkPopover(null);
        return false;
      },
      ...clipboardProps,
    },
    onFocus: () => {
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current);
        blurTimeoutRef.current = null;
      }
      setIsEditorFocused(true);
    },
    onBlur: ({ editor: ed }) => {
      if (activeNoteIdRef.current) {
        flushNoteSaveRef.current(activeNoteIdRef.current);
      }
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current);
      }
      blurTimeoutRef.current = setTimeout(() => {
        if (!ed.isDestroyed && !ed.isFocused) {
          setIsEditorFocused(false);
          setDesktopSelectionCoords(null);
        }
      }, 140);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      const nextSlash = detectSlashCommandTrigger(ed);
      setSlashTrigger((prev) => {
        if (!prev && !nextSlash) return prev;
        if (prev && nextSlash && prev.from === nextSlash.from && prev.to === nextSlash.to && prev.query === nextSlash.query) {
          return prev;
        }
        return nextSlash;
      });
      const nextWikilink = detectWikilinkTrigger(ed);
      setWikilinkTrigger((prev) => {
        if (!prev && !nextWikilink) return prev;
        if (
          prev &&
          nextWikilink &&
          prev.from === nextWikilink.from &&
          prev.to === nextWikilink.to &&
          prev.query === nextWikilink.query
        ) {
          return prev;
        }
        return nextWikilink;
      });
      if (!ed.isActive('link')) {
        setActiveWikilinkPopover(null);
      }
      if (typeof window !== 'undefined' && window.innerWidth >= 768 && !ed.state.selection.empty) {
        try {
          const coords = ed.view.coordsAtPos(ed.state.selection.from);
          setDesktopSelectionCoords({ left: coords.left, top: coords.top });
        } catch {
          setDesktopSelectionCoords(null);
        }
      } else {
        setDesktopSelectionCoords((prev) => (prev === null ? prev : null));
      }
      if (showAiSheetRef.current) {
        setAiSnapshot(captureEditorAiSnapshot(ed));
      }
    },
    onUpdate: ({ editor }) => {
      setSlashTrigger(detectSlashCommandTrigger(editor));
      setWikilinkTrigger(detectWikilinkTrigger(editor));
      if (!editor.isActive('link')) {
        setActiveWikilinkPopover(null);
      }
      if (editor.state.selection.empty) {
        setDesktopSelectionCoords(null);
      }
      const findState = findInNotePluginKey.getState(editor.state);
      if (findState && findState.searchTerm) {
        setFindMatchCount(findState.matches.length);
        setFindActiveIndex(findState.activeIndex);
      }
      const currentId = activeNoteIdRef.current;
      if (currentId) {
        const html = editor.getHTML();
        const text = editor.getText();
        updateNoteRef.current(currentId, {
          content: html,
          excerpt: text.slice(0, 140) + (text.length > 140 ? '...' : ''),
        });
      }
    },
  });

  const formatState = useEditorFormatState(editor);

  useEffect(() => {
    if (!slashTrigger) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSlashTrigger(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slashTrigger]);

  const openFindBar = useCallback(() => {
    setShowActionMenu(false);
    setShowTypeMenu(false);
    if (editor && !editor.isDestroyed && !editor.state.selection.empty) {
      const selectedText = editor.state.doc
        .textBetween(editor.state.selection.from, editor.state.selection.to, ' ')
        .trim();
      if (selectedText && selectedText.length <= 64 && !selectedText.includes('\n')) {
        setFindQuery(selectedText);
        setFindActiveIndex(0);
        shouldScrollToFindMatchRef.current = true;
      }
    }
    setShowFindBar(true);
    requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  }, [editor]);

  const stepFindMatch = useCallback(
    (delta: number) => {
      if (findMatchCount <= 0) return;
      shouldScrollToFindMatchRef.current = true;
      setFindActiveIndex((prev) => (((prev + delta) % findMatchCount) + findMatchCount) % findMatchCount);
    },
    [findMatchCount]
  );

  // Ctrl+F / Cmd+F opens in-note find bar while editing a note
  useEffect(() => {
    if (!activeNote) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openFindBar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeNote?.id, openFindBar]);

  // Sync in-note search query & active match index to ProseMirror decorations (non-mutating)
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const term = showFindBar ? findQuery : '';
    const tr = editor.state.tr.setMeta(findInNotePluginKey, {
      searchTerm: term,
      activeIndex: findActiveIndex,
    });
    editor.view.dispatch(tr);

    const nextState = findInNotePluginKey.getState(editor.state);
    const count = nextState?.matches.length ?? 0;
    setFindMatchCount(count);
    if (nextState && count > 0 && nextState.activeIndex !== findActiveIndex) {
      setFindActiveIndex(nextState.activeIndex);
    }

    if (shouldScrollToFindMatchRef.current && term.trim() && count > 0) {
      shouldScrollToFindMatchRef.current = false;
      requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const activeEl = editor.view.dom.querySelector('.noesis-find-active') as HTMLElement | null;
        activeEl?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      });
    } else if (!term.trim() || count === 0) {
      shouldScrollToFindMatchRef.current = false;
    }
  }, [editor, showFindBar, findQuery, findActiveIndex, activeNote?.id]);

  // Keep wikilink popup coords synced when editor scrolls or mobile keyboard opens/resizes
  useEffect(() => {
    if (!wikilinkTrigger || !editor || editor.isDestroyed) return;
    const container = proseScrollRef.current;

    const refreshTriggerCoords = () => {
      if (!editor || editor.isDestroyed) return;
      try {
        const nextCoords = editor.view.coordsAtPos(wikilinkTrigger.to);
        setWikilinkTrigger((prev) => {
          if (!prev) return prev;
          if (
            Math.abs(prev.coords.left - nextCoords.left) < 1 &&
            Math.abs(prev.coords.top - nextCoords.top) < 1 &&
            Math.abs(prev.coords.bottom - nextCoords.bottom) < 1
          ) {
            return prev;
          }
          return {
            ...prev,
            coords: {
              left: nextCoords.left,
              top: nextCoords.top,
              bottom: nextCoords.bottom,
            },
          };
        });
      } catch {
        // Ignore transient selection coords errors
      }
    };

    const raf = requestAnimationFrame(refreshTriggerCoords);
    const vv = window.visualViewport;
    container?.addEventListener('scroll', refreshTriggerCoords, { passive: true });
    vv?.addEventListener('resize', refreshTriggerCoords);
    vv?.addEventListener('scroll', refreshTriggerCoords);
    window.addEventListener('resize', refreshTriggerCoords);

    return () => {
      cancelAnimationFrame(raf);
      container?.removeEventListener('scroll', refreshTriggerCoords);
      vv?.removeEventListener('resize', refreshTriggerCoords);
      vv?.removeEventListener('scroll', refreshTriggerCoords);
      window.removeEventListener('resize', refreshTriggerCoords);
    };
  }, [wikilinkTrigger?.from, wikilinkTrigger?.to, editor]);

  // Keep caret comfortably visible inside scroll container when mobile keyboard opens/resizes
  useEffect(() => {
    if (typeof window === 'undefined' || window.innerWidth >= 768) return;
    if (!isKeyboardOpen || !isEditorFocused || !editor || editor.isDestroyed) return;

    const container = proseScrollRef.current;
    if (!container) return;

    const adjustCaretVisibility = () => {
      if (!editor || editor.isDestroyed || !editor.isFocused) return;
      try {
        const coords = editor.view.coordsAtPos(editor.state.selection.head);
        const rect = container.getBoundingClientRect();
        const bottomMargin = 28;
        const topMargin = 20;
        if (coords.bottom > rect.bottom - bottomMargin) {
          container.scrollTop += coords.bottom - (rect.bottom - bottomMargin);
        } else if (coords.top < rect.top + topMargin) {
          container.scrollTop -= rect.top + topMargin - coords.top;
        }
      } catch {
        // Ignore transient selection coords errors
      }
    };

    const raf = requestAnimationFrame(adjustCaretVisibility);
    const timer = setTimeout(adjustCaretVisibility, 200);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', adjustCaretVisibility);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      vv?.removeEventListener('resize', adjustCaretVisibility);
    };
  }, [isKeyboardOpen, isEditorFocused, editor]);

  const openAiAssistant = useCallback(
    (autoAction?: WritingAssistAction | null, tab: 'edit' | 'ask' = 'edit') => {
      if (!editor || editor.isDestroyed) return;
      const snapshot = captureEditorAiSnapshot(editor);
      setSlashTrigger(null);
      setDesktopSelectionCoords(null);
      setAiSnapshot(snapshot);
      setAiInitialTab(tab);
      setAiAutoRunAction(autoAction ?? null);
      setShowAiSheet(true);
      editor.commands.blur();
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    [editor]
  );

  const handleSlashSelect = useCallback(
    (item: SlashCommandItem) => {
      if (!editor || editor.isDestroyed || !slashTrigger) return;
      editor
        .chain()
        .focus()
        .deleteRange({ from: slashTrigger.from, to: slashTrigger.to })
        .run();
      const snapshot = captureEditorAiSnapshot(editor);
      setSlashTrigger(null);
      setDesktopSelectionCoords(null);
      setAiSnapshot(snapshot);
      if (item.action === 'open_ask') {
        setAiInitialTab('ask');
        setAiAutoRunAction(null);
      } else {
        setAiInitialTab('edit');
        setAiAutoRunAction(item.action === 'open_prompt' ? null : item.action);
      }
      setShowAiSheet(true);
      editor.commands.blur();
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    [editor, slashTrigger]
  );

  const handleWikilinkSelect = useCallback(
    (candidate: WikilinkCandidate) => {
      if (!editor || editor.isDestroyed || !wikilinkTrigger) return;
      insertWikilinkAtRange(
        editor,
        { from: wikilinkTrigger.from, to: wikilinkTrigger.to },
        candidate
      );
      setWikilinkTrigger(null);
    },
    [editor, wikilinkTrigger]
  );

  const handleOpenWikilinkTarget = useCallback(
    (kind: 'note' | 'fragment', id: string) => {
      setActiveWikilinkPopover(null);
      if (kind === 'note') {
        setActiveNoteId(id);
      } else {
        openFragmentDrawer(id);
      }
    },
    [setActiveNoteId, openFragmentDrawer]
  );

  // When activeNote changes externally, update editor content
  useEffect(() => {
    if (editor && activeNote && editor.getHTML() !== activeNote.content) {
      editor.commands.setContent(activeNote.content || '<p></p>');
    }
  }, [activeNote?.id, editor]);

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newTitle = e.target.value;
    setTitle(newTitle);
    if (titleError) setTitleError(null);
    if (activeNote) {
      updateNote(activeNote.id, { title: newTitle });
    }
  };

  const handleTitleBlur = () => {
    if (activeNote) {
      if (title !== activeNote.title) {
        updateNote(activeNote.id, { title });
      }
      flushNoteSave(activeNote.id);
    }
  };

  const handleGenerateTitle = async () => {
    if (!activeNote || isGeneratingTitle) return;
    const targetNoteId = activeNote.id;
    const titleAtStart = titleRef.current;
    const rawHtml = editor ? editor.getHTML() : activeNote.content;
    const plainContent = rawHtml
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (plainContent.length < 6) {
      setTitleError('Tulis isi catatan dulu (minimal beberapa kata) sebelum membuat judul otomatis.');
      return;
    }

    setIsGeneratingTitle(true);
    setTitleError(null);

    try {
      const res = await requestSuggestTitle({
        kind: 'note',
        content: rawHtml,
        currentTitle: titleAtStart.trim() || undefined,
        source: sourceInput.trim() || undefined,
        itemType: activeNote.type,
        tags: activeNote.tags,
      });

      if (activeNoteIdRef.current !== targetNoteId) return;
      if (titleRef.current !== titleAtStart) return;

      if (res.title) {
        setTitle(res.title);
        updateNoteRef.current(targetNoteId, { title: res.title });
        flushNoteSaveRef.current(targetNoteId);
      }
    } catch (err: any) {
      if (activeNoteIdRef.current !== targetNoteId) return;
      setTitleError(err?.message || 'Gagal membuat judul otomatis.');
    } finally {
      if (activeNoteIdRef.current === targetNoteId) {
        setIsGeneratingTitle(false);
      }
    }
  };

  const handleTriggerEmbed = async () => {
    if (!activeNote) return;
    setIsEmbeddingLoading(true);
    setEmbedNotice(null);
    const ok = await manualEmbedNote(activeNote.id);
    setIsEmbeddingLoading(false);
    if (ok) {
      setEmbedNotice('Embedding bge-m3 tersimpan!');
    } else {
      setEmbedNotice(
        isCloudflareConnected
          ? 'Gagal generate embedding'
          : 'Konfigurasi Cloudflare AI diperlukan di .env'
      );
    }
    setTimeout(() => setEmbedNotice(null), 3500);
  };

  const handleRemoveEmbed = async () => {
    if (!activeNote) return;
    setIsEmbeddingLoading(true);
    await manualRemoveEmbedNote(activeNote.id);
    setIsEmbeddingLoading(false);
    setEmbedNotice('Embedding vektor dihapus');
    setTimeout(() => setEmbedNotice(null), 3000);
  };

  const handleToggleExcludeEmbed = async () => {
    if (!activeNote || isEmbeddingLoading) return;
    const willExclude = !Boolean(activeNote.excludeFromEmbed);
    setIsEmbeddingLoading(true);
    setEmbedNotice(null);
    await toggleExcludeNoteFromEmbed(activeNote.id);
    setIsEmbeddingLoading(false);
    setEmbedNotice(
      willExclude
        ? 'Dikecualikan dari auto-embed & Discover'
        : 'Auto-embed diaktifkan kembali'
    );
    setTimeout(() => setEmbedNotice(null), 3500);
  };

  const handleOpenLinkDialog = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    const currentHref = (editor.getAttributes('link').href as string | undefined) || '';
    const isCurrentWikilink = Boolean(parseWikilinkHref(currentHref));
    setLinkError(null);
    setLinkLabel('');
    setWikilinkDialogQuery('');
    if (isCurrentWikilink) {
      setLinkDialogMode('wikilink');
      setLinkUrl('');
    } else {
      setLinkDialogMode('url');
      setLinkUrl(currentHref);
    }
    setActiveWikilinkPopover(null);
    setShowLinkDialog(true);
  }, [editor]);

  const handleSetLink = useCallback(() => {
    if (!editor) return;
    const result = applyWebLinkToEditor(editor, linkUrl, linkLabel);
    if (!result.ok) {
      setLinkError(result.error || 'URL tidak valid');
      return;
    }
    setLinkUrl('');
    setLinkLabel('');
    setLinkError(null);
    setShowLinkDialog(false);
  }, [editor, linkUrl, linkLabel]);

  const handleInsertMockImage = () => {
    if (!editor) return;
    const caption = imageCaption.trim() || 'Archival Study, Noesis Library';
    const figureHtml = `
      <figure class="my-6 border border-[#E8E2D8] dark:border-[#2F2B28] rounded-xl p-3 bg-[#FAF7F2] dark:bg-[#1E1C1A]">
        <div class="h-44 sm:h-56 w-full rounded-lg bg-[#ECE4DC] dark:bg-[#272422] flex flex-col items-center justify-center text-[#6B635B] dark:text-[#A8A196]">
          <span class="text-sm font-serif italic">${caption}</span>
          <span class="text-xs uppercase tracking-widest text-[#9C9388] mt-1 font-mono">Visual Plate · Fig. 1</span>
        </div>
        <figcaption class="text-xs font-serif italic text-center mt-2 text-[#6B635B] dark:text-[#A8A196]">${caption}</figcaption>
      </figure>
      <p></p>
    `;
    editor.chain().focus().insertContent(figureHtml).run();
    setImageCaption('');
    setShowImageDialog(false);
  };

  const handleCopyNote = async () => {
    setShowActionMenu(false);
    const currentHtml = editor ? editor.getHTML() : activeNote?.content || '';
    const copied = await copyFormattedNoteToClipboard({
      title: title || activeNote?.title || '',
      html: currentHtml,
      doc: editor?.state.doc ?? null,
    });
    if (copied) {
      setCopiedNotification(true);
      setTimeout(() => setCopiedNotification(false), 2200);
    }
  };

  const workspaceTags = useMemo(() => collectWorkspaceTags(notes, fragments, 100), [notes, fragments]);
  const workspaceTagSet = useMemo(() => new Set(workspaceTags), [workspaceTags]);

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNote || !newTagInput.trim()) return;
    const cleanTag = newTagInput.trim().toLowerCase().replace(/^#/, '');
    if (cleanTag && !activeNote.tags.includes(cleanTag)) {
      updateNote(activeNote.id, { tags: [...activeNote.tags, cleanTag] });
      setPendingTagSuggestions((prev) => prev.filter((t) => t !== cleanTag));
    }
    setNewTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    if (!activeNote) return;
    updateNote(activeNote.id, {
      tags: activeNote.tags.filter((t) => t !== tagToRemove),
    });
  };

  const handleSuggestTags = async () => {
    if (!activeNote || isSuggestingTags) return;
    setTagSuggestError(null);

    if (activeNote.tags.length >= MAX_AI_TAGS_PER_ITEM) {
      setTagSuggestError(
        `Tag sudah mencapai batas ideal (${MAX_AI_TAGS_PER_ITEM} tag). Hapus salah satu tag jika ingin saran baru.`
      );
      return;
    }

    const targetNoteId = activeNote.id;
    const currentHtml = editor ? editor.getHTML() : activeNote.content;

    setIsSuggestingTags(true);
    try {
      const res = await requestSuggestTags({
        kind: 'note',
        title,
        content: currentHtml,
        source: sourceInput,
        itemType: activeNote.type,
        currentTags: activeNote.tags,
        existingTags: workspaceTags,
        maxSuggestions: Math.min(3, MAX_AI_TAGS_PER_ITEM - activeNote.tags.length),
        maxTotalTags: MAX_AI_TAGS_PER_ITEM,
      });

      if (activeNoteIdRef.current !== targetNoteId) return;

      const existingSet = new Set(activeNote.tags.map((t) => t.toLowerCase()));
      const filtered = (res.suggestedTags || []).filter((t) => !existingSet.has(t.toLowerCase()));
      setTagSuggestResult(res);
      setPendingTagSuggestions(filtered);
    } catch (err: any) {
      if (activeNoteIdRef.current !== targetNoteId) return;
      setTagSuggestError(err?.message || 'Gagal meminta saran tag AI.');
    } finally {
      if (activeNoteIdRef.current === targetNoteId) {
        setIsSuggestingTags(false);
      }
    }
  };

  const handleApplySuggestedTag = (tag: string) => {
    if (!activeNote) return;
    if (!activeNote.tags.includes(tag)) {
      updateNote(activeNote.id, { tags: [...activeNote.tags, tag] });
    }
    setPendingTagSuggestions((prev) => prev.filter((t) => t !== tag));
  };

  const handleApplyAllSuggestedTags = () => {
    if (!activeNote || pendingTagSuggestions.length === 0) return;
    const merged = [...activeNote.tags];
    for (const tag of pendingTagSuggestions) {
      if (!merged.includes(tag)) merged.push(tag);
    }
    updateNote(activeNote.id, { tags: merged });
    setPendingTagSuggestions([]);
  };

  const handleDismissTagSuggestions = () => {
    setTagSuggestResult(null);
    setPendingTagSuggestions([]);
  };

  const handleSaveSource = () => {
    if (!activeNote) return;
    updateNote(activeNote.id, { source: sourceInput.trim() || undefined });
  };

  const handleTypeChange = (newType: ManualNoteType) => {
    if (!activeNote || activeNote.type === 'synthesis') return;
    updateNote(activeNote.id, { type: newType });
  };

  // Format date helper: "09/11/2026" (DD/MM/YYYY)
  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  };

  // Related notes computations (Option A: deduplicated manual/Discover + outgoing wikilinks + incoming backlinks)
  const manualRelatedNoteIdSet = useMemo(
    () => new Set(activeNote?.relatedNoteIds || []),
    [activeNote?.relatedNoteIds]
  );

  const outgoingWikilinks = useMemo(
    () => extractWikilinksFromHtml(activeNote?.content),
    [activeNote?.content]
  );

  const outgoingNoteWikilinkIdSet = useMemo(() => {
    const set = new Set<string>();
    if (!activeNote) return set;
    for (const item of outgoingWikilinks) {
      if (item.kind === 'note' && item.id !== activeNote.id) {
        set.add(item.id);
      }
    }
    return set;
  }, [outgoingWikilinks, activeNote]);

  const outgoingFragmentWikilinkIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of outgoingWikilinks) {
      if (item.kind === 'fragment') {
        set.add(item.id);
      }
    }
    return set;
  }, [outgoingWikilinks]);

  const discoverFragmentIdSet = useMemo(() => {
    const set = new Set<string>();
    if (!activeNote || approvedConnections.length === 0) return set;
    for (const pairKey of approvedConnections) {
      const [idA, idB] = pairKey.split('::');
      if (idA === activeNote.id) set.add(idB);
      else if (idB === activeNote.id) set.add(idA);
    }
    return set;
  }, [activeNote, approvedConnections]);

  const noteStats = useMemo(() => {
    const plain = cleanTextForEmbedding(activeNote?.content || '').trim();
    const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
    const chars = plain.length;
    const readingMinutes = words > 0 ? Math.max(1, Math.ceil(words / 200)) : 0;
    return { words, chars, readingMinutes };
  }, [activeNote?.content]);

  const usedInProjects = useMemo(() => {
    if (!activeNote) return [];
    return projects.filter((p) => Array.isArray(p.noteIds) && p.noteIds.includes(activeNote.id));
  }, [activeNote, projects]);

  const combinedRelatedNotes = useMemo(() => {
    if (!activeNote) return [];
    const seen = new Set<string>();
    const list: {
      note: (typeof notes)[number];
      isManualOrDiscover: boolean;
      isFromWikilink: boolean;
    }[] = [];

    for (const n of notes) {
      if (n.id === activeNote.id) continue;
      const isManualOrDiscover = manualRelatedNoteIdSet.has(n.id);
      const isFromWikilink = outgoingNoteWikilinkIdSet.has(n.id);
      if ((isManualOrDiscover || isFromWikilink) && !seen.has(n.id)) {
        seen.add(n.id);
        list.push({ note: n, isManualOrDiscover, isFromWikilink });
      }
    }
    return list;
  }, [activeNote, notes, manualRelatedNoteIdSet, outgoingNoteWikilinkIdSet]);

  const combinedRelatedFragments = useMemo(() => {
    if (!activeNote) return [];
    const seen = new Set<string>();
    const list: {
      fragment: (typeof fragments)[number];
      isFromDiscover: boolean;
      isFromWikilink: boolean;
    }[] = [];

    for (const f of fragments) {
      const isFromDiscover = discoverFragmentIdSet.has(f.id);
      const isFromWikilink = outgoingFragmentWikilinkIdSet.has(f.id);
      if ((isFromDiscover || isFromWikilink) && !seen.has(f.id)) {
        seen.add(f.id);
        list.push({ fragment: f, isFromDiscover, isFromWikilink });
      }
    }
    return list;
  }, [activeNote, fragments, discoverFragmentIdSet, outgoingFragmentWikilinkIdSet]);

  const backlinkNotes = useMemo(() => {
    if (!activeNote) return [];
    return notes.filter(
      (n) =>
        !n.archived &&
        n.id !== activeNote.id &&
        hasWikilinkToTarget(n.content, 'note', activeNote.id)
    );
  }, [activeNote, notes]);

  const totalRelatedCount =
    combinedRelatedNotes.length + combinedRelatedFragments.length + backlinkNotes.length;

  const linkDialogCandidates = useMemo(() => {
    if (!showLinkDialog || linkDialogMode !== 'wikilink') return [];
    const q = wikilinkDialogQuery.trim().toLowerCase();
    const noteCandidates = notes
      .filter((n) => !n.archived && n.id !== activeNote?.id)
      .filter((n) => !q || (n.title || '').toLowerCase().includes(q) || n.tags.some((t) => t.toLowerCase().includes(q)))
      .map((n) => ({
        kind: 'note' as const,
        id: n.id,
        title: n.title?.trim() || 'Untitled Note',
        sublabel: `Note · ${n.type}`,
        updatedAt: n.updatedAt || n.createdAt,
      }));
    const fragCandidates = fragments
      .filter((f) => !q || (f.title || '').toLowerCase().includes(q) || (f.content || '').toLowerCase().includes(q))
      .map((f) => ({
        kind: 'fragment' as const,
        id: f.id,
        title: f.title?.trim() || 'Untitled Fragment',
        sublabel: `Fragment · ${f.type}`,
        updatedAt: f.updatedAt || f.date,
      }));
    return [...noteCandidates, ...fragCandidates]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 12);
  }, [showLinkDialog, linkDialogMode, wikilinkDialogQuery, notes, fragments, activeNote?.id]);

  const unlinkedNotes = useMemo(() => {
    if (!activeNote) return [];
    return notes.filter(
      (n) => n.id !== activeNote.id && !activeNote.relatedNoteIds?.includes(n.id)
    );
  }, [activeNote, notes]);

  const filteredUnlinkedNotes = useMemo(() => {
    if (!searchRelatedQuery.trim()) return unlinkedNotes;
    const q = searchRelatedQuery.toLowerCase();
    return unlinkedNotes.filter(
      (n) => n.title.toLowerCase().includes(q) || n.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [unlinkedNotes, searchRelatedQuery]);

  // Optional click-to-link suggestions (top 4 closest unlinked notes)
  const suggestedRelatedNotes = useMemo(() => {
    if (!activeNote || unlinkedNotes.length === 0) return [];
    return computeRelatedNoteSuggestions(activeNote, unlinkedNotes, vectorMap, 4);
  }, [activeNote, unlinkedNotes, vectorMap]);

  if (!activeNote || !editor) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#FAF7F2] dark:bg-[#151413]">
        <div className="w-14 h-14 rounded-2xl bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] flex items-center justify-center mb-4 shadow-2xs">
          <Feather size={24} />
        </div>
        <h3 className="font-serif text-2xl font-medium text-[#221F1D] dark:text-[#EDE8E1] mb-1.5">
          {notes.length === 0 ? 'Belum Ada Catatan' : 'Pilih Catatan untuk Diedit'}
        </h3>
        <p className="text-xs sm:text-sm text-[#6B635B] dark:text-[#A8A196] max-w-sm mb-6 leading-relaxed font-normal">
          {notes.length === 0
            ? 'Mulai tuangkan pemikiran, ide, atau kutipan pertamamu ke dalam catatan baru.'
            : 'Pilih salah satu catatan dari daftar atau buat catatan baru untuk mulai menulis.'}
        </p>
        <button
          onClick={() => {
            const newId = createNote();
            setActiveNoteId(newId);
          }}
          className="px-5 py-2.5 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors shadow-xs flex items-center gap-2"
        >
          <Feather size={14} />
          <span>Tulis Catatan Baru</span>
        </button>
      </div>
    );
  }

  const getTypeStyle = (t: NoteType) => {
    switch (t) {
      case 'reference':
        return 'text-[#1E3A8A] dark:text-[#60A5FA] bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/50';
      case 'thought':
        return 'text-[#9A3412] dark:text-[#EA580C] bg-[#FED7AA]/30 dark:bg-[#431407]/40 border-[#FED7AA] dark:border-[#431407]';
      case 'idea':
        return 'text-[#B45309] dark:text-[#F59E0B] bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/50';
      case 'synthesis':
        return 'text-[#6D28D9] dark:text-[#A78BFA] bg-violet-50 dark:bg-violet-950/40 border-violet-200 dark:border-violet-900/50';
    }
  };

  return (
    <div
      className="flex-1 flex h-full bg-[#FAF7F2] dark:bg-[#151413] relative overflow-hidden"
      onClick={() => {
        setShowActionMenu(false);
        setShowTypeMenu(false);
      }}
    >
      {/* Main Center Canvas */}
      <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden">
        {/* Top Header Bar */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-6 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 border-b border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2]/90 dark:bg-[#151413]/90 backdrop-blur-sm z-10 shrink-0">
          {/* Left: Library Back Navigation & Note Type */}
          <div className="flex items-center gap-1.5 sm:gap-2 text-xs min-w-0">
            <button
              type="button"
              onClick={() => navigateBack()}
              aria-label={`Kembali ke ${backTargetLabel}`}
              title={`Return to ${backTargetLabel}`}
              className="flex items-center gap-1 p-1 sm:p-0 -ml-1 sm:ml-0 rounded-lg sm:rounded-none font-medium text-[#9A3412] dark:text-[#EA580C] hover:bg-[#ECE4DC]/70 dark:hover:bg-[#272422]/70 sm:hover:bg-transparent sm:dark:hover:bg-transparent sm:hover:underline transition-colors shrink-0 cursor-pointer"
            >
              <ChevronLeft size={18} className="sm:w-4 sm:h-4" />
              <span className="hidden sm:inline">{backTargetLabel}</span>
            </button>

            <span className="hidden sm:inline text-[#9C9388] shrink-0">/</span>

            {activeNote.type === 'synthesis' ? (
              <span
                title="Synthesis (otomatis dari Discover)"
                className={`inline-flex items-center gap-1 text-[10px] uppercase font-mono tracking-wider px-2 py-0.5 rounded border shrink-0 ${getTypeStyle(
                  'synthesis'
                )}`}
              >
                <Sparkles size={10} />
                <span>synthesis</span>
              </span>
            ) : (
              <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => {
                    setShowActionMenu(false);
                    setShowTypeMenu((prev) => !prev);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={showTypeMenu}
                  title="Ubah kategori catatan"
                  className={`inline-flex items-center gap-1 text-[10px] uppercase font-mono tracking-wider px-2 py-0.5 rounded border cursor-pointer transition-all hover:opacity-90 active:scale-[0.98] ${getTypeStyle(
                    activeNote.type || 'thought'
                  )}`}
                >
                  {activeNote.type === 'reference' && activeNote.bookMeta && <BookOpen size={10} />}
                  <span className="truncate max-w-[116px] sm:max-w-none">
                    {activeNote.type === 'reference' && activeNote.bookMeta
                      ? 'reference · buku'
                      : activeNote.type || 'thought'}
                  </span>
                  <ChevronDown
                    size={11}
                    className={`opacity-75 shrink-0 transition-transform duration-150 ${
                      showTypeMenu ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showTypeMenu && (
                  <div
                    role="menu"
                    className="absolute left-0 mt-2 w-44 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xl py-1.5 z-30 animate-in fade-in zoom-in-95 duration-150"
                  >
                    <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9C9388] border-b border-[#E8E2D8]/60 dark:border-[#2F2B28]/60 mb-1">
                      Kategori Catatan
                    </div>
                    {(['thought', 'reference', 'idea'] as ManualNoteType[]).map((t) => {
                      const isSelected = (activeNote.type || 'thought') === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            handleTypeChange(t);
                            setShowTypeMenu(false);
                          }}
                          className={`w-full px-3 py-1.5 text-xs flex items-center justify-between gap-2 hover:bg-[#FAF7F2] dark:hover:bg-[#272422] text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'text-[#221F1D] dark:text-[#EDE8E1] font-medium'
                              : 'text-[#6B635B] dark:text-[#A8A196]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <span className={`inline-block w-2 h-2 rounded-full border ${getTypeStyle(t)}`} />
                            <span className="font-mono uppercase tracking-wider text-[11px]">{t}</span>
                          </span>
                          {isSelected && (
                            <Check size={13} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Embedding Status Dot, Favorite, Document Actions Menu, and Drawer Toggle */}
          <div
            className="flex items-center gap-1.5 shrink-0"
            onClick={(e) => {
              e.stopPropagation();
              setShowTypeMenu(false);
            }}
          >
            {/* Embedding Status Indicator (Dot or X when excluded) */}
            {(() => {
              if (activeNote.excludeFromEmbed) {
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setInspectorTab('metadata');
                      if (typeof window !== 'undefined' && window.innerWidth >= 768) {
                        setShowInspector(true);
                      } else {
                        setShowMobileInspector(true);
                      }
                    }}
                    title="Auto-embed dikecualikan — Klik untuk atur di Metadata"
                    className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors text-[#9C9388] dark:text-[#736C62] group cursor-pointer"
                  >
                    <X
                      size={13}
                      strokeWidth={2.5}
                      className={isEmbeddingLoading ? 'animate-spin' : ''}
                    />
                    <span className="hidden sm:inline text-[11px] font-mono text-[#9C9388] dark:text-[#736C62] group-hover:text-[#221F1D] dark:group-hover:text-[#EDE8E1] transition-colors">
                      Excluded
                    </span>
                  </button>
                );
              }

              const getEmbedStatus = () => {
                if (!activeNote.embeddedAt) {
                  return {
                    label: 'Not Embedded',
                    dotClass: 'bg-stone-400 dark:bg-stone-500',
                    pulse: false,
                    tooltip: 'Status Embedding: Belum Ter-embed',
                  };
                }
                const isOutdated =
                  activeNote.updatedAt &&
                  new Date(activeNote.updatedAt).getTime() - new Date(activeNote.embeddedAt).getTime() > 3000;
                if (isOutdated) {
                  return {
                    label: 'Needs Update',
                    dotClass: 'bg-amber-500 shadow-xs shadow-amber-500/50',
                    pulse: true,
                    tooltip: 'Status Embedding: Butuh Update (Disunting)',
                  };
                }
                return {
                  label: 'Synced & Embedded',
                  dotClass: 'bg-emerald-500 shadow-xs shadow-emerald-500/50',
                  pulse: false,
                  tooltip: 'Status Embedding: Synced & Embedded (Up-to-date)',
                };
              };
              const status = getEmbedStatus();

              return (
                <button
                  type="button"
                  onClick={handleTriggerEmbed}
                  disabled={isEmbeddingLoading}
                  title={`${status.tooltip} — Klik untuk ${activeNote.embeddedAt ? 're-sync' : 'embed'}`}
                  className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors text-[#6B635B] dark:text-[#A8A196] group cursor-pointer"
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${status.dotClass} ${
                      isEmbeddingLoading ? 'animate-ping' : status.pulse ? 'animate-pulse' : ''
                    }`}
                  />
                  <span className="hidden sm:inline text-[11px] font-mono text-[#9C9388] dark:text-[#736C62] group-hover:text-[#221F1D] dark:group-hover:text-[#EDE8E1] transition-colors">
                    {status.label}
                  </span>
                </button>
              );
            })()}

            {/* Ask Noesis Copilot Quick Trigger (accessible even when mobile keyboard is closed) */}
            <button
              type="button"
              onClick={() => {
                if (showAiSheet && aiInitialTab === 'ask') {
                  setShowAiSheet(false);
                } else {
                  openAiAssistant(null, 'ask');
                }
              }}
              aria-label="Ask Noesis Copilot"
              title="Ask Noesis (Copilot)"
              className={`px-2 py-1.5 rounded-lg transition-colors flex items-center gap-1 cursor-pointer ${
                showAiSheet && aiInitialTab === 'ask'
                  ? 'bg-[#9A3412] dark:bg-[#EA580C] text-white'
                  : 'text-[#9A3412] dark:text-[#EA580C] bg-[#9A3412]/10 dark:bg-[#EA580C]/15 hover:bg-[#9A3412]/15 dark:hover:bg-[#EA580C]/25'
              }`}
            >
              <MessageSquareText size={14} />
              <span className="text-[11px] font-medium leading-none">Ask</span>
            </button>

            {/* 1. Quick Jump Search Trigger (Icon only) */}
            <button
              type="button"
              onClick={openQuickJump}
              aria-label="Quick Jump"
              title="Quick Jump (Ctrl+K)"
              className="p-1.5 rounded-lg text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors"
            >
              <Search size={16} />
            </button>

            {/* 2. Document Actions Menu */}
            <div className="relative">
              <button
                onClick={() => setShowActionMenu((prev) => !prev)}
                aria-label="Document actions"
                title="Document Actions"
                className="p-1.5 rounded-lg text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors"
              >
                <MoreVertical size={16} />
              </button>

              {showActionMenu && (
                <div className="absolute right-0 mt-2 w-48 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xl py-1.5 z-30 animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9C9388] border-b border-[#E8E2D8]/60 dark:border-[#2F2B28]/60 mb-1">
                    Document Actions
                  </div>

                  {activeNote.type === 'synthesis' && (
                    <button
                      onClick={() => {
                        setShowActionMenu(false);
                        startUpdateSynthesis(activeNote.id);
                      }}
                      className="w-full px-3 py-1.5 text-xs flex items-center gap-2 text-[#6D28D9] dark:text-[#A78BFA] hover:bg-violet-50 dark:hover:bg-violet-950/30 text-left transition-colors font-medium"
                    >
                      <Sparkles size={14} />
                      <span>Perbarui Sintesis</span>
                    </button>
                  )}

                  <button
                    onClick={() => {
                      toggleFavoriteNote(activeNote.id);
                      setShowActionMenu(false);
                    }}
                    className={`w-full px-3 py-1.5 text-xs flex items-center gap-2 hover:bg-[#FAF7F2] dark:hover:bg-[#272422] text-left transition-colors ${
                      activeNote.favorite
                        ? 'text-[#B45309] dark:text-[#F59E0B] font-medium'
                        : 'text-[#6B635B] dark:text-[#A8A196]'
                    }`}
                  >
                    <Star size={14} fill={activeNote.favorite ? 'currentColor' : 'none'} />
                    <span>{activeNote.favorite ? 'Favorited' : 'Add to Favorites'}</span>
                  </button>

                  <button
                    onClick={() => {
                      toggleArchiveNote(activeNote.id);
                      setShowActionMenu(false);
                    }}
                    className="w-full px-3 py-1.5 text-xs flex items-center gap-2 text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2] dark:hover:bg-[#272422] text-left transition-colors"
                  >
                    <Archive size={14} />
                    <span>{activeNote.archived ? 'Unarchive Note' : 'Archive Note'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={openFindBar}
                    className="w-full px-3 py-1.5 text-xs flex items-center justify-between gap-2 text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2] dark:hover:bg-[#272422] text-left transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Search size={14} />
                      <span>Cari di catatan</span>
                    </span>
                    <span className="hidden sm:inline text-[10px] font-mono text-[#9C9388] dark:text-[#736C62]">
                      Ctrl+F
                    </span>
                  </button>

                  <button
                    onClick={handleCopyNote}
                    className="w-full px-3 py-1.5 text-xs flex items-center gap-2 text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2] dark:hover:bg-[#272422] text-left transition-colors"
                  >
                    <Copy size={14} />
                    <span>Copy Note</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowActionMenu(false);
                      setShowDeleteModal(true);
                    }}
                    className="w-full px-3 py-1.5 text-xs flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 text-left transition-colors border-t border-[#E8E2D8]/60 dark:border-[#2F2B28]/60 mt-1"
                  >
                    <Trash2 size={14} />
                    <span>Delete Note</span>
                  </button>
                </div>
              )}
            </div>

            {/* 3. Document Inspector Panel Toggle */}
            <button
              onClick={() => setShowInspector((prev) => !prev)}
              aria-label="Metadata"
              title="Metadata"
              className={`hidden md:flex p-1.5 rounded-lg transition-colors ${
                showInspector
                  ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                  : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#272422]'
              }`}
            >
              <Sliders size={16} />
            </button>

            {/* Mobile Inspector Trigger */}
            <button
              onClick={() => setShowMobileInspector(true)}
              aria-label="Metadata"
              title="Metadata"
              className="md:hidden p-1.5 rounded-lg text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC]"
            >
              <Sliders size={16} />
            </button>
          </div>
        </div>

        {/* Collapsible In-Note Find Bar */}
        {showFindBar && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-6 py-2 border-b border-[#E8E2D8] dark:border-[#2F2B28] bg-[#F5EFEB]/95 dark:bg-[#1E1C1A]/95 backdrop-blur-sm z-10 shrink-0"
          >
            <div className="flex-1 min-w-0 max-w-md flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#151413] border border-[#E8E2D8] dark:border-[#2F2B28] focus-within:border-[#9A3412] dark:focus-within:border-[#EA580C] transition-colors">
              <Search size={14} className="text-[#9C9388] dark:text-[#736C62] shrink-0" />
              <input
                ref={findInputRef}
                type="text"
                value={findQuery}
                onChange={(e) => {
                  shouldScrollToFindMatchRef.current = true;
                  setFindQuery(e.target.value);
                  setFindActiveIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    stepFindMatch(e.shiftKey ? -1 : 1);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    closeFindBar();
                    editor?.commands.focus();
                  }
                }}
                placeholder="Cari kata di catatan..."
                aria-label="Cari kata di catatan"
                className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] dark:placeholder:text-[#736C62] focus:outline-none"
              />
              {findQuery.trim().length > 0 && (
                <span
                  className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                    findMatchCount === 0
                      ? 'text-[#B45309] dark:text-[#F59E0B]'
                      : 'text-[#6B635B] dark:text-[#A8A196]'
                  }`}
                >
                  {findMatchCount === 0 ? '0 hasil' : `${findActiveIndex + 1}/${findMatchCount}`}
                </span>
              )}
            </div>

            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
              <button
                type="button"
                onClick={() => stepFindMatch(-1)}
                disabled={findMatchCount === 0}
                aria-label="Hasil sebelumnya"
                title="Sebelumnya (Shift+Enter)"
                className="p-2 sm:p-1.5 rounded-lg text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <ChevronUp size={16} />
              </button>
              <button
                type="button"
                onClick={() => stepFindMatch(1)}
                disabled={findMatchCount === 0}
                aria-label="Hasil berikutnya"
                title="Berikutnya (Enter)"
                className="p-2 sm:p-1.5 rounded-lg text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <ChevronDown size={16} />
              </button>
              <button
                type="button"
                onClick={closeFindBar}
                aria-label="Tutup pencarian catatan"
                title="Tutup (Esc)"
                className="p-2 sm:p-1.5 rounded-lg text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Note Copied Toast */}
        {copiedNotification && (
          <div className="absolute top-14 right-6 z-30 text-xs bg-[#221F1D] dark:bg-[#EDE8E1] text-white dark:text-[#151413] px-3 py-1.5 rounded-lg shadow-lg animate-in fade-in duration-200">
            Note copied to clipboard
          </div>
        )}

        {/* Desktop Minimal Formatting Toolbar (Hidden on Mobile) */}
        {(() => {
          const btnPadding = 'p-1.5';
          const mobileBtnPadding = 'p-2 shrink-0';
          const keepFocus = (e: React.MouseEvent) => e.preventDefault();
          const renderToolbarButtons = (isMobileBar: boolean) => {
            const pad = isMobileBar ? mobileBtnPadding : btnPadding;
            const iconSize = isMobileBar ? 16 : 14;
            return (
              <>
                {/* Undo & Redo at leftmost corner */}
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().undo().run()}
                  disabled={!formatState.canUndo}
                  aria-label="Undo"
                  title="Undo"
                  className={`${pad} rounded text-xs transition-colors text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C] disabled:opacity-35 disabled:pointer-events-none`}
                >
                  <Undo2 size={iconSize} />
                </button>
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().redo().run()}
                  disabled={!formatState.canRedo}
                  aria-label="Redo"
                  title="Redo"
                  className={`${pad} rounded text-xs transition-colors text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C] disabled:opacity-35 disabled:pointer-events-none`}
                >
                  <Redo2 size={iconSize} />
                </button>

                <span className="w-px h-4 bg-[#E8E2D8] dark:bg-[#332F2C] mx-1 shrink-0" />

                {/* Inline AI Writing Companion */}
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => openAiAssistant()}
                  aria-label="AI Pendamping Menulis"
                  title="AI Pendamping Menulis (atau ketik / di baris baru)"
                  className={`${
                    isMobileBar ? 'px-2.5 py-1.5 shrink-0' : 'px-2 py-1'
                  } rounded text-xs font-medium transition-colors inline-flex items-center gap-1 text-[#9A3412] dark:text-[#EA580C] bg-[#9A3412]/10 dark:bg-[#EA580C]/15 hover:bg-[#9A3412]/15 dark:hover:bg-[#EA580C]/25 cursor-pointer`}
                >
                  <Sparkles size={isMobileBar ? 14 : 13} />
                  <span className="text-[11px] leading-none">AI</span>
                </button>

                <span className="w-px h-4 bg-[#E8E2D8] dark:bg-[#332F2C] mx-1 shrink-0" />

                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().toggleBold().run()}
                  aria-label="Bold"
                  className={`${pad} rounded text-xs font-semibold transition-colors ${
                    formatState.bold
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <Bold size={iconSize} />
                </button>
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().toggleItalic().run()}
                  aria-label="Italic"
                  className={`${pad} rounded text-xs transition-colors ${
                    formatState.italic
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <Italic size={iconSize} />
                </button>
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().toggleUnderline().run()}
                  aria-label="Underline"
                  className={`${pad} rounded text-xs transition-colors ${
                    formatState.underline
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <UnderlineIcon size={iconSize} />
                </button>

                <span className="w-px h-4 bg-[#E8E2D8] dark:bg-[#332F2C] mx-1 shrink-0" />

                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
                  aria-label="Heading 1"
                  className={`${pad} rounded text-xs font-serif transition-colors ${
                    formatState.h1
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <Heading1 size={iconSize} />
                </button>
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                  aria-label="Heading 2"
                  className={`${pad} rounded text-xs font-serif transition-colors ${
                    formatState.h2
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <Heading2 size={iconSize} />
                </button>
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
                  aria-label="Heading 3"
                  className={`${pad} rounded text-xs font-serif transition-colors ${
                    formatState.h3
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <Heading3 size={iconSize} />
                </button>

                <span className="w-px h-4 bg-[#E8E2D8] dark:bg-[#332F2C] mx-1 shrink-0" />

                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().toggleBlockquote().run()}
                  aria-label="Blockquote"
                  className={`${pad} rounded text-xs transition-colors ${
                    formatState.blockquote
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <Quote size={iconSize} />
                </button>
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().toggleBulletList().run()}
                  aria-label="Bullet list"
                  className={`${pad} rounded text-xs transition-colors ${
                    formatState.bulletList
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <List size={iconSize} />
                </button>
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => editor.chain().focus().toggleOrderedList().run()}
                  aria-label="Numbered list"
                  className={`${pad} rounded text-xs transition-colors ${
                    formatState.orderedList
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <ListOrdered size={iconSize} />
                </button>

                <span className="w-px h-4 bg-[#E8E2D8] dark:bg-[#332F2C] mx-1 shrink-0" />

                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={handleOpenLinkDialog}
                  aria-label="Add link"
                  className={`${pad} rounded text-xs transition-colors ${
                    formatState.link
                      ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413]'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C]'
                  }`}
                >
                  <LinkIcon size={iconSize} />
                </button>
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={() => setShowImageDialog(true)}
                  aria-label="Insert image"
                  className={`${pad} rounded text-xs text-[#6B635B] dark:text-[#A8A196] hover:bg-[#ECE4DC] dark:hover:bg-[#332F2C] transition-colors`}
                >
                  <ImageIcon size={iconSize} />
                </button>
              </>
            );
          };

          const showMobileToolbar =
            isKeyboardOpen &&
            isEditorFocused &&
            !showMobileInspector &&
            !showLinkDialog &&
            !showImageDialog &&
            !showAiSheet;

          return (
            <>
              <div className="hidden md:flex items-center justify-between px-4 sm:px-6 py-2 border-b border-[#E8E2D8]/60 dark:border-[#2F2B28]/60 bg-[#F5EFEB]/50 dark:bg-[#1E1C1A]/50 shrink-0 overflow-x-auto">
                <div className="flex items-center gap-1 bg-white/70 dark:bg-[#272422]/70 border border-[#E8E2D8] dark:border-[#332F2C] rounded-lg p-0.5 shadow-xs">
                  {renderToolbarButtons(false)}
                </div>

                <div className="hidden md:flex items-center gap-2 text-[11px] text-[#9C9388] dark:text-[#736C62] font-mono">
                  <span>Auto-saved</span>
                </div>
              </div>

              {/* Link Dialog Modal (Web URL or Inline Wikilink) */}
              {showLinkDialog && (
                <div className="absolute top-16 sm:top-24 left-1/2 -translate-x-1/2 z-30 w-[min(22rem,calc(100vw-2rem))] p-3 bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] rounded-xl shadow-xl space-y-2.5">
                  <div className="flex items-center p-0.5 rounded-lg bg-[#F5EFEB] dark:bg-[#151413] border border-[#E8E2D8] dark:border-[#2F2B28]">
                    <button
                      type="button"
                      onClick={() => setLinkDialogMode('url')}
                      className={`flex-1 py-1 text-[11px] font-medium rounded-md transition-colors ${
                        linkDialogMode === 'url'
                          ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                          : 'text-[#6B635B] dark:text-[#A8A196]'
                      }`}
                    >
                      URL Web
                    </button>
                    <button
                      type="button"
                      onClick={() => setLinkDialogMode('wikilink')}
                      className={`flex-1 py-1 text-[11px] font-medium rounded-md transition-colors ${
                        linkDialogMode === 'wikilink'
                          ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                          : 'text-[#6B635B] dark:text-[#A8A196]'
                      }`}
                    >
                      Catatan / Fragment
                    </button>
                  </div>

                  {linkDialogMode === 'url' ? (
                    <>
                      <input
                        type="url"
                        value={linkUrl}
                        onChange={(e) => {
                          setLinkUrl(e.target.value);
                          if (linkError) setLinkError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSetLink();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setShowLinkDialog(false);
                          }
                        }}
                        placeholder="https://example.com/essay"
                        autoFocus
                        className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#151413] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
                      />
                      {editor && editor.state.selection.empty && !formatState.link && (
                        <input
                          type="text"
                          value={linkLabel}
                          onChange={(e) => setLinkLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSetLink();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setShowLinkDialog(false);
                            }
                          }}
                          placeholder="Teks tautan (opsional)"
                          className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#151413] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
                        />
                      )}
                      {linkError && (
                        <p className="text-[11px] text-red-600 dark:text-red-400">{linkError}</p>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          {formatState.link && (
                            <button
                              type="button"
                              onClick={() => {
                                editor.chain().focus().extendMarkRange('link').unsetLink().run();
                                setLinkUrl('');
                                setLinkLabel('');
                                setLinkError(null);
                                setShowLinkDialog(false);
                              }}
                              className="text-xs px-2 py-1 text-red-600 dark:text-red-400 hover:underline"
                            >
                              Lepas
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setShowLinkDialog(false)}
                            className="text-xs px-2 py-1 text-[#6B635B] dark:text-[#A8A196] hover:underline"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleSetLink}
                            className="text-xs px-3 py-1 bg-[#9A3412] dark:bg-[#EA580C] text-white rounded-md hover:bg-[#78280E]"
                          >
                            Apply Link
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={wikilinkDialogQuery}
                        onChange={(e) => setWikilinkDialogQuery(e.target.value)}
                        placeholder="Cari catatan atau fragment... (atau ketik [[ di editor)"
                        autoFocus
                        className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#151413] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
                      />
                      <div className="max-h-44 overflow-y-auto space-y-1">
                        {linkDialogCandidates.length === 0 ? (
                          <p className="text-[11px] text-[#9C9388] p-2 italic text-center">
                            Tidak ada catatan atau fragment yang cocok.
                          </p>
                        ) : (
                          linkDialogCandidates.map((cand) => (
                            <button
                              key={`${cand.kind}:${cand.id}`}
                              type="button"
                              onClick={() => {
                                applyWikilinkOnSelectionOrCursor(editor, cand);
                                setShowLinkDialog(false);
                                setWikilinkDialogQuery('');
                              }}
                              className="w-full px-2 py-1.5 rounded-lg hover:bg-[#F5EFEB] dark:hover:bg-[#272422] text-left flex items-center justify-between gap-2 transition-colors"
                            >
                              <span className="flex items-center gap-1.5 min-w-0 flex-1">
                                {cand.kind === 'fragment' ? (
                                  <Feather size={12} className="shrink-0 text-[#9A3412] dark:text-[#EA580C]" />
                                ) : (
                                  <BookOpen size={12} className="shrink-0 text-[#6B635B] dark:text-[#A8A196]" />
                                )}
                                <span className="font-serif text-xs truncate text-[#221F1D] dark:text-[#EDE8E1]">
                                  {cand.title}
                                </span>
                              </span>
                              <span className="text-[10px] font-mono text-[#9C9388] uppercase shrink-0">
                                {cand.kind === 'fragment' ? 'Fragment' : 'Note'}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setShowLinkDialog(false)}
                          className="text-xs px-2 py-1 text-[#6B635B] dark:text-[#A8A196] hover:underline"
                        >
                          Close
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Image Plate Modal */}
              {showImageDialog && (
                <div className="absolute top-16 sm:top-24 left-1/2 -translate-x-1/2 z-30 w-[min(22rem,calc(100vw-2rem))] p-3 bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] rounded-xl shadow-xl">
                  <p className="text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] mb-1">Insert Archival Visual Plate</p>
                  <p className="text-[11px] text-[#6B635B] dark:text-[#A8A196] mb-2">
                    Add a study illustration or photograph figure placeholder into this essay.
                  </p>
                  <input
                    type="text"
                    value={imageCaption}
                    onChange={(e) => setImageCaption(e.target.value)}
                    placeholder="Caption (e.g., The Solitary Library of Montaigne)"
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#151413] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412] mb-3"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setShowImageDialog(false)}
                      className="text-xs px-2 py-1 text-[#6B635B] dark:text-[#A8A196] hover:underline"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleInsertMockImage}
                      className="text-xs px-3 py-1 bg-[#9A3412] text-white rounded-md hover:bg-[#78280E]"
                    >
                      Insert Plate
                    </button>
                  </div>
                </div>
              )}

              {/* Prose Editor Scrollable Area - Compact on mobile (px-3), generous on desktop */}
              <div
                ref={proseScrollRef}
                className="noesis-editor-scroll flex-1 min-h-0 overflow-y-auto px-3 sm:px-10 md:px-16 lg:px-24 py-3 sm:py-8 max-w-4xl mx-auto w-full"
              >
                {/* Title Input + AI Auto-Title Button */}
                <div className="mb-2 sm:mb-4">
                  <div className="flex items-center gap-2 sm:gap-3">
                    <input
                      type="text"
                      value={title}
                      onChange={handleTitleChange}
                      onBlur={handleTitleBlur}
                      placeholder="Untitled Note"
                      className="flex-1 min-w-0 font-serif text-2xl sm:text-4xl lg:text-5xl font-medium tracking-tight bg-transparent text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none placeholder:text-[#9C9388]/60 dark:placeholder:text-[#736C62]/60 border-none p-0"
                    />
                    <button
                      type="button"
                      onClick={handleGenerateTitle}
                      disabled={isGeneratingTitle}
                      title={title.trim() ? 'Buat ulang judul otomatis dengan AI' : 'Buat judul otomatis dengan AI'}
                      aria-label={title.trim() ? 'Buat ulang judul otomatis dengan AI' : 'Buat judul otomatis dengan AI'}
                      className="shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#F5EFEB]/70 dark:bg-[#221F1E] text-[#6B635B] dark:text-[#A8A196] hover:text-[#9A3412] dark:hover:text-[#EA580C] hover:border-[#9A3412]/40 dark:hover:border-[#EA580C]/40 hover:bg-[#9A3412]/5 dark:hover:bg-[#EA580C]/10 disabled:opacity-60 transition-colors flex items-center justify-center"
                    >
                      {isGeneratingTitle ? (
                        <Loader2 size={15} className="animate-spin text-[#9A3412] dark:text-[#EA580C]" />
                      ) : (
                        <Sparkles size={15} />
                      )}
                    </button>
                  </div>
                  {titleError && (
                    <div className="mt-1.5 flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                      <span>{titleError}</span>
                      <button
                        type="button"
                        onClick={() => setTitleError(null)}
                        className="p-0.5 rounded hover:bg-[#E8E2D8]/50 dark:hover:bg-[#2F2B28]"
                        aria-label="Tutup pesan error judul"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}
                </div>

                <div className="h-px w-full bg-[#E8E2D8] dark:bg-[#2F2B28] my-3 sm:my-6" />

                {/* Empty State Sentence Starter Helper (disappears as soon as user types) */}
                {(() => {
                  const isEditorEmpty = Boolean(
                    editor && (editor.isEmpty || editor.getText().trim().length === 0)
                  );
                  if (!isEditorEmpty) return null;
                  return (
                    <div className="mb-4 sm:mb-6 p-3 sm:p-4 rounded-2xl bg-[#F5EFEB]/60 dark:bg-[#1E1C1A]/60 border border-dashed border-[#E8E2D8] dark:border-[#2F2B28] text-xs space-y-2.5 select-none animate-in fade-in duration-200">
                      <div className="flex items-center justify-between gap-2 text-[#6B635B] dark:text-[#A8A196]">
                        <div className="flex items-center gap-1.5 font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                          <Sparkles size={13} className="text-[#9A3412] dark:text-[#EA580C]" />
                          <span>Bingung mulai dari mana?</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openAiAssistant(null, 'ask')}
                          className="text-[11px] font-mono text-[#9A3412] dark:text-[#EA580C] hover:underline cursor-pointer"
                        >
                          Atau wawancarai saya di Ask &rarr;
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                        {[
                          {
                            label: 'Apa yang terjadi?',
                            starter: 'Hari ini ada satu hal yang bikin aku kepikiran: ',
                          },
                          {
                            label: 'Unek-unek / pertanyaan',
                            starter: 'Belakangan ini aku sering bertanya-tanya kenapa ',
                          },
                          {
                            label: 'Gagasan / observasi',
                            starter: 'Gagasan menarik yang baru aku temukan adalah ',
                          },
                        ].map((promptItem) => (
                          <button
                            key={promptItem.label}
                            type="button"
                            onClick={() => {
                              if (editor) {
                                editor.commands.setContent(`<p>${promptItem.starter}</p>`);
                                editor.commands.focus('end');
                              }
                            }}
                            className="text-left p-2.5 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] hover:border-[#9A3412] dark:hover:border-[#EA580C] hover:text-[#9A3412] dark:hover:text-[#EA580C] text-[#6B635B] dark:text-[#A8A196] transition-colors cursor-pointer group"
                          >
                            <span className="block font-medium text-[11px] text-[#221F1D] dark:text-[#EDE8E1] group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C]">
                              {promptItem.label}
                            </span>
                            <span className="block text-[10px] text-[#9C9388] truncate mt-0.5">
                              &ldquo;{promptItem.starter}&hellip;&rdquo;
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* Tiptap Canvas */}
                <EditorContent editor={editor} className="cursor-text pb-8 md:pb-24" />
              </div>

              {/* Mobile Formatting Toolbar: Static flex footer (cannot float/lift on overscroll) */}
              {showMobileToolbar && (
                <div
                  onMouseDown={keepFocus}
                  className="md:hidden shrink-0 z-20 bg-[#F5EFEB] dark:bg-[#1E1C1A] border-t border-[#E8E2D8] dark:border-[#2F2B28] px-2.5 py-1.5"
                  role="toolbar"
                  aria-label="Editor formatting toolbar"
                >
                  <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {renderToolbarButtons(true)}
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </div>

      {/* Desktop Collapsible Inspector Panel (2 Centered Tabs: Metadata & Related) */}
      {showInspector && (
        <aside className="hidden md:flex w-80 border-l border-[#E8E2D8] dark:border-[#2F2B28] bg-[#F5EFEB]/85 dark:bg-[#1A1817]/85 flex-col h-full shrink-0 select-none overflow-hidden animate-in slide-in-from-right duration-200">
          {/* Drawer Header with Centered 2-Tab Switcher */}
          <div className="px-3 py-3 border-b border-[#E8E2D8] dark:border-[#2F2B28] grid grid-cols-[28px_1fr_28px] items-center shrink-0">
            <div aria-hidden="true" />
            <div className="flex justify-center">
              <div className="inline-flex items-center p-1 bg-[#E8E2D8]/60 dark:bg-[#221F1E] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28]">
                <button
                  type="button"
                  onClick={() => setInspectorTab('metadata')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    inspectorTab === 'metadata'
                      ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                  }`}
                >
                  Metadata
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('related')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    inspectorTab === 'related'
                      ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                      : 'text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                  }`}
                >
                  Related ({totalRelatedCount})
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowInspector(false)}
              className="p-1 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] justify-self-end"
              title="Close inspector"
            >
              <PanelRightClose size={16} />
            </button>
          </div>

          {/* Drawer Content */}
          <div className="flex-1 overflow-y-auto p-5">
            {inspectorTab === 'metadata' ? (
              <div className="space-y-6">
                {/* 1. Note Type */}
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] mb-1.5">
                    Note Type
                  </label>
                  {activeNote.type === 'synthesis' ? (
                    <div className="space-y-2">
                      <div className="p-2.5 rounded-xl bg-violet-50/70 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-900/50 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider font-semibold text-[#6D28D9] dark:text-[#A78BFA]">
                          <Sparkles size={12} />
                          <span>Synthesis</span>
                        </span>
                        <span className="text-[11px] text-[#6B635B] dark:text-[#A8A196]">
                          Otomatis dari Discover
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => startUpdateSynthesis(activeNote.id)}
                        className="w-full py-2 px-3 rounded-xl bg-[#6D28D9] dark:bg-[#7C3AED] text-white text-xs font-medium hover:bg-[#5B21B6] dark:hover:bg-[#6D28D9] transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                      >
                        <Sparkles size={13} />
                        <span>Perbarui dengan Materi Baru</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5 p-1 bg-white dark:bg-[#221F1E] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28]">
                      {(['thought', 'reference', 'idea'] as ManualNoteType[]).map((t) => (
                        <button
                          key={t}
                          onClick={() => handleTypeChange(t)}
                          className={`py-1.5 px-2 text-xs font-mono uppercase tracking-wider rounded-lg transition-colors ${
                            activeNote.type === t
                              ? 'bg-[#221F1D] text-white dark:bg-[#EDE8E1] dark:text-[#151413] shadow-xs'
                              : 'text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2]'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* 2. Source / Provenance (or Book Info for Reference) */}
                {activeNote.type === 'reference' ? (
                  <BookMetadataPanel
                    note={activeNote}
                    sourceInput={sourceInput}
                    onChangeSourceInput={setSourceInput}
                    onSaveSource={handleSaveSource}
                    onUpdateNote={(updates) => updateNote(activeNote.id, updates)}
                    onSyncNoteTitle={(newTitle) => setTitle(newTitle)}
                  />
                ) : (
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] mb-1.5">
                      Source
                    </label>
                    <input
                      type="text"
                      value={sourceInput}
                      onChange={(e) => setSourceInput(e.target.value)}
                      onBlur={handleSaveSource}
                      placeholder="e.g. Seneca, Epistulae Morales or Book URL"
                      className="w-full text-xs px-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
                    />
                  </div>
                )}

                {/* 3. Tags Manager */}
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] mb-1.5">
                    Tags
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5 mb-2">
                    {activeNote.tags.length === 0 ? (
                      <span className="text-xs text-[#9C9388] italic">No tags assigned</span>
                    ) : (
                      activeNote.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] text-[#6B635B] dark:text-[#A8A196]"
                        >
                          <span>#{tag}</span>
                          <button
                            onClick={() => handleRemoveTag(tag)}
                            className="hover:text-red-500 font-bold ml-0.5"
                          >
                            ×
                          </button>
                        </span>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleAddTag} className="flex gap-1.5">
                    <input
                      type="text"
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      placeholder="Add new tag..."
                      className="flex-1 min-w-0 text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
                    />
                    <button
                      type="submit"
                      title="Tambah tag"
                      aria-label="Tambah tag"
                      className="px-2.5 py-1.5 bg-[#9A3412] text-white rounded-lg text-xs hover:bg-[#78280E] transition-colors shrink-0 flex items-center justify-center"
                    >
                      <Plus size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={handleSuggestTags}
                      disabled={isSuggestingTags}
                      title="Saran tag dengan AI"
                      aria-label="Saran tag dengan AI"
                      className="px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#9A3412] dark:text-[#EA580C] hover:border-[#9A3412] dark:hover:border-[#EA580C] hover:bg-[#FAF7F2] dark:hover:bg-[#272422] disabled:opacity-50 transition-colors shrink-0 flex items-center justify-center cursor-pointer"
                    >
                      {isSuggestingTags ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Sparkles size={13} />
                      )}
                    </button>
                  </form>

                  <TagSuggestionsPanel
                    error={tagSuggestError}
                    result={tagSuggestResult}
                    pendingTags={pendingTagSuggestions}
                    existingWorkspaceTags={workspaceTagSet}
                    onApplyTag={handleApplySuggestedTag}
                    onApplyAll={handleApplyAllSuggestedTags}
                    onDismiss={handleDismissTagSuggestions}
                    onDismissError={() => setTagSuggestError(null)}
                    overlayKey={`note-tags-ai-desktop-${activeNote.id}`}
                  />
                </div>

                {/* Dipakai di Project (jika terhubung ke Project) */}
                {usedInProjects.length > 0 && (
                  <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#2F2B28] space-y-2">
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                      Dipakai di Project ({usedInProjects.length})
                    </label>
                    <div className="space-y-1.5">
                      {usedInProjects.map((proj) => (
                        <button
                          key={proj.id}
                          type="button"
                          onClick={() => openProject(proj.id)}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] hover:border-[#9A3412]/50 dark:hover:border-[#EA580C]/50 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer group"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FolderKanban size={13} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
                            <div className="min-w-0">
                              <p className="font-serif text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate">
                                {proj.title || 'Untitled Project'}
                              </p>
                              <p className="text-[10px] font-mono uppercase text-[#9C9388] dark:text-[#736C62]">
                                {proj.status}
                              </p>
                            </div>
                          </div>
                          <ArrowUpRight
                            size={13}
                            className="text-[#9C9388] group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] shrink-0 transition-colors"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Statistik Tulisan */}
                <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#2F2B28]">
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] mb-2">
                    Statistik Tulisan
                  </label>
                  <div className="grid grid-cols-3 divide-x divide-[#E8E2D8] dark:divide-[#2F2B28] rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] py-2.5">
                    <div className="px-2 text-center">
                      <p className="font-mono text-sm font-semibold text-[#221F1D] dark:text-[#EDE8E1] tabular-nums">
                        {noteStats.words.toLocaleString('id-ID')}
                      </p>
                      <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                        Kata
                      </p>
                    </div>
                    <div className="px-2 text-center">
                      <p className="font-mono text-sm font-semibold text-[#221F1D] dark:text-[#EDE8E1] tabular-nums">
                        {noteStats.chars.toLocaleString('id-ID')}
                      </p>
                      <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                        Karakter
                      </p>
                    </div>
                    <div className="px-2 text-center">
                      <p className="font-mono text-sm font-semibold text-[#221F1D] dark:text-[#EDE8E1] tabular-nums">
                        {noteStats.readingMinutes > 0 ? `~${noteStats.readingMinutes} mnt` : '—'}
                      </p>
                      <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                        Baca
                      </p>
                    </div>
                  </div>
                </div>

                {/* 4. Semantic Embedding (bge-m3) */}
                <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#2F2B28] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] flex items-center gap-1">
                      <Sparkles size={12} className="text-[#9A3412] dark:text-[#EA580C]" />
                      <span>Embedding (bge-m3)</span>
                    </label>
                    <span className="text-[10px] font-mono text-[#9C9388]">1024-dim</span>
                  </div>

                  {/* Status Badge */}
                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-[11px] text-[#6B635B] dark:text-[#A8A196]">Status Vector:</span>
                    {(() => {
                      if (activeNote.excludeFromEmbed) {
                        return (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono border bg-stone-100 dark:bg-stone-800/60 text-[#9C9388] border-stone-200 dark:border-stone-700">
                            <X size={10} />
                            <span>Excluded</span>
                          </span>
                        );
                      }
                      if (!activeNote.embeddedAt) {
                        return (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono border bg-stone-100 dark:bg-stone-800/60 text-[#9C9388] border-stone-200 dark:border-stone-700">
                            Not Embedded
                          </span>
                        );
                      }
                      const isOutdated =
                        new Date(activeNote.updatedAt).getTime() -
                          new Date(activeNote.embeddedAt).getTime() >
                        3000;
                      if (isOutdated) {
                        return (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono border bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/40">
                            Needs Update
                          </span>
                        );
                      }
                      return (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-mono border bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/40">
                          Synced & Embedded
                        </span>
                      );
                    })()}
                  </div>

                  {/* Exclude from Auto-Embed & Discover Toggle */}
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                        Kecualikan dari Auto-Embed
                      </p>
                      <p className="text-[10px] text-[#9C9388] dark:text-[#736C62] leading-snug mt-0.5">
                        Lewati indeks AI &amp; Discover (cocok untuk daftar umum).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(activeNote.excludeFromEmbed)}
                      onClick={handleToggleExcludeEmbed}
                      disabled={isEmbeddingLoading}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        activeNote.excludeFromEmbed
                          ? 'bg-[#9A3412] dark:bg-[#EA580C]'
                          : 'bg-[#D6CEBE] dark:bg-[#3A3531]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform shadow-xs ${
                          activeNote.excludeFromEmbed ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {!activeNote.excludeFromEmbed && (
                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={handleTriggerEmbed}
                        disabled={isEmbeddingLoading}
                        className="flex-1 py-1.5 px-2.5 rounded-xl bg-[#FAF7F2] dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] hover:border-[#9A3412] text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                      >
                        <Sparkles size={13} className="text-[#9A3412] dark:text-[#EA580C]" />
                        <span>{isEmbeddingLoading ? 'Embedding...' : activeNote.embeddedAt ? 'Re-sync Embed' : 'Embed Note'}</span>
                      </button>

                      {activeNote.embeddedAt && (
                        <button
                          type="button"
                          onClick={handleRemoveEmbed}
                          disabled={isEmbeddingLoading}
                          className="py-1.5 px-2.5 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#221F1E] text-xs text-[#9C9388] hover:text-red-600 transition-colors"
                          title="Hapus vector embedding"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  )}

                  {embedNotice && (
                    <p className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                      {embedNotice}
                    </p>
                  )}
                </div>

                {/* 5. Timestamps (Created & Updated) */}
                <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between text-[11px] font-mono text-[#9C9388] dark:text-[#736C62]">
                  <span>Created {formatDate(activeNote.createdAt)}</span>
                  <span>·</span>
                  <span>Updated {formatDate(activeNote.updatedAt)}</span>
                </div>
              </div>
            ) : (
              /* TAB 2: RELATED (Option A: Deduplicated Manual/Discover/Outgoing Wikilinks + Backlinks) */
              <div className="space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                      Terkait ({combinedRelatedNotes.length + combinedRelatedFragments.length})
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowLinkSearchDropdown((prev) => !prev)}
                      className="text-xs text-[#9A3412] dark:text-[#EA580C] hover:underline flex items-center gap-1 font-medium"
                    >
                      <Plus size={12} />
                      <span>Link Note</span>
                    </button>
                  </div>

                  {showLinkSearchDropdown && (
                    <div className="p-2.5 bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] rounded-xl shadow-md space-y-2">
                      <input
                        type="text"
                        value={searchRelatedQuery}
                        onChange={(e) => setSearchRelatedQuery(e.target.value)}
                        placeholder="Search note to link..."
                        className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#332F2C] bg-[#FAF7F2] dark:bg-[#151413] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
                        autoFocus
                      />

                      {/* Optional Click-to-Link Suggestions */}
                      {!searchRelatedQuery.trim() && suggestedRelatedNotes.length > 0 && (
                        <div className="space-y-1 pb-1.5 border-b border-[#E8E2D8] dark:border-[#2F2B28]">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#9A3412] dark:text-[#EA580C] flex items-center gap-1 px-1">
                            <Sparkles size={10} />
                            <span>Saran Terkait</span>
                          </div>
                          {suggestedRelatedNotes.map(({ note: noteItem, reason }) => (
                            <div
                              key={`sug-${noteItem.id}`}
                              onClick={() => {
                                linkRelatedNote(activeNote.id, noteItem.id);
                                setShowLinkSearchDropdown(false);
                                setSearchRelatedQuery('');
                              }}
                              className="p-1.5 rounded-lg bg-[#FAF7F2] dark:bg-[#151413] hover:bg-[#F5EFEB] dark:hover:bg-[#272422] cursor-pointer text-xs flex items-center justify-between gap-2"
                            >
                              <span className="font-serif truncate text-[#221F1D] dark:text-[#EDE8E1]">
                                {noteItem.title || 'Untitled Note'}
                              </span>
                              <span className="text-[9px] font-mono text-[#9C9388] shrink-0">
                                {reason === 'vector' ? 'Mirip makna' : 'Mirip konsep'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="max-h-40 overflow-y-auto space-y-1">
                        {filteredUnlinkedNotes.length === 0 ? (
                          <p className="text-[11px] text-[#9C9388] p-1.5 italic">No matching notes</p>
                        ) : (
                          filteredUnlinkedNotes.map((noteItem) => (
                            <div
                              key={noteItem.id}
                              onClick={() => {
                                linkRelatedNote(activeNote.id, noteItem.id);
                                setShowLinkSearchDropdown(false);
                                setSearchRelatedQuery('');
                              }}
                              className="p-1.5 rounded-lg hover:bg-[#F5EFEB] dark:hover:bg-[#272422] cursor-pointer text-xs flex items-center justify-between gap-2"
                            >
                              <span className="font-serif truncate">{noteItem.title || 'Untitled Note'}</span>
                              <span className="text-[10px] font-mono text-[#9C9388] uppercase shrink-0">
                                {noteItem.type}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    {combinedRelatedNotes.length === 0 && combinedRelatedFragments.length === 0 ? (
                      <p className="text-xs text-[#9C9388] italic p-3 bg-white/50 dark:bg-[#221F1E]/50 rounded-xl border border-[#E8E2D8]/60 dark:border-[#2F2B28]/60 text-center">
                        Belum ada catatan atau fragment terkait.
                      </p>
                    ) : (
                      <>
                        {combinedRelatedNotes.map(({ note: item, isManualOrDiscover, isFromWikilink }) => (
                          <div
                            key={item.id}
                            className="p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 group"
                          >
                            <div
                              onClick={() => setActiveNoteId(item.id)}
                              className="cursor-pointer flex-1 truncate"
                              title="Jump to note"
                            >
                              <h5 className="font-serif text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] transition-colors">
                                {item.title || 'Untitled Note'}
                              </h5>
                              <span className="text-[10px] font-mono text-[#9C9388] uppercase">
                                {item.type}
                                {isFromWikilink ? ' · Tautan teks' : ''}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => setActiveNoteId(item.id)}
                                className="p-1 text-[#9C9388] hover:text-[#9A3412]"
                                title="Open Note"
                              >
                                <ArrowUpRight size={13} />
                              </button>
                              {isManualOrDiscover && (
                                <button
                                  onClick={() => unlinkRelatedNote(activeNote.id, item.id)}
                                  className="p-1 text-[#9C9388] hover:text-red-600"
                                  title="Unlink note"
                                >
                                  <X size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}

                        {combinedRelatedFragments.map(({ fragment: frag, isFromDiscover, isFromWikilink }) => (
                          <div
                            key={frag.id}
                            className="p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 group"
                          >
                            <div
                              onClick={() => openFragmentDrawer(frag.id)}
                              className="cursor-pointer flex-1 truncate"
                              title="Open fragment"
                            >
                              <h5 className="font-serif text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] transition-colors">
                                {frag.title || 'Untitled Fragment'}
                              </h5>
                              <span className="text-[10px] font-mono text-[#9A3412] dark:text-[#EA580C] uppercase">
                                Fragment · {frag.type}
                                {isFromWikilink ? ' · Tautan teks' : ''}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => openFragmentDrawer(frag.id)}
                                className="p-1 text-[#9C9388] hover:text-[#9A3412]"
                                title="Open Fragment"
                              >
                                <ArrowUpRight size={13} />
                              </button>
                              {isFromDiscover && (
                                <button
                                  onClick={() => unlinkDiscoverConnection(activeNote.id, frag.id)}
                                  className="p-1 text-[#9C9388] hover:text-red-600"
                                  title="Unlink fragment"
                                >
                                  <X size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                </div>

                {backlinkNotes.length > 0 && (
                  <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#2F2B28] space-y-2">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] block">
                      Disebut di ({backlinkNotes.length})
                    </label>
                    <div className="space-y-1.5">
                      {backlinkNotes.map((item) => (
                        <div
                          key={`backlink-${item.id}`}
                          onClick={() => setActiveNoteId(item.id)}
                          className="p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 group cursor-pointer"
                        >
                          <div className="flex-1 truncate">
                            <h5 className="font-serif text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] transition-colors">
                              {item.title || 'Untitled Note'}
                            </h5>
                            <span className="text-[10px] font-mono text-[#9C9388] uppercase">
                              {item.type} · Backlink
                            </span>
                          </div>
                          <ArrowUpRight size={13} className="text-[#9C9388] group-hover:text-[#9A3412] shrink-0" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Mobile Drawer Metadata & Related (Fixed Top-Anchored Sheet) */}
      <MobileBottomSheet
        isOpen={showMobileInspector}
        onClose={() => setShowMobileInspector(false)}
        ariaLabel="Metadata & Related"
        desktopVariant="hidden"
        header={
          <div className="px-3.5 sm:px-4 py-2 sm:py-3 border-b border-[#E8E2D8] dark:border-[#2F2B28] grid grid-cols-[32px_1fr_32px] items-center shrink-0 bg-[#FAF7F2] dark:bg-[#1E1C1A]">
            <div aria-hidden="true" />
            <div className="flex justify-center">
              <div className="inline-flex items-center p-1 bg-[#F5EFEB] dark:bg-[#151413] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28]">
                <button
                  type="button"
                  onClick={() => setInspectorTab('metadata')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    inspectorTab === 'metadata'
                      ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                      : 'text-[#6B635B] dark:text-[#A8A196]'
                  }`}
                >
                  Metadata
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('related')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    inspectorTab === 'related'
                      ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                      : 'text-[#6B635B] dark:text-[#A8A196]'
                  }`}
                >
                  Related ({totalRelatedCount})
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowMobileInspector(false)}
              className="p-1 text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] justify-self-end"
              aria-label="Close drawer"
            >
              <X size={18} />
            </button>
          </div>
        }
      >
            {/* Scrollable Tab Content */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-3.5 sm:px-5 py-3 sm:py-4">
              {inspectorTab === 'metadata' ? (
                <div className="space-y-4">
                  {/* 1. Note Type */}
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] mb-1.5">
                      Note Type
                    </label>
                    {activeNote.type === 'synthesis' ? (
                      <div className="space-y-2">
                        <div className="p-2.5 rounded-xl bg-violet-50/70 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-900/50 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider font-semibold text-[#6D28D9] dark:text-[#A78BFA]">
                            <Sparkles size={12} />
                            <span>Synthesis</span>
                          </span>
                          <span className="text-[11px] text-[#6B635B] dark:text-[#A8A196]">
                            Otomatis dari Discover
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMobileInspector(false);
                            startUpdateSynthesis(activeNote.id);
                          }}
                          className="w-full py-2.5 px-3 rounded-xl bg-[#6D28D9] dark:bg-[#7C3AED] text-white text-xs font-medium hover:bg-[#5B21B6] dark:hover:bg-[#6D28D9] transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                        >
                          <Sparkles size={13} />
                          <span>Perbarui dengan Materi Baru</span>
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        {(['thought', 'reference', 'idea'] as ManualNoteType[]).map((t) => (
                          <button
                            key={t}
                            onClick={() => handleTypeChange(t)}
                            className={`py-2 text-xs font-mono uppercase tracking-wider rounded-xl border text-center ${
                              activeNote.type === t
                                ? 'border-[#9A3412] bg-[#9A3412] text-white'
                                : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E]'
                            }`}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 2. Source (or Book Info for Reference) */}
                  {activeNote.type === 'reference' ? (
                    <BookMetadataPanel
                      note={activeNote}
                      sourceInput={sourceInput}
                      onChangeSourceInput={setSourceInput}
                      onSaveSource={handleSaveSource}
                      onUpdateNote={(updates) => updateNote(activeNote.id, updates)}
                      onSyncNoteTitle={(newTitle) => setTitle(newTitle)}
                    />
                  ) : (
                    <div>
                      <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] mb-1.5">
                        Source
                      </label>
                      <input
                        type="text"
                        value={sourceInput}
                        onChange={(e) => setSourceInput(e.target.value)}
                        onBlur={handleSaveSource}
                        placeholder="Author, title, or citation"
                        className="w-full text-xs px-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1]"
                      />
                    </div>
                  )}

                  {/* 3. Tags */}
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] mb-1.5">
                      Tags
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5 mb-2">
                      {activeNote.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28]"
                        >
                          <span>#{tag}</span>
                          <button onClick={() => handleRemoveTag(tag)} className="text-red-500 font-bold ml-0.5">
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <form onSubmit={handleAddTag} className="flex gap-1.5">
                      <input
                        type="text"
                        value={newTagInput}
                        onChange={(e) => setNewTagInput(e.target.value)}
                        placeholder="New tag..."
                        className="flex-1 min-w-0 text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1]"
                      />
                      <button
                        type="submit"
                        title="Tambah tag"
                        aria-label="Tambah tag"
                        className="px-2.5 py-1.5 bg-[#9A3412] text-white rounded-lg text-xs shrink-0 flex items-center justify-center"
                      >
                        <Plus size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={handleSuggestTags}
                        disabled={isSuggestingTags}
                        title="Saran tag dengan AI"
                        aria-label="Saran tag dengan AI"
                        className="px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#9A3412] dark:text-[#EA580C] hover:border-[#9A3412] dark:hover:border-[#EA580C] disabled:opacity-50 transition-colors shrink-0 flex items-center justify-center cursor-pointer"
                      >
                        {isSuggestingTags ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Sparkles size={13} />
                        )}
                      </button>
                    </form>

                    <TagSuggestionsPanel
                      error={tagSuggestError}
                      result={tagSuggestResult}
                      pendingTags={pendingTagSuggestions}
                      existingWorkspaceTags={workspaceTagSet}
                      onApplyTag={handleApplySuggestedTag}
                      onApplyAll={handleApplyAllSuggestedTags}
                      onDismiss={handleDismissTagSuggestions}
                      onDismissError={() => setTagSuggestError(null)}
                      overlayKey={`note-tags-ai-mobile-${activeNote.id}`}
                    />
                  </div>

                  {/* Dipakai di Project (jika terhubung ke Project) */}
                  {usedInProjects.length > 0 && (
                    <div className="pt-2 border-t border-[#E8E2D8] dark:border-[#2F2B28] space-y-2">
                      <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                        Dipakai di Project ({usedInProjects.length})
                      </label>
                      <div className="space-y-1.5">
                        {usedInProjects.map((proj) => (
                          <button
                            key={proj.id}
                            type="button"
                            onClick={() => {
                              setShowMobileInspector(false);
                              openProject(proj.id);
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] text-left flex items-center justify-between gap-2 transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FolderKanban size={13} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
                              <div className="min-w-0">
                                <p className="font-serif text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate">
                                  {proj.title || 'Untitled Project'}
                                </p>
                                <p className="text-[10px] font-mono uppercase text-[#9C9388] dark:text-[#736C62]">
                                  {proj.status}
                                </p>
                              </div>
                            </div>
                            <ArrowUpRight size={13} className="text-[#9C9388] shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Statistik Tulisan */}
                  <div className="pt-2 border-t border-[#E8E2D8] dark:border-[#2F2B28]">
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] mb-2">
                      Statistik Tulisan
                    </label>
                    <div className="grid grid-cols-3 divide-x divide-[#E8E2D8] dark:divide-[#2F2B28] rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] py-2.5">
                      <div className="px-2 text-center">
                        <p className="font-mono text-sm font-semibold text-[#221F1D] dark:text-[#EDE8E1] tabular-nums">
                          {noteStats.words.toLocaleString('id-ID')}
                        </p>
                        <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                          Kata
                        </p>
                      </div>
                      <div className="px-2 text-center">
                        <p className="font-mono text-sm font-semibold text-[#221F1D] dark:text-[#EDE8E1] tabular-nums">
                          {noteStats.chars.toLocaleString('id-ID')}
                        </p>
                        <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                          Karakter
                        </p>
                      </div>
                      <div className="px-2 text-center">
                        <p className="font-mono text-sm font-semibold text-[#221F1D] dark:text-[#EDE8E1] tabular-nums">
                          {noteStats.readingMinutes > 0 ? `~${noteStats.readingMinutes} mnt` : '—'}
                        </p>
                        <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                          Baca
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* 4. Semantic Embedding (bge-m3) */}
                  <div className="pt-2 border-t border-[#E8E2D8] dark:border-[#2F2B28] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] flex items-center gap-1">
                        <Sparkles size={12} className="text-[#9A3412] dark:text-[#EA580C]" />
                        <span>Embedding (bge-m3)</span>
                      </label>
                      <span className="text-[10px] font-mono text-[#9C9388]">1024-dim</span>
                    </div>

                    {/* Status Badge */}
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-[11px] text-[#6B635B] dark:text-[#A8A196]">Status Vector:</span>
                      {(() => {
                        if (activeNote.excludeFromEmbed) {
                          return (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono border bg-stone-100 dark:bg-stone-800/60 text-[#9C9388] border-stone-200 dark:border-stone-700">
                              <X size={10} />
                              <span>Excluded</span>
                            </span>
                          );
                        }
                        if (!activeNote.embeddedAt) {
                          return (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-mono border bg-stone-100 dark:bg-stone-800/60 text-[#9C9388] border-stone-200 dark:border-stone-700">
                              Not Embedded
                            </span>
                          );
                        }
                        const isOutdated =
                          new Date(activeNote.updatedAt).getTime() -
                            new Date(activeNote.embeddedAt).getTime() >
                          3000;
                        if (isOutdated) {
                          return (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-mono border bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900/40">
                              Needs Update
                            </span>
                          );
                        }
                        return (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-mono border bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/40">
                            Synced & Embedded
                          </span>
                        );
                      })()}
                    </div>

                    {/* Exclude from Auto-Embed & Discover Toggle */}
                    <div className="p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                          Kecualikan dari Auto-Embed
                        </p>
                        <p className="text-[10px] text-[#9C9388] dark:text-[#736C62] leading-snug mt-0.5">
                          Lewati indeks AI &amp; Discover (cocok untuk daftar umum).
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(activeNote.excludeFromEmbed)}
                        onClick={handleToggleExcludeEmbed}
                        disabled={isEmbeddingLoading}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          activeNote.excludeFromEmbed
                            ? 'bg-[#9A3412] dark:bg-[#EA580C]'
                            : 'bg-[#D6CEBE] dark:bg-[#3A3531]'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform shadow-xs ${
                            activeNote.excludeFromEmbed ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {!activeNote.excludeFromEmbed && (
                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={handleTriggerEmbed}
                          disabled={isEmbeddingLoading}
                          className="flex-1 py-2 px-3 rounded-xl bg-[#FAF7F2] dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] hover:border-[#9A3412] text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                        >
                          <Sparkles size={13} className="text-[#9A3412] dark:text-[#EA580C]" />
                          <span>{isEmbeddingLoading ? 'Embedding...' : activeNote.embeddedAt ? 'Re-sync Embed' : 'Embed Note'}</span>
                        </button>

                        {activeNote.embeddedAt && (
                          <button
                            type="button"
                            onClick={handleRemoveEmbed}
                            disabled={isEmbeddingLoading}
                            className="py-2 px-3 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#221F1E] text-xs text-[#9C9388] hover:text-red-600 transition-colors"
                            title="Hapus vector embedding"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    )}

                    {embedNotice && (
                      <p className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                        {embedNotice}
                      </p>
                    )}
                  </div>

                  {/* 5. Timestamps (Created & Updated) */}
                  <div className="pt-2 border-t border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between text-[11px] font-mono text-[#9C9388] dark:text-[#736C62]">
                    <span>Created {formatDate(activeNote.createdAt)}</span>
                    <span>·</span>
                    <span>Updated {formatDate(activeNote.updatedAt)}</span>
                  </div>
                </div>
              ) : (
                /* TAB 2: RELATED (Option A: Deduplicated Manual/Discover/Outgoing Wikilinks + Backlinks) */
                <div className="space-y-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-mono uppercase tracking-wider text-[#9C9388]">
                        Terkait ({combinedRelatedNotes.length + combinedRelatedFragments.length})
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowLinkSearchDropdown((prev) => !prev)}
                        className="text-xs text-[#9A3412] dark:text-[#EA580C] hover:underline flex items-center gap-1 font-medium"
                      >
                        <Plus size={12} />
                        <span>Link Note</span>
                      </button>
                    </div>

                    {showLinkSearchDropdown && (
                      <div className="p-2.5 bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] rounded-xl space-y-2">
                        <input
                          type="text"
                          value={searchRelatedQuery}
                          onChange={(e) => setSearchRelatedQuery(e.target.value)}
                          placeholder="Search note to link..."
                          className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#332F2C] bg-[#FAF7F2] dark:bg-[#151413] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
                        />

                        {!searchRelatedQuery.trim() && suggestedRelatedNotes.length > 0 && (
                          <div className="space-y-1 pb-1.5 border-b border-[#E8E2D8] dark:border-[#2F2B28]">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-[#9A3412] dark:text-[#EA580C] flex items-center gap-1 px-1">
                              <Sparkles size={10} />
                              <span>Saran Terkait</span>
                            </div>
                            {suggestedRelatedNotes.map(({ note: noteItem, reason }) => (
                              <div
                                key={`m-sug-${noteItem.id}`}
                                onClick={() => {
                                  linkRelatedNote(activeNote.id, noteItem.id);
                                  setShowLinkSearchDropdown(false);
                                  setSearchRelatedQuery('');
                                }}
                                className="p-1.5 rounded-lg bg-[#FAF7F2] dark:bg-[#151413] text-xs flex items-center justify-between gap-2"
                              >
                                <span className="font-serif truncate text-[#221F1D] dark:text-[#EDE8E1]">
                                  {noteItem.title || 'Untitled Note'}
                                </span>
                                <span className="text-[9px] font-mono text-[#9C9388] shrink-0">
                                  {reason === 'vector' ? 'Mirip makna' : 'Mirip konsep'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="max-h-40 overflow-y-auto space-y-1">
                          {filteredUnlinkedNotes.length === 0 ? (
                            <p className="text-[11px] text-[#9C9388] p-1.5 italic">No matching notes</p>
                          ) : (
                            filteredUnlinkedNotes.map((noteItem) => (
                              <div
                                key={`m-opt-${noteItem.id}`}
                                onClick={() => {
                                  linkRelatedNote(activeNote.id, noteItem.id);
                                  setShowLinkSearchDropdown(false);
                                  setSearchRelatedQuery('');
                                }}
                                className="p-1.5 rounded-lg hover:bg-[#F5EFEB] dark:hover:bg-[#272422] text-xs flex items-center justify-between gap-2"
                              >
                                <span className="font-serif truncate">{noteItem.title || 'Untitled Note'}</span>
                                <span className="text-[10px] font-mono text-[#9C9388] uppercase shrink-0">
                                  {noteItem.type}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {combinedRelatedNotes.length === 0 && combinedRelatedFragments.length === 0 ? (
                        <p className="text-xs text-[#9C9388] italic p-3 bg-white/50 dark:bg-[#221F1E]/50 rounded-xl border border-[#E8E2D8]/60 dark:border-[#2F2B28]/60 text-center">
                          Belum ada catatan atau fragment terkait.
                        </p>
                      ) : (
                        <>
                          {combinedRelatedNotes.map(({ note: item, isManualOrDiscover, isFromWikilink }) => (
                            <div
                              key={item.id}
                              className="p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveNoteId(item.id);
                                  setShowMobileInspector(false);
                                }}
                                className="text-left flex-1 truncate"
                              >
                                <span className="font-serif block truncate text-[#221F1D] dark:text-[#EDE8E1]">
                                  {item.title || 'Untitled Note'}
                                </span>
                                <span className="text-[10px] font-mono text-[#9C9388] uppercase">
                                  {item.type}
                                  {isFromWikilink ? ' · Tautan teks' : ''}
                                </span>
                              </button>
                              {isManualOrDiscover && (
                                <button
                                  type="button"
                                  onClick={() => unlinkRelatedNote(activeNote.id, item.id)}
                                  className="p-1 text-[#9C9388] hover:text-red-600 shrink-0"
                                >
                                  <X size={13} />
                                </button>
                              )}
                            </div>
                          ))}

                          {combinedRelatedFragments.map(({ fragment: frag, isFromDiscover, isFromWikilink }) => (
                            <div
                              key={frag.id}
                              className="p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setShowMobileInspector(false);
                                  openFragmentDrawer(frag.id);
                                }}
                                className="text-left flex-1 truncate"
                              >
                                <span className="font-serif block truncate text-[#221F1D] dark:text-[#EDE8E1]">
                                  {frag.title || 'Untitled Fragment'}
                                </span>
                                <span className="text-[10px] font-mono text-[#9A3412] dark:text-[#EA580C] uppercase">
                                  Fragment · {frag.type}
                                  {isFromWikilink ? ' · Tautan teks' : ''}
                                </span>
                              </button>
                              {isFromDiscover && (
                                <button
                                  type="button"
                                  onClick={() => unlinkDiscoverConnection(activeNote.id, frag.id)}
                                  className="p-1 text-[#9C9388] hover:text-red-600 shrink-0"
                                >
                                  <X size={13} />
                                </button>
                              )}
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  </div>

                  {backlinkNotes.length > 0 && (
                    <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#2F2B28] space-y-2">
                      <label className="text-[11px] font-mono uppercase tracking-wider text-[#9C9388] block">
                        Disebut di ({backlinkNotes.length})
                      </label>
                      <div className="space-y-1.5">
                        {backlinkNotes.map((item) => (
                          <button
                            key={`m-backlink-${item.id}`}
                            type="button"
                            onClick={() => {
                              setActiveNoteId(item.id);
                              setShowMobileInspector(false);
                            }}
                            className="w-full text-left p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex-1 truncate">
                              <span className="font-serif block truncate text-[#221F1D] dark:text-[#EDE8E1]">
                                {item.title || 'Untitled Note'}
                              </span>
                              <span className="text-[10px] font-mono text-[#9C9388] uppercase">
                                {item.type} · Backlink
                              </span>
                            </div>
                            <ArrowUpRight size={13} className="text-[#9C9388] shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Fixed Footer (auto-hidden when virtual keyboard is open to maximize typing room) */}
            {!isKeyboardOpen && (
              <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-[#E8E2D8] dark:border-[#2F2B28] shrink-0 bg-[#FAF7F2] dark:bg-[#1E1C1A]">
                <button
                  type="button"
                  onClick={() => setShowMobileInspector(false)}
                  className="w-full py-2.5 bg-[#9A3412] dark:bg-[#EA580C] text-white rounded-xl text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors"
                >
                  Done
                </button>
              </div>
            )}
      </MobileBottomSheet>

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={() => {
          if (activeNote) {
            const deletedId = activeNote.id;
            setShowDeleteModal(false);
            deleteNote(deletedId);
            exitDeletedNote(deletedId);
          }
        }}
        itemType="note"
      />

      {/* Desktop-only Floating AI Selection Pill (hidden on mobile to avoid native copy-paste collision) */}
      {desktopSelectionCoords && !showAiSheet && isEditorFocused && (
        <div
          style={{
            left:
              typeof window !== 'undefined'
                ? Math.max(12, Math.min(desktopSelectionCoords.left, window.innerWidth - 160))
                : desktopSelectionCoords.left,
            top: Math.max(58, desktopSelectionCoords.top - 42),
          }}
          className="hidden md:flex fixed z-30 animate-in fade-in duration-100"
        >
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => openAiAssistant()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-lg text-xs font-medium text-[#9A3412] dark:text-[#EA580C] hover:border-[#9A3412] dark:hover:border-[#EA580C] transition-colors cursor-pointer"
          >
            <Sparkles size={13} />
            <span>AI Pendamping</span>
          </button>
        </div>
      )}

      {/* Wikilink Autocomplete Menu ([[...) */}
      {!showAiSheet && (
        <WikilinkMenu
          trigger={wikilinkTrigger}
          notes={notes}
          fragments={fragments}
          currentNoteId={activeNote.id}
          onSelect={handleWikilinkSelect}
          onClose={() => setWikilinkTrigger(null)}
        />
      )}

      {/* Active Link Quick Action Popover (Wikilink & Web URL) */}
      {activeWikilinkPopover && !showAiSheet && (
        <div
          style={computeFloatingPopoverStyle(activeWikilinkPopover.coords)}
          onMouseDown={(e) => e.preventDefault()}
          className="fixed z-40 max-w-[min(21rem,calc(100vw-1.5rem))] px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xl flex items-center gap-2 animate-in fade-in duration-100"
        >
          {activeWikilinkPopover.kind === 'web' ? (
            <Globe size={13} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
          ) : activeWikilinkPopover.kind === 'fragment' ? (
            <Feather size={13} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
          ) : (
            <BookOpen size={13} className="text-[#6B635B] dark:text-[#A8A196] shrink-0" />
          )}
          <span
            className={`${
              activeWikilinkPopover.kind === 'web' ? 'font-mono text-[11px]' : 'font-serif text-xs'
            } text-[#221F1D] dark:text-[#EDE8E1] truncate max-w-[145px]`}
          >
            {activeWikilinkPopover.title}
          </span>
          {activeWikilinkPopover.kind === 'web' && activeWikilinkPopover.href ? (
            <>
              <a
                href={activeWikilinkPopover.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setActiveWikilinkPopover(null)}
                className="px-2 py-1 rounded-lg bg-[#9A3412] dark:bg-[#EA580C] text-white text-[11px] font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors flex items-center gap-1 shrink-0"
              >
                <span>Buka</span>
                <ArrowUpRight size={11} />
              </a>
              <button
                type="button"
                onClick={() => {
                  setLinkDialogMode('url');
                  setLinkUrl(activeWikilinkPopover.href || '');
                  setLinkLabel('');
                  setLinkError(null);
                  setActiveWikilinkPopover(null);
                  setShowLinkDialog(true);
                }}
                className="p-1 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#F5EFEB] dark:hover:bg-[#272422] transition-colors shrink-0"
                title="Ubah URL"
                aria-label="Ubah URL"
              >
                <Pencil size={12} />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (activeWikilinkPopover.kind === 'note' || activeWikilinkPopover.kind === 'fragment') {
                  handleOpenWikilinkTarget(activeWikilinkPopover.kind, activeWikilinkPopover.id);
                }
              }}
              className="px-2 py-1 rounded-lg bg-[#9A3412] dark:bg-[#EA580C] text-white text-[11px] font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors flex items-center gap-1 shrink-0"
            >
              <span>Buka</span>
              <ArrowUpRight size={11} />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              editor.chain().focus().extendMarkRange('link').unsetLink().run();
              setActiveWikilinkPopover(null);
            }}
            className="p-1 rounded-lg text-[#9C9388] hover:text-red-600 hover:bg-[#F5EFEB] dark:hover:bg-[#272422] transition-colors shrink-0"
            title="Lepas tautan"
            aria-label="Lepas tautan"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Slash Command Menu (/...) */}
      {!showAiSheet && !wikilinkTrigger && (
        <SlashCommandMenu
          trigger={slashTrigger}
          onSelect={handleSlashSelect}
          onClose={() => setSlashTrigger(null)}
        />
      )}

      {/* AI Inline Writing Companion + Ask Noesis Copilot Sheet */}
      <EditorAiSheet
        isOpen={showAiSheet}
        onClose={() => setShowAiSheet(false)}
        contextKind="note"
        noteId={activeNote.id}
        initialTab={aiInitialTab}
        snapshot={aiSnapshot}
        getLatestSnapshot={() =>
          editor && !editor.isDestroyed ? captureEditorAiSnapshot(editor) : null
        }
        title={title}
        noteType={activeNote.type}
        autoRunAction={aiAutoRunAction}
        onConsumeAutoRun={() => setAiAutoRunAction(null)}
        onApply={(html, applyMode, targetSnapshot) => {
          const snap = targetSnapshot || aiSnapshot;
          if (editor && snap) {
            applyAiHtmlToEditor(editor, snap, html, applyMode);
          }
        }}
        overlayKey={`note-ai-sheet-${activeNote.id}`}
      />
    </div>
  );
};
