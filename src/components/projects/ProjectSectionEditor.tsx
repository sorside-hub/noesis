import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import { ProjectSection, WritingAssistAction } from '../../types';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { useEditorFormatState } from '../../hooks/useEditorFormatState';
import { useBackOverlay } from '../../hooks/useBackOverlay';
import { useScrollRestoration } from '../../hooks/useScrollRestoration';
import { createTiptapClipboardProps } from '../../lib/tiptapClipboard';
import { isWikilinkAllowedUri } from '../../lib/wikilinks';
import {
  applyWebLinkToEditor,
  computeFloatingPopoverStyle,
  formatWebUrlDisplay,
  normalizeWebUrl,
} from '../../lib/webLinks';
import { countWordsFromContent } from '../../lib/projectMaster';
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
  CheckCircle2,
  Circle,
  ArrowLeft,
  Check,
  FileText,
  Undo2,
  Redo2,
  Sparkles,
  Globe,
  ArrowUpRight,
  Pencil,
  PanelTop,
  X,
} from 'lucide-react';
import {
  EditorAiSheet,
  SlashCommandMenu,
  SlashCommandItem,
  SlashTriggerMatch,
  EditorAiSnapshot,
  captureEditorAiSnapshot,
  applyAiHtmlToEditor,
  detectSlashCommandTrigger,
} from '../EditorAiAssistant';

interface ProjectSectionEditorProps {
  projectId: string;
  section: ProjectSection;
  onUpdateSection: (
    projectId: string,
    sectionId: string,
    updates: Partial<Pick<ProjectSection, 'title' | 'content' | 'status' | 'order'>>
  ) => void;
  onToggleStatus: (projectId: string, sectionId: string) => void;
  onFlushSave: (projectId: string) => void;
  inlineMaster?: boolean;
  isSingleMode?: boolean;
  isMobileSheet?: boolean;
  onDone?: () => void;
  onOpenQuickReference?: () => void;
  isQuickReferenceOpen?: boolean;
  linkedReferencesCount?: number;
  insertRequest?: { nonce: number; html: string } | null;
  projectTitle?: string;
  previousSectionSnippet?: string;
}

export const ProjectSectionEditor: React.FC<ProjectSectionEditorProps> = ({
  projectId,
  section,
  onUpdateSection,
  onToggleStatus,
  onFlushSave,
  inlineMaster = false,
  isSingleMode = false,
  isMobileSheet = false,
  onDone,
  onOpenQuickReference,
  isQuickReferenceOpen = false,
  linkedReferencesCount = 0,
  insertRequest = null,
  projectTitle,
  previousSectionSnippet,
}) => {
  const proseScrollRef = useScrollRestoration<HTMLDivElement>(
    !inlineMaster ? `project-sec:${projectId}:${section.id}` : null
  );

  const [title, setTitle] = useState(section.title || '');
  const [isEditorFocused, setIsEditorFocused] = useState(false);
  const [showLinkDialog, setShowLinkDialog] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [activeWebLinkPopover, setActiveWebLinkPopover] = useState<{
    href: string;
    title: string;
    coords: { left: number; top: number; bottom: number };
  } | null>(null);
  const [showAiSheet, setShowAiSheet] = useState(false);
  const showAiSheetRef = useRef(false);
  showAiSheetRef.current = showAiSheet;
  const [aiInitialTab, setAiInitialTab] = useState<'edit' | 'ask'>('edit');
  const [aiSnapshot, setAiSnapshot] = useState<EditorAiSnapshot | null>(null);
  const [aiAutoRunAction, setAiAutoRunAction] = useState<WritingAssistAction | null>(null);
  const [slashTrigger, setSlashTrigger] = useState<SlashTriggerMatch | null>(null);
  const [desktopSelectionCoords, setDesktopSelectionCoords] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const isKeyboardOpen = useVirtualKeyboardOpen();

  // Anti-race refs matching TiptapEditor pattern
  const projectIdRef = useRef(projectId);
  const sectionIdRef = useRef(section.id);
  const onUpdateRef = useRef(onUpdateSection);
  const onFlushRef = useRef(onFlushSave);
  const isSyncingFromPropRef = useRef(false);
  const blurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedKeyRef = useRef(`${projectId}::${section.id}`);
  const lastConsumedInsertNonceRef = useRef<number>(0);

  onUpdateRef.current = onUpdateSection;
  onFlushRef.current = onFlushSave;

  useBackOverlay(
    showLinkDialog,
    () => setShowLinkDialog(false),
    `project-sec-link-${section.id}`
  );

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
          class:
            'text-[#9A3412] dark:text-[#EA580C] underline decoration-[#9A3412]/40 hover:decoration-[#9A3412]',
        },
      }),
      Placeholder.configure({
        placeholder: 'Mulai menulis draf, argumen, atau menyusun bahan di sini...',
      }),
    ],
    content: section.content || '<p></p>',
    editorProps: {
      attributes: {
        class: `tiptap max-w-none focus:outline-none ${
          inlineMaster ? 'min-h-[160px]' : 'min-h-[180px] md:min-h-[360px]'
        } text-[15px] sm:text-[16px] leading-[1.8] text-[#292524] dark:text-[#E7E5E4] font-normal selection:bg-[#9A3412]/15 selection:text-[#9A3412] dark:selection:bg-[#C2410C]/30 dark:selection:text-[#FDBA74]`,
      },
      scrollThreshold: { top: 24, right: 0, bottom: 32, left: 0 },
      scrollMargin: { top: 24, right: 0, bottom: 32, left: 0 },
      handleClick: (_view, _pos, event) => {
        const anchor = (event.target as HTMLElement | null)?.closest?.('a');
        if (!anchor) {
          setActiveWebLinkPopover(null);
          return false;
        }
        const safeHref = normalizeWebUrl(anchor.getAttribute('href'));
        if (!safeHref) {
          setActiveWebLinkPopover(null);
          return false;
        }
        event.preventDefault();
        const rect = anchor.getBoundingClientRect();
        setActiveWebLinkPopover({
          href: safeHref,
          title: formatWebUrlDisplay(safeHref),
          coords: { left: rect.left, top: rect.top, bottom: rect.bottom },
        });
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
      onFlushRef.current(projectIdRef.current);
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
      if (!ed.isActive('link')) {
        setActiveWebLinkPopover(null);
      }
      if (showAiSheetRef.current) {
        setAiSnapshot(captureEditorAiSnapshot(ed));
      }
    },
    onUpdate: ({ editor: ed }) => {
      setSlashTrigger(detectSlashCommandTrigger(ed));
      if (!ed.isActive('link')) {
        setActiveWebLinkPopover(null);
      }
      if (ed.state.selection.empty) {
        setDesktopSelectionCoords(null);
      }
      if (isSyncingFromPropRef.current) return;
      const html = ed.getHTML();
      onUpdateRef.current(projectIdRef.current, sectionIdRef.current, { content: html });
    },
  });

  // Switch active section cleanly without writing stale HTML across sections
  useEffect(() => {
    const nextKey = `${projectId}::${section.id}`;
    if (loadedKeyRef.current !== nextKey) {
      onFlushRef.current(projectIdRef.current);
      loadedKeyRef.current = nextKey;
      projectIdRef.current = projectId;
      sectionIdRef.current = section.id;
      setTitle(section.title || '');
      setShowAiSheet(false);
      setAiSnapshot(null);
      setAiAutoRunAction(null);
      setSlashTrigger(null);
      setDesktopSelectionCoords(null);
      if (editor && !editor.isDestroyed) {
        isSyncingFromPropRef.current = true;
        editor.commands.setContent(section.content || '<p></p>');
        isSyncingFromPropRef.current = false;
      }
      return;
    }

    // Same section: sync remote updates safely when not actively typing
    if (editor && !editor.isDestroyed && !editor.isFocused) {
      const incoming = section.content || '<p></p>';
      if (editor.getHTML() !== incoming) {
        isSyncingFromPropRef.current = true;
        editor.commands.setContent(incoming);
        isSyncingFromPropRef.current = false;
      }
    }
    setTitle((prev) => (prev !== section.title ? section.title || '' : prev));
  }, [projectId, section.id, section.content, section.title, editor]);

  const formatState = useEditorFormatState(editor);

  // Flush on unmount
  useEffect(() => {
    return () => {
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current);
      }
      onFlushRef.current(projectIdRef.current);
    };
  }, []);

  // Handle external snippet insertion from Referensi panel / quick sheet
  useEffect(() => {
    if (!insertRequest || !editor || editor.isDestroyed) return;
    if (insertRequest.nonce === lastConsumedInsertNonceRef.current) return;
    lastConsumedInsertNonceRef.current = insertRequest.nonce;
    editor.chain().focus().insertContent(insertRequest.html).run();
  }, [insertRequest, editor]);

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTitle = e.target.value;
    setTitle(nextTitle);
    onUpdateRef.current(projectIdRef.current, sectionIdRef.current, { title: nextTitle });
  };

  const handleTitleBlur = () => {
    const clean = title.trim() || 'Bagian Tanpa Judul';
    if (clean !== title) {
      setTitle(clean);
      onUpdateRef.current(projectIdRef.current, sectionIdRef.current, { title: clean });
    }
    onFlushRef.current(projectIdRef.current);
  };

  const handleOpenLinkDialog = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    const currentHref = (editor.getAttributes('link').href as string | undefined) || '';
    setLinkUrl(normalizeWebUrl(currentHref) || '');
    setLinkLabel('');
    setLinkError(null);
    setActiveWebLinkPopover(null);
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

  // Keep caret comfortably visible inside scroll container when mobile keyboard opens/resizes
  useEffect(() => {
    if (inlineMaster) return;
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
  }, [inlineMaster, isKeyboardOpen, isEditorFocused, editor]);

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

  const wordCount = useMemo(() => countWordsFromContent(section.content || ''), [section.content]);
  const isDone = section.status === 'done';

  if (!editor) return null;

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
      </>
    );
  };

  const showMobileToolbar = isKeyboardOpen && isEditorFocused && !showLinkDialog && !showAiSheet;

  return (
    <div
      className={`relative flex flex-col bg-white dark:bg-[#1E1C1A] ${
        inlineMaster
          ? 'rounded-xl border border-[#9A3412]/50 dark:border-[#EA580C]/50 shadow-sm'
          : isMobileSheet
          ? 'h-full min-h-0 overflow-hidden'
          : 'h-full min-h-0 rounded-2xl border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xs overflow-hidden'
      }`}
    >
      {/* Top Action Header */}
      <div
        className={`flex items-center justify-between gap-2 border-b border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2]/80 dark:bg-[#221F1E]/85 shrink-0 ${
          isMobileSheet ? 'px-2.5 py-2' : inlineMaster ? 'px-3 py-2' : 'px-4 py-2.5'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isMobileSheet && onDone && (
            <button
              type="button"
              onClick={() => {
                onFlushRef.current(projectIdRef.current);
                onDone();
              }}
              aria-label="Kembali"
              title="Kembali"
              className="p-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#1E1C1A] text-[#221F1D] dark:text-[#EDE8E1] flex items-center justify-center shrink-0"
            >
              <ArrowLeft size={15} />
            </button>
          )}

          {!isSingleMode && (
            <button
              type="button"
              onClick={() => onToggleStatus(projectId, section.id)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors shrink-0 ${
                isDone
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                  : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#272422] text-[#6B635B] dark:text-[#A8A196] hover:border-[#9A3412]'
              }`}
            >
              {isDone ? <CheckCircle2 size={12} /> : <Circle size={12} />}
              <span>{isDone ? 'Selesai' : 'Draf'}</span>
            </button>
          )}

          {(!isMobileSheet || isSingleMode) && (
            <span className="text-[11px] font-mono tabular-nums text-[#9C9388] dark:text-[#736C62] inline-flex items-center gap-1 truncate">
              <FileText size={11} />
              <span>{wordCount.toLocaleString()} kata</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenQuickReference && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onOpenQuickReference}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition-colors ${
                isQuickReferenceOpen
                  ? 'border-[#9A3412] dark:border-[#EA580C] bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C]'
                  : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C]'
              }`}
            >
              <PanelTop size={12} />
              <span>
                {isQuickReferenceOpen
                  ? 'Tutup Bahan'
                  : `Bahan${linkedReferencesCount > 0 ? ` (${linkedReferencesCount})` : ''}`}
              </span>
            </button>
          )}

          {inlineMaster && onDone && (
            <button
              type="button"
              onClick={() => {
                onFlushRef.current(projectIdRef.current);
                onDone();
              }}
              className="px-3 py-1.5 rounded-lg bg-[#9A3412] dark:bg-[#EA580C] text-white text-[11px] font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] flex items-center gap-1 transition-colors"
            >
              <Check size={12} />
              <span>Selesai Edit</span>
            </button>
          )}
        </div>
      </div>

      {/* Shared Desktop Formatting Toolbar (same controls & feel as TiptapEditor) */}
      <div className="hidden md:flex items-center justify-between px-4 py-2 border-b border-[#E8E2D8]/60 dark:border-[#2F2B28]/60 bg-[#F5EFEB]/50 dark:bg-[#1E1C1A]/50 shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1 bg-white/70 dark:bg-[#272422]/70 border border-[#E8E2D8] dark:border-[#332F2C] rounded-lg p-0.5 shadow-xs">
          {renderToolbarButtons(false)}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-[#9C9388] dark:text-[#736C62] font-mono shrink-0 ml-2">
          <span>Auto-saved</span>
        </div>
      </div>

      {/* Link Dialog */}
      {showLinkDialog && (
        <div className="absolute top-14 sm:top-20 left-1/2 -translate-x-1/2 z-40 w-[min(20rem,calc(100vw-2rem))] p-3 bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] rounded-xl shadow-xl space-y-2">
          <p className="text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1]">
            Sisipkan Tautan Web
          </p>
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
            placeholder="https://example.com"
            className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#FAF7F2] dark:bg-[#151413] text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none focus:border-[#9A3412]"
            autoFocus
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
                Batal
              </button>
              <button
                type="button"
                onClick={handleSetLink}
                className="text-xs px-3 py-1 bg-[#9A3412] dark:bg-[#EA580C] text-white rounded-md hover:bg-[#78280E]"
              >
                Terapkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scrollable Editor Canvas */}
      <div
        ref={proseScrollRef}
        className={`${
          inlineMaster
            ? 'px-3 sm:px-5 py-3 sm:py-4'
            : isMobileSheet
            ? 'noesis-editor-scroll flex-1 min-h-0 overflow-y-auto px-3 py-3'
            : 'noesis-editor-scroll flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 lg:px-10 py-4 sm:py-6'
        }`}
      >
        {!isSingleMode && (
          <>
            <div className={inlineMaster ? 'mb-2' : 'mb-3'}>
              <input
                type="text"
                value={title}
                onChange={handleTitleChange}
                onBlur={handleTitleBlur}
                placeholder="Judul Bagian..."
                className={`w-full font-serif font-medium tracking-tight bg-transparent text-[#221F1D] dark:text-[#EDE8E1] focus:outline-none placeholder:text-[#9C9388]/60 dark:placeholder:text-[#736C62]/60 border-none p-0 ${
                  inlineMaster ? 'text-xl sm:text-2xl' : 'text-xl sm:text-3xl'
                }`}
              />
            </div>

            <div className="h-px w-full bg-[#E8E2D8] dark:bg-[#2F2B28] mb-3 sm:mb-4" />
          </>
        )}

        <EditorContent
          editor={editor}
          className={`cursor-text ${inlineMaster ? 'pb-4' : 'pb-6 md:pb-20'}`}
        />
      </div>

      {/* Mobile Formatting Toolbar: Static flex footer when full/sheet editor, clean fixed fallback if inlineMaster */}
      {showMobileToolbar && (
        <div
          onMouseDown={keepFocus}
          className={
            inlineMaster
              ? 'md:hidden fixed left-0 right-0 bottom-[var(--noesis-kb-offset,0px)] z-50 bg-[#F5EFEB] dark:bg-[#1E1C1A] border-t border-[#E8E2D8] dark:border-[#2F2B28] px-2.5 py-1.5'
              : 'md:hidden shrink-0 z-20 bg-[#F5EFEB] dark:bg-[#1E1C1A] border-t border-[#E8E2D8] dark:border-[#2F2B28] px-2.5 py-1.5'
          }
          role="toolbar"
          aria-label="Editor formatting toolbar"
        >
          <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {renderToolbarButtons(true)}
          </div>
        </div>
      )}

      {/* Desktop-only Floating AI Selection Pill */}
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

      {/* Active Web URL Quick Action Popover */}
      {activeWebLinkPopover && !showAiSheet && (
        <div
          style={computeFloatingPopoverStyle(activeWebLinkPopover.coords)}
          onMouseDown={(e) => e.preventDefault()}
          className="fixed z-40 max-w-[min(21rem,calc(100vw-1.5rem))] px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xl flex items-center gap-2 animate-in fade-in duration-100"
        >
          <Globe size={13} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
          <span className="font-mono text-[11px] text-[#221F1D] dark:text-[#EDE8E1] truncate max-w-[145px]">
            {activeWebLinkPopover.title}
          </span>
          <a
            href={activeWebLinkPopover.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setActiveWebLinkPopover(null)}
            className="px-2 py-1 rounded-lg bg-[#9A3412] dark:bg-[#EA580C] text-white text-[11px] font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors flex items-center gap-1 shrink-0"
          >
            <span>Buka</span>
            <ArrowUpRight size={11} />
          </a>
          <button
            type="button"
            onClick={() => {
              setLinkUrl(activeWebLinkPopover.href);
              setLinkLabel('');
              setLinkError(null);
              setActiveWebLinkPopover(null);
              setShowLinkDialog(true);
            }}
            className="p-1 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#F5EFEB] dark:hover:bg-[#272422] transition-colors shrink-0"
            title="Ubah URL"
            aria-label="Ubah URL"
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            onClick={() => {
              editor?.chain().focus().extendMarkRange('link').unsetLink().run();
              setActiveWebLinkPopover(null);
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
      {!showAiSheet && (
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
        contextKind="project"
        noteId={`project:${projectId}:${section.id}`}
        initialTab={aiInitialTab}
        snapshot={aiSnapshot}
        getLatestSnapshot={() =>
          editor && !editor.isDestroyed ? captureEditorAiSnapshot(editor) : null
        }
        title={title}
        projectTitle={projectTitle}
        sectionTitle={title || section.title}
        previousSectionSnippet={previousSectionSnippet}
        autoRunAction={aiAutoRunAction}
        onConsumeAutoRun={() => setAiAutoRunAction(null)}
        onApply={(html, applyMode, targetSnapshot) => {
          const snap = targetSnapshot || aiSnapshot;
          if (editor && snap) {
            applyAiHtmlToEditor(editor, snap, html, applyMode);
          }
        }}
        overlayKey={`project-ai-sheet-${projectId}-${section.id}`}
      />
    </div>
  );
};
