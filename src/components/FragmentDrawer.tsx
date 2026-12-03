import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNoesis } from '../context/NoesisContext';
import { FragmentType, TagSuggestionResult } from '../types';
import {
  X,
  Feather,
  BookOpen,
  Lightbulb,
  Tag,
  Star,
  Trash2,
  Copy,
  Check,
  Plus,
  Quote,
  Sparkles,
  ArrowUpRight,
  GitBranch,
  FileText,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { useBackOverlay } from '../hooks/useBackOverlay';
import { useScrollRestoration } from '../hooks/useScrollRestoration';
import {
  collectWorkspaceTags,
  requestSuggestTags,
  requestSuggestTitle,
  MAX_AI_TAGS_PER_ITEM,
} from '../lib/discoverAi';
import { TagSuggestionsPanel } from './TagSuggestionsPanel';
import { hasWikilinkToTarget } from '../lib/wikilinks';

export const FragmentDrawer: React.FC = () => {
  const {
    isFragmentDrawerOpen,
    activeFragmentId,
    closeFragmentDrawer,
    notes,
    fragments,
    approvedConnections,
    unlinkDiscoverConnection,
    openFragmentDrawer,
    openNoteFromFragment,
    promoteFragmentToNote,
    createFragment,
    updateFragment,
    flushFragmentSave,
    deleteFragment,
    toggleStarFragment,
    manualEmbedFragment,
    manualRemoveEmbedFragment,
  } = useNoesis();

  const bodyScrollRef = useScrollRestoration<HTMLDivElement>(
    activeFragmentId ? `fragment:${activeFragmentId}` : null
  );

  const activeFragment = fragments.find((f) => f.id === activeFragmentId);
  const isCreateMode = !activeFragment;

  // Unified State
  const [selectedType, setSelectedType] = useState<FragmentType>('thought');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [source, setSource] = useState('');
  const [tagsList, setTagsList] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [isCopied, setIsCopied] = useState(false);
  const [isSavedNotice, setIsSavedNotice] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isEmbeddingLoading, setIsEmbeddingLoading] = useState(false);
  const [showPromoteConfirm, setShowPromoteConfirm] = useState(false);
  const [isPromoting, setIsPromoting] = useState(false);
  const [promoteError, setPromoteError] = useState<string | null>(null);
  const [isSuggestingTags, setIsSuggestingTags] = useState(false);
  const [tagSuggestError, setTagSuggestError] = useState<string | null>(null);
  const [tagSuggestResult, setTagSuggestResult] = useState<TagSuggestionResult | null>(null);
  const [pendingTagSuggestions, setPendingTagSuggestions] = useState<string[]>([]);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isGeneratingTitle, setIsGeneratingTitle] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);

  const titleRef = useRef(title);
  titleRef.current = title;

  const drawerSessionKey = `${isFragmentDrawerOpen}:${activeFragmentId || 'new'}`;
  const drawerSessionKeyRef = useRef(drawerSessionKey);
  drawerSessionKeyRef.current = drawerSessionKey;

  useBackOverlay(showDeleteConfirm, () => setShowDeleteConfirm(false), 'fragment-delete-modal');
  useBackOverlay(
    showPromoteConfirm && !isPromoting,
    () => {
      setShowPromoteConfirm(false);
      setPromoteError(null);
    },
    'fragment-promote-confirm'
  );

  const handleConfirmPromote = async () => {
    if (!activeFragment || isPromoting) return;
    setIsPromoting(true);
    setPromoteError(null);
    const res = await promoteFragmentToNote(activeFragment.id);
    setIsPromoting(false);
    if (!res.ok) {
      setPromoteError(res.error || 'Gagal memindahkan Fragment menjadi Note.');
    } else {
      setShowPromoteConfirm(false);
    }
  };

  const handleTriggerFragmentEmbed = async () => {
    if (!activeFragment) return;
    setIsEmbeddingLoading(true);
    await manualEmbedFragment(activeFragment.id);
    setIsEmbeddingLoading(false);
  };

  const handleRemoveFragmentEmbed = async () => {
    if (!activeFragment) return;
    setIsEmbeddingLoading(true);
    await manualRemoveEmbedFragment(activeFragment.id);
    setIsEmbeddingLoading(false);
  };

  const getEmbedStatus = () => {
    if (!activeFragment?.embeddedAt) {
      return {
        label: 'Not Embedded',
        dotClass: 'bg-stone-400 dark:bg-stone-500',
        pulse: false,
        tooltip: 'Status Embedding: Belum Ter-embed',
      };
    }
    const lastModified = activeFragment.updatedAt || activeFragment.date;
    const isOutdated =
      lastModified &&
      new Date(lastModified).getTime() - new Date(activeFragment.embeddedAt).getTime() > 3000;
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

  useEffect(() => {
    if (activeFragmentId && activeFragment) {
      setSelectedType(activeFragment.type);
      setTitle(activeFragment.title);
      setContent(activeFragment.content);
      setSource(activeFragment.source || '');
      setTagsList(activeFragment.tags || []);
      setTagInput('');
    } else if (!activeFragmentId) {
      setSelectedType('thought');
      setTitle('');
      setContent('');
      setSource('');
      setTagsList([]);
      setTagInput('');
    }
    setShowPromoteConfirm(false);
    setIsPromoting(false);
    setPromoteError(null);
    setIsSuggestingTags(false);
    setTagSuggestError(null);
    setTagSuggestResult(null);
    setPendingTagSuggestions([]);
    setIsCapturing(false);
    setIsGeneratingTitle(false);
    setTitleError(null);
    // Intentionally depend on [activeFragmentId, isFragmentDrawerOpen] (not [activeFragment])
    // so live typing or background sync updates never overwrite cursor / input state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFragmentId, isFragmentDrawerOpen]);

  const workspaceTags = useMemo(() => collectWorkspaceTags(notes, fragments, 100), [notes, fragments]);
  const workspaceTagSet = useMemo(() => new Set(workspaceTags), [workspaceTags]);

  if (!isFragmentDrawerOpen) return null;

  // Resolve Notes & Fragments linked to this Fragment via approved Discover connections
  const connectedItems: { id: string; kind: 'note' | 'fragment'; title: string; type: string }[] = [];
  if (!isCreateMode && activeFragment && approvedConnections.length > 0) {
    const linkedIds = new Set<string>();
    for (const pairKey of approvedConnections) {
      const [idA, idB] = pairKey.split('::');
      if (idA === activeFragment.id) linkedIds.add(idB);
      else if (idB === activeFragment.id) linkedIds.add(idA);
    }

    for (const n of notes) {
      if (!n.archived && linkedIds.has(n.id)) {
        connectedItems.push({
          id: n.id,
          kind: 'note',
          title: n.title || 'Untitled Note',
          type: n.type,
        });
      }
    }

    for (const f of fragments) {
      if (f.id !== activeFragment.id && linkedIds.has(f.id)) {
        connectedItems.push({
          id: f.id,
          kind: 'fragment',
          title: f.title || 'Untitled Fragment',
          type: f.type,
        });
      }
    }
  }

  const backlinkNotes =
    !isCreateMode && activeFragment
      ? notes.filter(
          (n) => !n.archived && hasWikilinkToTarget(n.content, 'fragment', activeFragment.id)
        )
      : [];

  const categories: { id: FragmentType; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
    { id: 'thought', label: 'Thought', icon: Feather },
    { id: 'reference', label: 'Reference', icon: BookOpen },
    { id: 'idea', label: 'Idea', icon: Lightbulb },
  ];

  // Handlers for inputs
  const handleTypeSelect = (newType: FragmentType) => {
    setSelectedType(newType);
    if (!isCreateMode && activeFragment) {
      updateFragment(activeFragment.id, { type: newType });
    }
  };

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (titleError) setTitleError(null);
    if (!isCreateMode && activeFragment) {
      updateFragment(activeFragment.id, { title: val });
    }
  };

  const handleContentChange = (val: string) => {
    setContent(val);
    if (titleError) setTitleError(null);
    if (!isCreateMode && activeFragment) {
      updateFragment(activeFragment.id, { content: val });
    }
  };

  const handleGenerateTitle = async () => {
    if (isGeneratingTitle || isCapturing || isPromoting) return;

    const requestKey = drawerSessionKeyRef.current;
    const targetFragmentId = !isCreateMode && activeFragment ? activeFragment.id : null;
    const titleAtStart = titleRef.current;
    const trimmedContent = content.trim();

    if (trimmedContent.length < 6) {
      setTitleError(
        'Tulis isi fragment dulu (minimal beberapa kata) sebelum membuat judul otomatis.'
      );
      return;
    }

    setIsGeneratingTitle(true);
    setTitleError(null);

    try {
      const res = await requestSuggestTitle({
        kind: 'fragment',
        content: trimmedContent,
        currentTitle: titleAtStart.trim() || undefined,
        source: source.trim() || undefined,
        itemType: selectedType,
        tags: tagsList,
      });

      if (drawerSessionKeyRef.current !== requestKey) return;
      if (titleRef.current !== titleAtStart) return;

      if (res.title) {
        setTitle(res.title);
        if (targetFragmentId) {
          updateFragment(targetFragmentId, { title: res.title });
          flushFragmentSave(targetFragmentId);
        }
      }
    } catch (err: any) {
      if (drawerSessionKeyRef.current !== requestKey) return;
      setTitleError(err?.message || 'Gagal membuat judul otomatis.');
    } finally {
      if (drawerSessionKeyRef.current === requestKey) {
        setIsGeneratingTitle(false);
      }
    }
  };

  const handleSourceChange = (val: string) => {
    setSource(val);
    if (!isCreateMode && activeFragment) {
      updateFragment(activeFragment.id, { source: val.trim() || undefined });
    }
  };

  const handleFieldBlur = () => {
    if (!isCreateMode && activeFragment) {
      flushFragmentSave(activeFragment.id);
    }
  };

  const handleAddTag = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!tagInput.trim()) return;
    const cleaned = tagInput.trim().toLowerCase().replace(/^#/, '');
    if (cleaned && !tagsList.includes(cleaned)) {
      const nextTags = [...tagsList, cleaned];
      setTagsList(nextTags);
      setPendingTagSuggestions((prev) => prev.filter((t) => t !== cleaned));
      if (!isCreateMode && activeFragment) {
        updateFragment(activeFragment.id, { tags: nextTags });
      }
    }
    setTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const nextTags = tagsList.filter((t) => t !== tagToRemove);
    setTagsList(nextTags);
    if (!isCreateMode && activeFragment) {
      updateFragment(activeFragment.id, { tags: nextTags });
    }
  };

  const handleSuggestTags = async () => {
    if (isSuggestingTags) return;
    setTagSuggestError(null);

    if (tagsList.length >= MAX_AI_TAGS_PER_ITEM) {
      setTagSuggestError(
        `Tag sudah mencapai batas ideal (${MAX_AI_TAGS_PER_ITEM} tag). Hapus salah satu tag jika ingin saran baru.`
      );
      return;
    }

    const requestKey = drawerSessionKey;
    setIsSuggestingTags(true);
    try {
      const res = await requestSuggestTags({
        kind: 'fragment',
        title,
        content,
        source,
        itemType: selectedType,
        currentTags: tagsList,
        existingTags: workspaceTags,
        maxSuggestions: Math.min(3, MAX_AI_TAGS_PER_ITEM - tagsList.length),
        maxTotalTags: MAX_AI_TAGS_PER_ITEM,
      });

      if (drawerSessionKeyRef.current !== requestKey) return;

      const existingSet = new Set(tagsList.map((t) => t.toLowerCase()));
      const filtered = (res.suggestedTags || []).filter((t) => !existingSet.has(t.toLowerCase()));
      setTagSuggestResult(res);
      setPendingTagSuggestions(filtered);
    } catch (err: any) {
      if (drawerSessionKeyRef.current !== requestKey) return;
      setTagSuggestError(err?.message || 'Gagal meminta saran tag AI.');
    } finally {
      if (drawerSessionKeyRef.current === requestKey) {
        setIsSuggestingTags(false);
      }
    }
  };

  const handleApplySuggestedTag = (tag: string) => {
    if (!tagsList.includes(tag)) {
      const nextTags = [...tagsList, tag];
      setTagsList(nextTags);
      if (!isCreateMode && activeFragment) {
        updateFragment(activeFragment.id, { tags: nextTags });
      }
    }
    setPendingTagSuggestions((prev) => prev.filter((t) => t !== tag));
  };

  const handleApplyAllSuggestedTags = () => {
    if (pendingTagSuggestions.length === 0) return;
    const nextTags = [...tagsList];
    for (const tag of pendingTagSuggestions) {
      if (!nextTags.includes(tag)) nextTags.push(tag);
    }
    setTagsList(nextTags);
    if (!isCreateMode && activeFragment) {
      updateFragment(activeFragment.id, { tags: nextTags });
    }
    setPendingTagSuggestions([]);
  };

  const handleDismissTagSuggestions = () => {
    setTagSuggestResult(null);
    setPendingTagSuggestions([]);
  };

  // Submit in Create Mode
  const handleCreateSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isCapturing || isGeneratingTitle || isSavedNotice) return;

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle && !trimmedContent) return;

    let resolvedTitle = trimmedTitle;
    const requestKey = drawerSessionKeyRef.current;

    if (!resolvedTitle) {
      const canAutoTitle =
        trimmedContent.length >= 6 &&
        (typeof navigator === 'undefined' || navigator.onLine !== false);

      if (canAutoTitle) {
        setIsCapturing(true);
        try {
          const res = await requestSuggestTitle({
            kind: 'fragment',
            content: trimmedContent,
            source: source.trim() || undefined,
            itemType: selectedType,
            tags: tagsList,
          });

          if (drawerSessionKeyRef.current !== requestKey) return;

          if (res.title?.trim()) {
            resolvedTitle = res.title.trim();
            setTitle(resolvedTitle);
          }
        } catch {
          // Fail gracefully to Untitled Fragment if AI or network is unavailable
        } finally {
          if (drawerSessionKeyRef.current === requestKey) {
            setIsCapturing(false);
          }
        }
      }

      if (drawerSessionKeyRef.current !== requestKey) return;
      if (!resolvedTitle) {
        resolvedTitle = 'Untitled Fragment';
      }
    }

    createFragment({
      type: selectedType,
      title: resolvedTitle,
      content: trimmedContent,
      tags: tagsList.length > 0 ? tagsList : ['fragment'],
      source: source.trim() || undefined,
    });

    setIsSavedNotice(true);
    setTimeout(() => {
      setIsSavedNotice(false);
      closeFragmentDrawer();
    }, 350);
  };

  // Copy content in View/Edit Mode
  const handleCopyContent = () => {
    if (!activeFragment) return;
    const textToCopy = [
      title,
      content,
      source ? `— ${source}` : null,
      tagsList.length ? tagsList.map((t) => `#${t}`).join(' ') : null,
    ]
      .filter(Boolean)
      .join('\n\n');

    navigator.clipboard?.writeText(textToCopy);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
      onClick={() => {
        if (!isPromoting && !isCapturing) closeFragmentDrawer();
      }}
    >
      <div
        className="w-full sm:w-[480px] lg:w-[540px] h-full bg-[#FAF7F2] dark:bg-[#1A1817] border-l border-[#E8E2D8] dark:border-[#2F2B28] shadow-2xl flex flex-col justify-between overflow-hidden animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ========================================================================= */}
        {/* HEADER: Distinguished only between Create Mode and View/Edit Mode         */}
        {/* ========================================================================= */}
        {isCreateMode ? (
          <div className="px-3.5 sm:px-5 py-2.5 sm:py-3.5 border-b border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between shrink-0 bg-[#FAF7F2] dark:bg-[#1A1817]">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] flex items-center justify-center">
                <Feather size={14} />
              </div>
              <h2 className="font-serif text-base sm:text-lg font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                Capture Fragment
              </h2>
            </div>

            <button
              type="button"
              disabled={isCapturing}
              onClick={closeFragmentDrawer}
              className="p-1.5 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] disabled:opacity-50 transition-colors"
              title="Close"
            >
              <X size={18} />
            </button>
          </div>
        ) : (
          <div className="px-3.5 sm:px-5 py-2.5 sm:py-3.5 border-b border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between shrink-0 bg-[#FAF7F2] dark:bg-[#1A1817]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#9A3412] dark:text-[#EA580C] font-semibold">
                {activeFragment.type}
              </span>
              <span className="text-[#9C9388]">·</span>
              <span className="text-[11px] font-mono text-[#9C9388] dark:text-[#736C62] truncate">
                {activeFragment.date}
              </span>
            </div>

            {/* Action Toolbar */}
            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
              {/* Embedding Status Indicator Dot */}
              {(() => {
                const status = getEmbedStatus();
                return (
                  <button
                    type="button"
                    onClick={handleTriggerFragmentEmbed}
                    disabled={isEmbeddingLoading}
                    title={`${status.tooltip} — Klik untuk ${activeFragment.embeddedAt ? 're-sync' : 'embed'}`}
                    className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors text-[#6B635B] dark:text-[#A8A196] group cursor-pointer"
                  >
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${status.dotClass} ${
                        isEmbeddingLoading ? 'animate-ping' : status.pulse ? 'animate-pulse' : ''
                      }`}
                    />
                    <span className="hidden sm:inline text-[10px] font-mono text-[#9C9388] dark:text-[#736C62] group-hover:text-[#221F1D] dark:group-hover:text-[#EDE8E1] transition-colors">
                      {status.label}
                    </span>
                  </button>
                );
              })()}

              {/* Favorite Star */}
              <button
                type="button"
                onClick={() => toggleStarFragment(activeFragment.id)}
                className={`p-1.5 rounded-lg transition-colors ${
                  activeFragment.starred
                    ? 'text-[#B45309] dark:text-[#F59E0B] bg-[#FEF3C7] dark:bg-[#78350F]/40'
                    : 'text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422]'
                }`}
                title={activeFragment.starred ? 'Favorited' : 'Add to Favorites'}
              >
                <Star size={16} fill={activeFragment.starred ? 'currentColor' : 'none'} />
              </button>

              {/* Copy Text */}
              <button
                type="button"
                onClick={handleCopyContent}
                className="p-1.5 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors"
                title="Copy Fragment Content"
              >
                {isCopied ? (
                  <Check size={16} className="text-emerald-600" />
                ) : (
                  <Copy size={16} />
                )}
              </button>

              {/* Delete Fragment */}
              <button
                type="button"
                disabled={isPromoting}
                onClick={() => setShowDeleteConfirm(true)}
                className="p-1.5 rounded-lg text-[#9C9388] hover:text-red-600 hover:bg-[#ECE4DC] dark:hover:bg-[#272422] disabled:opacity-50 transition-colors"
                title="Delete Fragment"
              >
                <Trash2 size={16} />
              </button>

              {/* Close Drawer */}
              <button
                type="button"
                disabled={isPromoting}
                onClick={closeFragmentDrawer}
                className="p-1.5 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] disabled:opacity-50 transition-colors ml-0.5"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* BODY: Compact, Unified Canvas for Create and View/Edit Modes              */}
        {/* ========================================================================= */}
        <div ref={bodyScrollRef} className="flex-1 overflow-y-auto px-3.5 sm:px-5 py-3.5 sm:py-4 space-y-4">
          {/* Compact Category Switcher Pill Tabs (Centered on mobile) */}
          <div className="w-full flex justify-center sm:justify-start">
            <div className="inline-flex items-center gap-1 p-1 bg-[#F5EFEB] dark:bg-[#221F1E] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28]">
              {categories.map((c) => {
                const isSelected = selectedType === c.id;
                const Icon = c.icon;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleTypeSelect(c.id)}
                    className={`px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
                      isSelected
                        ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                        : 'text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                    }`}
                  >
                    <Icon size={12} />
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Seamless Title & Content Writing Canvas */}
          <div className="space-y-2">
            <div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  onBlur={handleFieldBlur}
                  className="flex-1 min-w-0 font-serif text-xl sm:text-2xl font-medium text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388]/65 dark:placeholder:text-[#736C62] bg-transparent border-none focus:outline-none py-0.5"
                  placeholder={
                    isCreateMode
                      ? 'Title (opsional — terisi otomatis saat Capture)...'
                      : 'Untitled Fragment...'
                  }
                />
                <button
                  type="button"
                  onClick={handleGenerateTitle}
                  disabled={isGeneratingTitle || isCapturing || isPromoting}
                  title={
                    title.trim()
                      ? 'Buat ulang judul otomatis dengan AI'
                      : 'Buat judul otomatis dengan AI'
                  }
                  aria-label={
                    title.trim()
                      ? 'Buat ulang judul otomatis dengan AI'
                      : 'Buat judul otomatis dengan AI'
                  }
                  className="shrink-0 w-8 h-8 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-[#F5EFEB]/70 dark:bg-[#221F1E] text-[#6B635B] dark:text-[#A8A196] hover:text-[#9A3412] dark:hover:text-[#EA580C] hover:border-[#9A3412]/40 dark:hover:border-[#EA580C]/40 hover:bg-[#9A3412]/5 dark:hover:bg-[#EA580C]/10 disabled:opacity-60 transition-colors flex items-center justify-center cursor-pointer"
                >
                  {isGeneratingTitle ? (
                    <Loader2 size={14} className="animate-spin text-[#9A3412] dark:text-[#EA580C]" />
                  ) : (
                    <Sparkles size={14} />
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

            <div className="h-px w-full bg-[#E8E2D8]/80 dark:bg-[#2F2B28]" />

            <textarea
              value={content}
              onChange={(e) => handleContentChange(e.target.value)}
              onBlur={handleFieldBlur}
              rows={7}
              className="w-full text-sm leading-relaxed py-1 px-0 bg-transparent border-none text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388]/65 dark:placeholder:text-[#736C62] focus:outline-none resize-y min-h-[140px] sm:min-h-[160px]"
              placeholder={
                isCreateMode
                  ? 'Tulis observasi, kutipan, ide, atau pikiran cepatmu di sini...'
                  : 'Write your note...'
              }
            />
          </div>

          {/* Source & Tags (Compact Metadata Block) */}
          <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#2F2B28] space-y-3">
            {/* Source / Context */}
            <div className="relative">
              <Quote size={13} className="absolute left-3 top-2.5 text-[#9C9388]" />
              <input
                type="text"
                value={source}
                onChange={(e) => handleSourceChange(e.target.value)}
                onBlur={handleFieldBlur}
                placeholder="Source / context (e.g. Seneca Epistles, Buku, URL...)"
                className="w-full text-xs pl-8 pr-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C] transition-colors"
              />
            </div>

            {/* Tags Manager */}
            <div className="space-y-2">
              {tagsList.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {tagsList.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-mono bg-[#F5EFEB] dark:bg-[#272422] text-[#6B635B] dark:text-[#A8A196] border border-[#E8E2D8] dark:border-[#2F2B28]"
                    >
                      <span>#{t}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(t)}
                        className="text-[#9C9388] hover:text-red-600 transition-colors"
                        title="Remove tag"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddTag} className="flex gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Tag size={13} className="absolute left-3 top-2.5 text-[#9C9388]" />
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    placeholder="Add tag..."
                    className="w-full text-xs pl-8 pr-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C] transition-colors"
                  />
                </div>
                <button
                  type="submit"
                  className="px-2.5 py-2 bg-[#9A3412] dark:bg-[#EA580C] text-white rounded-xl text-xs hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors shrink-0 flex items-center justify-center"
                  title="Add tag"
                  aria-label="Add tag"
                >
                  <Plus size={14} />
                </button>
                <button
                  type="button"
                  onClick={handleSuggestTags}
                  disabled={isSuggestingTags}
                  title="Saran tag dengan AI"
                  aria-label="Saran tag dengan AI"
                  className="px-2.5 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-[#9A3412] dark:text-[#EA580C] hover:border-[#9A3412] dark:hover:border-[#EA580C] hover:bg-[#FAF7F2] dark:hover:bg-[#272422] disabled:opacity-50 transition-colors shrink-0 flex items-center justify-center cursor-pointer"
                >
                  {isSuggestingTags ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Sparkles size={14} />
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
                overlayKey={`fragment-tags-ai-${activeFragmentId || 'new'}`}
              />
            </div>
          </div>

          {/* Related Notes & Fragments (Consistent with Note Inspector) */}
          {!isCreateMode && activeFragment && (
            <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#2F2B28] space-y-2">
              <label className="text-[11px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] flex items-center gap-1.5">
                <GitBranch size={12} className="text-[#9A3412] dark:text-[#EA580C]" />
                <span>Related ({connectedItems.length + backlinkNotes.length})</span>
              </label>

              {connectedItems.length === 0 ? (
                <p className="text-xs text-[#9C9388] italic p-2.5 rounded-xl bg-white/60 dark:bg-[#221F1E]/50 border border-[#E8E2D8]/70 dark:border-[#2F2B28]/70">
                  Belum ada catatan atau fragment terkait.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {connectedItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-2 sm:p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 group"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (item.kind === 'note') {
                            openNoteFromFragment(item.id);
                          } else {
                            openFragmentDrawer(item.id);
                          }
                        }}
                        className="text-left flex-1 min-w-0"
                      >
                        <div className="font-serif text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] transition-colors">
                          {item.title}
                        </div>
                        <span
                          className={`text-[10px] font-mono uppercase ${
                            item.kind === 'fragment'
                              ? 'text-[#9A3412] dark:text-[#EA580C]'
                              : 'text-[#9C9388]'
                          }`}
                        >
                          {item.kind === 'note' ? 'Note' : 'Fragment'} · {item.type}
                        </span>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (item.kind === 'note') {
                              openNoteFromFragment(item.id);
                            } else {
                              openFragmentDrawer(item.id);
                            }
                          }}
                          className="p-1 text-[#9C9388] hover:text-[#9A3412]"
                          title="Buka"
                        >
                          <ArrowUpRight size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => unlinkDiscoverConnection(activeFragment.id, item.id)}
                          className="p-1 text-[#9C9388] hover:text-red-600"
                          title="Lepas tautan"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {backlinkNotes.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                    Disebut di Catatan ({backlinkNotes.length})
                  </div>
                  {backlinkNotes.map((noteItem) => (
                    <button
                      key={`frag-backlink-${noteItem.id}`}
                      type="button"
                      onClick={() => openNoteFromFragment(noteItem.id)}
                      className="w-full p-2 sm:p-2.5 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 group text-left"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="font-serif text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] transition-colors">
                          {noteItem.title || 'Untitled Note'}
                        </div>
                        <span className="text-[10px] font-mono text-[#9C9388] uppercase">
                          Note · {noteItem.type} · Backlink
                        </span>
                      </div>
                      <ArrowUpRight size={13} className="text-[#9C9388] group-hover:text-[#9A3412] shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Optional Vector Embedding (bge-m3) */}
          {!isCreateMode && activeFragment && (
            <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#2F2B28] space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] flex items-center gap-1">
                  <Sparkles size={12} className="text-[#9A3412] dark:text-[#EA580C]" />
                  <span>AI Vector Embedding (bge-m3)</span>
                </label>
                <span className="text-[10px] font-mono text-[#9C9388]">Opsional</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTriggerFragmentEmbed}
                  disabled={isEmbeddingLoading}
                  className="flex-1 py-1.5 px-3 rounded-xl bg-white dark:bg-[#221F1E] border border-[#E8E2D8] dark:border-[#2F2B28] hover:border-[#9A3412] text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                >
                  <Sparkles size={13} className="text-[#9A3412] dark:text-[#EA580C]" />
                  <span>
                    {isEmbeddingLoading
                      ? 'Embedding...'
                      : activeFragment.embeddedAt
                      ? 'Re-sync Embedding'
                      : 'Embed Fragment (Opsional)'}
                  </span>
                </button>

                {activeFragment.embeddedAt && (
                  <button
                    type="button"
                    onClick={handleRemoveFragmentEmbed}
                    disabled={isEmbeddingLoading}
                    className="py-1.5 px-3 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-xs text-[#9C9388] hover:text-red-600 transition-colors"
                    title="Hapus vector embedding fragment ini"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* FOOTER: Distinguished only between Create Mode and View/Edit Mode         */}
        {/* ========================================================================= */}
        {isCreateMode ? (
          <div className="px-3.5 sm:px-5 py-2.5 sm:py-3.5 border-t border-[#E8E2D8] dark:border-[#2F2B28] bg-[#F5EFEB]/50 dark:bg-[#1E1C1A] flex items-center justify-between shrink-0">
            <button
              type="button"
              disabled={isCapturing}
              onClick={closeFragmentDrawer}
              className="px-3 py-2 text-xs text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] disabled:opacity-50 transition-colors"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={() => handleCreateSubmit()}
              disabled={isCapturing || isGeneratingTitle || isSavedNotice || (!title.trim() && !content.trim())}
              className="px-4 py-2 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] disabled:opacity-50 transition-colors shadow-xs flex items-center gap-1.5"
            >
              {isCapturing ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Menyusun judul...</span>
                </>
              ) : isSavedNotice ? (
                <>
                  <Check size={14} />
                  <span>Captured!</span>
                </>
              ) : (
                <>
                  <Feather size={14} />
                  <span>Capture</span>
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="border-t border-[#E8E2D8] dark:border-[#2F2B28] bg-[#F5EFEB]/50 dark:bg-[#1E1C1A] shrink-0">
            {promoteError && (
              <div className="mx-3.5 sm:mx-5 mt-2.5 p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle size={14} className="shrink-0 mt-0.5" />
                <span>{promoteError}</span>
              </div>
            )}

            {showPromoteConfirm ? (
              <div className="px-3.5 sm:px-5 py-3 space-y-2.5">
                <div className="text-xs leading-relaxed text-[#221F1D] dark:text-[#EDE8E1]">
                  <span className="font-semibold">Naikkan pangkat menjadi Note?</span>{' '}
                  <span className="text-[#6B635B] dark:text-[#A8A196]">
                    Judul, isi, tags, source, seluruh relasi
                    {activeFragment?.embeddedAt ? ', dan vector embedding' : ''} akan dipindahkan ke Library, lalu Fragment ini akan dihapus secara aman.
                  </span>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isPromoting}
                    onClick={() => {
                      setShowPromoteConfirm(false);
                      setPromoteError(null);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-xs text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] disabled:opacity-50 transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={isPromoting}
                    onClick={handleConfirmPromote}
                    className="px-3.5 py-1.5 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] disabled:opacity-70 transition-colors shadow-xs flex items-center gap-1.5"
                  >
                    {isPromoting ? (
                      <>
                        <Loader2 size={13} className="animate-spin" />
                        <span>Memindahkan...</span>
                      </>
                    ) : (
                      <>
                        <FileText size={13} />
                        <span>Ya, Pindahkan Jadi Note</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-3.5 sm:px-5 py-2.5 sm:py-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setPromoteError(null);
                    setShowPromoteConfirm(true);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#221F1E] text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] hover:border-[#9A3412] hover:text-[#9A3412] dark:hover:text-[#EA580C] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Pindahkan menjadi Note lengkap di Library (termasuk relasi & embedding) lalu hapus fragment lama"
                >
                  <FileText size={13} />
                  <span>Kembangkan jadi Note</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={() => {
          if (activeFragment) {
            const targetId = activeFragment.id;
            setShowDeleteConfirm(false);
            deleteFragment(targetId);
          }
        }}
        itemType="fragment"
      />
    </div>
  );
};
