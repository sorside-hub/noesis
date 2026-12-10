import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNoesis } from '../context/NoesisContext';
import { BookReadStatus, ManualNoteType, NoteType } from '../types';
import {
  BookOpen,
  Search,
  Plus,
  Feather,
  Star,
  Clock,
  Archive,
  LayoutGrid,
  List as ListIcon,
  X,
  Trash2,
  SlidersHorizontal,
  ArrowUpDown,
  MoreVertical,
  ExternalLink,
  Tag as TagIcon,
  Link2,
  ChevronDown,
  Check,
  Sparkles,
} from 'lucide-react';
import { DeleteConfirmModal } from '../components/DeleteConfirmModal';
import { BookCoverThumb } from '../components/BookCoverThumb';
import { useBackOverlay } from '../hooks/useBackOverlay';
import { useScrollRestoration } from '../hooks/useScrollRestoration';

export const LibraryPage: React.FC = () => {
  const scrollRef = useScrollRestoration<HTMLDivElement>('library');
  const {
    notes,
    setActiveNoteId,
    setActiveView,
    createNote,
    deleteNote,
    toggleFavoriteNote,
    toggleArchiveNote,
    isSemanticSearch,
    setIsSemanticSearch,
    semanticThreshold,
    performSemanticNoteSearch,
    libraryViewPrefs,
    setLibraryViewPrefs,
  } = useNoesis();

  const {
    search,
    selectedType,
    referenceScope = 'all',
    selectedTag,
    viewLayout,
    sortBy,
    showArchivedOnly,
    showFavoritesOnly,
  } = libraryViewPrefs;

  const setSearch = (val: string) =>
    setLibraryViewPrefs((prev) => ({ ...prev, search: val }));
  const setSelectedType = (val: string) =>
    setLibraryViewPrefs((prev) => ({ ...prev, selectedType: val }));
  const setReferenceScope = (val: 'all' | 'books') =>
    setLibraryViewPrefs((prev) => ({ ...prev, referenceScope: val }));
  const setSelectedTag = (val: string | null) =>
    setLibraryViewPrefs((prev) => ({ ...prev, selectedTag: val }));
  const setViewLayout = (val: 'grid' | 'list') =>
    setLibraryViewPrefs((prev) => ({ ...prev, viewLayout: val }));
  const setSortBy = (val: 'updated' | 'created' | 'alpha') =>
    setLibraryViewPrefs((prev) => ({ ...prev, sortBy: val }));
  const setShowArchivedOnly = (val: React.SetStateAction<boolean>) =>
    setLibraryViewPrefs((prev) => ({
      ...prev,
      showArchivedOnly: typeof val === 'function' ? val(prev.showArchivedOnly) : val,
    }));
  const setShowFavoritesOnly = (val: React.SetStateAction<boolean>) =>
    setLibraryViewPrefs((prev) => ({
      ...prev,
      showFavoritesOnly: typeof val === 'function' ? val(prev.showFavoritesOnly) : val,
    }));

  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [noteIdToDelete, setNoteIdToDelete] = useState<string | null>(null);
  const [actionNoteId, setActionNoteId] = useState<string | null>(null);
  const mobileSearchRef = useRef<HTMLDivElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickNoteIdRef = useRef<string | null>(null);

  useBackOverlay(Boolean(noteIdToDelete), () => setNoteIdToDelete(null), 'library-delete-modal');
  useBackOverlay(Boolean(actionNoteId), () => setActionNoteId(null), 'library-card-action-menu');
  useBackOverlay(isFilterDropdownOpen, () => setIsFilterDropdownOpen(false), 'library-filter-dropdown');
  useBackOverlay(
    isMobileSearchOpen,
    () => {
      setSearch('');
      setIsMobileSearchOpen(false);
    },
    'library-mobile-search'
  );

  useEffect(() => {
    if (isMobileSearchOpen) {
      mobileSearchInputRef.current?.focus();
    }
  }, [isMobileSearchOpen]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Close mobile search box when input is empty and user clicks outside
  useEffect(() => {
    if (!isMobileSearchOpen || search.length > 0) return;

    const handlePointerDownOutside = (e: PointerEvent) => {
      if (mobileSearchRef.current && !mobileSearchRef.current.contains(e.target as Node)) {
        setIsMobileSearchOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [isMobileSearchOpen, search]);

  // Semantic search matches: map of note id -> similarity score
  const [semanticMatches, setSemanticMatches] = useState<Map<string, number>>(new Map());
  const [isSearchingSemantic, setIsSearchingSemantic] = useState(false);

  // Debounced semantic search
  useEffect(() => {
    if (!isSemanticSearch || !search.trim()) {
      setSemanticMatches(new Map());
      setIsSearchingSemantic(false);
      return;
    }

    let isMounted = true;
    setIsSearchingSemantic(true);
    const timer = setTimeout(async () => {
      try {
        const results = await performSemanticNoteSearch(search);
        if (isMounted) {
          if (results && results.length > 0) {
            const map = new Map<string, number>();
            results.forEach((r) => map.set(r.id, r.similarity));
            setSemanticMatches(map);
          } else {
            setSemanticMatches(new Map());
          }
        }
      } catch (err) {
        console.warn('Semantic search error in LibraryPage:', err);
      } finally {
        if (isMounted) setIsSearchingSemantic(false);
      }
    }, 350);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [search, isSemanticSearch, semanticThreshold]);

  // Extract all unique tags
  const allTags = useMemo(() => {
    return Array.from(new Set(notes.flatMap((n) => n.tags || [])));
  }, [notes]);

  // Filter & Sort notes
  const filteredNotes = useMemo(() => {
    const isSemanticActive = isSemanticSearch && search.trim().length > 0;

    let result = notes.filter((n) => {
      // Archive filter
      if (showArchivedOnly) {
        if (!n.archived) return false;
      } else {
        if (n.archived) return false;
      }

      // Favorites filter
      if (showFavoritesOnly && !n.favorite) {
        return false;
      }

      // Note Type filter
      if (selectedType !== 'all' && n.type !== selectedType) {
        return false;
      }

      // Reference sub-scope filter (Bookshelf mode)
      if (selectedType === 'reference' && referenceScope === 'books' && !n.bookMeta) {
        return false;
      }

      // Tag filter
      if (selectedTag && !n.tags?.includes(selectedTag)) {
        return false;
      }

      // Semantic Search Match
      if (isSemanticActive) {
        return semanticMatches.has(n.id);
      }

      // Standard search query (title, content, tags, source, book metadata)
      if (search.trim()) {
        const q = search.toLowerCase();
        const tagQ = q.replace(/^#+/, '').trim();
        const matchTitle = n.title?.toLowerCase().includes(q);
        const matchContent = n.content?.toLowerCase().includes(q);
        const matchExcerpt = n.excerpt?.toLowerCase().includes(q);
        const matchSource = n.source?.toLowerCase().includes(q);
        const matchBookTitle = n.bookMeta?.bookTitle?.toLowerCase().includes(q);
        const matchBookAuthor = n.bookMeta?.author?.toLowerCase().includes(q);
        const matchTags = n.tags?.some((t) => {
          const lt = t.toLowerCase();
          return lt.includes(q) || (tagQ.length > 0 && lt.includes(tagQ));
        });
        if (
          !matchTitle &&
          !matchContent &&
          !matchExcerpt &&
          !matchSource &&
          !matchBookTitle &&
          !matchBookAuthor &&
          !matchTags
        ) {
          return false;
        }
      }

      return true;
    });

    // Sorting
    if (isSemanticActive) {
      // Rank by highest semantic similarity
      result.sort((a, b) => {
        const simA = semanticMatches.get(a.id) || 0;
        const simB = semanticMatches.get(b.id) || 0;
        return simB - simA;
      });
    } else {
      result.sort((a, b) => {
        if (sortBy === 'alpha') {
          return a.title.localeCompare(b.title);
        }
        if (sortBy === 'created') {
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        // default: updated
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
    }

    return result;
  }, [notes, showArchivedOnly, showFavoritesOnly, selectedType, referenceScope, selectedTag, search, sortBy, isSemanticSearch, semanticMatches]);

  const bookNotesCount = useMemo(() => {
    return notes.filter((n) => {
      if (showArchivedOnly ? !n.archived : n.archived) return false;
      if (showFavoritesOnly && !n.favorite) return false;
      return n.type === 'reference' && Boolean(n.bookMeta);
    }).length;
  }, [notes, showArchivedOnly, showFavoritesOnly]);

  const isBookshelfView = selectedType === 'reference' && referenceScope === 'books';

  const handleOpenNote = (id: string) => {
    setActiveNoteId(id);
    setActiveView('editor');
  };

  const cancelCardLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartPosRef.current = null;
  };

  const startCardLongPress = (noteId: string, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelCardLongPress();
    pressStartPosRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      pressStartPosRef.current = null;
      suppressClickNoteIdRef.current = noteId;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(18);
        } catch {
          // ignore vibrate restrictions
        }
      }
      setActionNoteId(noteId);
    }, 420);
  };

  const handleCardPointerMove = (e: React.PointerEvent) => {
    if (!pressStartPosRef.current || !longPressTimerRef.current) return;
    const dx = Math.abs(e.clientX - pressStartPosRef.current.x);
    const dy = Math.abs(e.clientY - pressStartPosRef.current.y);
    if (dx > 8 || dy > 8) {
      cancelCardLongPress();
    }
  };

  const handleCardClick = (noteId: string) => {
    if (suppressClickNoteIdRef.current === noteId) {
      suppressClickNoteIdRef.current = null;
      return;
    }
    handleOpenNote(noteId);
  };

  const extractCardPreviewText = (content?: string, fallbackExcerpt?: string): string => {
    if (content) {
      const text = content
        .replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/[ \t]+/g, ' ')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join('\n');
      if (text.length > 0) return text;
    }
    return fallbackExcerpt?.trim() || 'No additional content';
  };

  const actionNote = useMemo(
    () => notes.find((n) => n.id === actionNoteId) || null,
    [notes, actionNoteId]
  );

  const handleCreateNew = () => {
    if (isBookshelfView) {
      const newId = createNote('reference', { bookMeta: { readStatus: 'reading' } });
      setActiveNoteId(newId);
      setActiveView('editor');
      return;
    }
    const manualType: ManualNoteType =
      selectedType === 'thought' || selectedType === 'reference' || selectedType === 'idea'
        ? selectedType
        : 'thought';
    const newId = createNote(manualType);
    setActiveNoteId(newId);
    setActiveView('editor');
  };

  const getReadStatusInfo = (status?: BookReadStatus) => {
    switch (status) {
      case 'want':
        return { label: 'Ingin Baca', className: 'text-[#6B635B] dark:text-[#A8A196]' };
      case 'finished':
        return { label: 'Selesai', className: 'text-emerald-700 dark:text-emerald-400' };
      case 'reading':
      default:
        return { label: 'Dibaca', className: 'text-[#9A3412] dark:text-[#EA580C]' };
    }
  };

  const getTypeStyle = (type: NoteType) => {
    switch (type) {
      case 'reference':
        return 'text-[#1E3A8A] dark:text-[#60A5FA] bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/50';
      case 'thought':
        return 'text-[#9A3412] dark:text-[#EA580C] bg-[#FED7AA]/30 dark:bg-[#431407]/40 border-[#FED7AA] dark:border-[#431407]';
      case 'idea':
        return 'text-[#B45309] dark:text-[#F59E0B] bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/50';
      case 'synthesis':
        return 'text-[#6D28D9] dark:text-[#A78BFA] bg-violet-50 dark:bg-violet-950/40 border-violet-200 dark:border-violet-900/50';
      default:
        return 'text-[#6B635B] dark:text-[#A8A196] bg-stone-100 dark:bg-stone-800 border-stone-200';
    }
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

  const getFilterSortLabel = () => {
    const sortLabels: Record<string, string> = {
      updated: 'Updated',
      created: 'Created',
      alpha: 'Alphabetical (A–Z)',
    };
    if (showFavoritesOnly) return `Favorites · ${sortLabels[sortBy]}`;
    if (showArchivedOnly) return `Archive · ${sortLabels[sortBy]}`;
    return sortLabels[sortBy];
  };

  const getMobileSortLabel = () => {
    const sortLabels: Record<string, string> = {
      updated: 'Updated',
      created: 'Created',
      alpha: 'A–Z',
    };
    return sortLabels[sortBy];
  };

  return (
    <div
      ref={scrollRef}
      className="flex-1 overflow-y-auto bg-[#FAF7F2] dark:bg-[#151413] px-3 sm:px-8 lg:px-14 py-3 sm:py-8"
      onClick={() => {
        setIsFilterDropdownOpen(false);
      }}
    >
      <div className="max-w-5xl mx-auto space-y-3 sm:space-y-8">
        {/* Header Row */}
        <div className="border-b border-[#E8E2D8] dark:border-[#2F2B28] pb-3 sm:pb-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <h1 className="font-serif text-2xl sm:text-4xl font-medium tracking-tight text-[#221F1D] dark:text-[#EDE8E1]">
              Library
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-[#F5EFEB] dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] text-[#9C9388] dark:text-[#736C62]">
              {filteredNotes.length}
            </span>
          </div>

          <button
            onClick={handleCreateNew}
            className="hidden md:flex px-4 py-2.5 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors shadow-xs items-center gap-2 shrink-0"
          >
            {isBookshelfView ? <BookOpen size={15} /> : <Feather size={15} />}
            <span>{isBookshelfView ? 'Tambah Buku' : 'New Note'}</span>
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="space-y-2 sm:space-y-4">
          {/* Desktop Search & Filter Bar (md and up) */}
          <div className="hidden md:block space-y-4">
            {/* Desktop Search Box */}
            <div className="relative flex items-center">
              <Search size={16} className="absolute left-4 text-[#9C9388] pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isSemanticSearch
                    ? "Cari makna pemikiran dengan AI Semantic..."
                    : "Search across titles, bodies, tags, or citations..."
                }
                className="w-full text-sm pl-11 pr-36 py-3 rounded-2xl bg-[#F5EFEB] dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] focus:outline-none focus:border-[#9A3412] dark:focus:border-[#EA580C] transition-colors"
              />
              <div className="absolute right-3 flex items-center gap-1.5">
                {search && (
                  <button
                    onClick={() => setSearch('')}
                    className="p-1 text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] transition-colors"
                    title="Clear search"
                  >
                    <X size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsSemanticSearch(!isSemanticSearch)}
                  title={
                    isSemanticSearch
                      ? "AI Semantic Search Aktif (Pencarian berbasis makna/vektor)"
                      : "Aktifkan AI Semantic Search"
                  }
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-mono flex items-center gap-1.5 transition-all select-none ${
                    isSemanticSearch
                      ? 'bg-[#9A3412] dark:bg-[#EA580C] text-white shadow-xs font-medium'
                      : 'bg-[#E8E2D8]/70 dark:bg-[#2A2624] text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                  }`}
                >
                  <Sparkles size={13} className={isSearchingSemantic ? 'animate-spin' : ''} />
                  <span>AI Semantic</span>
                </button>
              </div>
            </div>

            {/* Desktop Ribbon */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F5EFEB] dark:bg-[#1E1C1A] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28]">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'thought', label: 'Thoughts' },
                  { id: 'reference', label: 'References' },
                  { id: 'idea', label: 'Ideas' },
                  { id: 'synthesis', label: 'Synthesis' },
                ].map((tab) => {
                  const isSelected = selectedType === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setSelectedType(tab.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 ${
                        isSelected
                          ? tab.id === 'synthesis'
                            ? 'bg-white dark:bg-[#272422] text-[#6D28D9] dark:text-[#A78BFA] shadow-xs'
                            : 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                          : 'text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                      }`}
                    >
                      {tab.id === 'synthesis' && <Sparkles size={12} />}
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center h-[36px] p-1 bg-white dark:bg-[#1E1C1A] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] shadow-2xs">
                  <button
                    onClick={() => setViewLayout('grid')}
                    title="Grid View"
                    className={`px-2.5 h-full rounded-lg transition-colors flex items-center justify-center ${
                      viewLayout === 'grid'
                        ? 'bg-[#F5EFEB] dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C]'
                        : 'text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                    }`}
                  >
                    <LayoutGrid size={15} />
                  </button>
                  <button
                    onClick={() => setViewLayout('list')}
                    title="List View"
                    className={`px-2.5 h-full rounded-lg transition-colors flex items-center justify-center ${
                      viewLayout === 'list'
                        ? 'bg-[#F5EFEB] dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C]'
                        : 'text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                    }`}
                  >
                    <ListIcon size={15} />
                  </button>
                </div>

                <div className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsFilterDropdownOpen((prev) => !prev);
                    }}
                    className={`flex items-center gap-2 px-3 h-[36px] rounded-xl border text-xs font-medium transition-colors shadow-2xs select-none ${
                      showFavoritesOnly || showArchivedOnly || isFilterDropdownOpen
                        ? 'border-[#9A3412] dark:border-[#EA580C] bg-white dark:bg-[#1E1C1A] text-[#9A3412] dark:text-[#EA580C]'
                        : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#1E1C1A] text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2] dark:hover:bg-[#272422]'
                    }`}
                  >
                    <ArrowUpDown size={13} className="shrink-0 text-[#9C9388]" />
                    <span className="flex items-center gap-1.5">
                      {showFavoritesOnly && <Star size={12} fill="currentColor" className="text-[#B45309] dark:text-[#F59E0B]" />}
                      {showArchivedOnly && <Archive size={12} />}
                      <span>{getFilterSortLabel()}</span>
                    </span>
                    <ChevronDown
                      size={13}
                      className={`text-[#9C9388] transition-transform duration-200 ${
                        isFilterDropdownOpen ? 'rotate-180 text-[#9A3412] dark:text-[#EA580C]' : ''
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            {/* Reference Sub-Scope (All References vs Bookshelf) */}
            {selectedType === 'reference' && (
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F5EFEB] dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28]">
                  <button
                    type="button"
                    onClick={() => setReferenceScope('all')}
                    className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      referenceScope === 'all'
                        ? 'bg-white dark:bg-[#272422] text-[#221F1D] dark:text-[#EDE8E1] shadow-xs'
                        : 'text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                    }`}
                  >
                    Semua Referensi
                  </button>
                  <button
                    type="button"
                    onClick={() => setReferenceScope('books')}
                    className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                      referenceScope === 'books'
                        ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                        : 'text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                    }`}
                  >
                    <BookOpen size={12} />
                    <span>Rak Buku</span>
                    <span className="font-mono tabular-nums text-[11px] opacity-75">{bookNotesCount}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Search & Controls Layout (md:hidden) */}
          <div className="md:hidden space-y-2">
            {/* Row 1: Centered Category Tabs Full-Width */}
            <div className="overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <div className="w-max min-w-full flex items-center justify-center">
                <div className="inline-flex items-center gap-0.5 p-1 bg-[#F5EFEB] dark:bg-[#1E1C1A] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28]">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'thought', label: 'Thoughts' },
                    { id: 'reference', label: 'References' },
                    { id: 'idea', label: 'Ideas' },
                    { id: 'synthesis', label: 'Synthesis' },
                  ].map((tab) => {
                    const isSelected = selectedType === tab.id;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setSelectedType(tab.id)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
                          isSelected
                            ? tab.id === 'synthesis'
                              ? 'bg-white dark:bg-[#272422] text-[#6D28D9] dark:text-[#A78BFA] shadow-xs'
                              : 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                            : 'text-[#6B635B] dark:text-[#A8A196]'
                        }`}
                      >
                        {tab.id === 'synthesis' && <Sparkles size={10} />}
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Row 1.5: Mobile Reference Sub-Scope (All vs Rak Buku) */}
            {selectedType === 'reference' && (
              <div className="flex items-center justify-center gap-2">
                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-[#F5EFEB] dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28]">
                  <button
                    type="button"
                    onClick={() => setReferenceScope('all')}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                      referenceScope === 'all'
                        ? 'bg-white dark:bg-[#272422] text-[#221F1D] dark:text-[#EDE8E1] shadow-xs'
                        : 'text-[#6B635B] dark:text-[#A8A196]'
                    }`}
                  >
                    Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setReferenceScope('books')}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-lg transition-colors flex items-center gap-1 whitespace-nowrap ${
                      referenceScope === 'books'
                        ? 'bg-white dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C] shadow-xs'
                        : 'text-[#6B635B] dark:text-[#A8A196]'
                    }`}
                  >
                    <BookOpen size={11} />
                    <span>Rak Buku ({bookNotesCount})</span>
                  </button>
                </div>
                {isBookshelfView && (
                  <button
                    type="button"
                    onClick={handleCreateNew}
                    className="px-2.5 py-1 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-[11px] font-medium flex items-center gap-1 whitespace-nowrap shadow-xs active:scale-95 transition-transform"
                  >
                    <Plus size={12} />
                    <span>Buku</span>
                  </button>
                )}
              </div>
            )}

            {/* Row 2: Full-Width Search Input (when open) OR [Search Trigger] + [Grid|List] + [Fixed Filter/Sort] */}
            {isMobileSearchOpen || search ? (
              <div ref={mobileSearchRef} className="relative flex items-center">
                <Search size={15} className="absolute left-3 text-[#9C9388] pointer-events-none" />
                <input
                  ref={mobileSearchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={isSemanticSearch ? "Cari makna..." : "Search notes..."}
                  className="w-full h-[36px] text-xs pl-8 pr-20 rounded-xl bg-[#F5EFEB] dark:bg-[#1E1C1A] border border-[#9A3412] dark:border-[#EA580C] text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] focus:outline-none"
                />
                <div className="absolute right-2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setIsSemanticSearch(!isSemanticSearch)}
                    title={isSemanticSearch ? "AI Semantic Search Aktif" : "Aktifkan AI Semantic Search"}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono flex items-center gap-1 transition-all ${
                      isSemanticSearch
                        ? 'bg-[#9A3412] dark:bg-[#EA580C] text-white font-medium'
                        : 'bg-[#E8E2D8]/70 dark:bg-[#2A2624] text-[#6B635B] dark:text-[#A8A196]'
                    }`}
                  >
                    <Sparkles size={10} className={isSearchingSemantic ? 'animate-spin' : ''} />
                    <span>AI</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setIsMobileSearchOpen(false);
                    }}
                    title="Close search"
                    className="p-1 text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] transition-colors"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                {/* Search Trigger Button */}
                <button
                  type="button"
                  onClick={() => setIsMobileSearchOpen(true)}
                  className="flex-1 min-w-0 h-[36px] px-3 rounded-xl bg-[#F5EFEB] dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] text-[#6B635B] dark:text-[#A8A196] hover:text-[#9A3412] dark:hover:text-[#EA580C] text-xs font-medium flex items-center justify-start gap-2 transition-colors"
                  title="Search notes"
                >
                  <Search size={13} className="shrink-0 text-[#9C9388]" />
                  <span className="truncate">Search</span>
                </button>

                {/* Grid/List Switcher + Fixed-Width Filter/Sort Dropdown */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="flex items-center h-[36px] p-1 bg-white dark:bg-[#1E1C1A] rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] shadow-2xs">
                    <button
                      onClick={() => setViewLayout('grid')}
                      title="Grid View"
                      className={`px-2.5 h-full rounded-lg transition-colors flex items-center justify-center ${
                        viewLayout === 'grid'
                          ? 'bg-[#F5EFEB] dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C]'
                          : 'text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                      }`}
                    >
                      <LayoutGrid size={15} />
                    </button>
                    <button
                      onClick={() => setViewLayout('list')}
                      title="List View"
                      className={`px-2.5 h-full rounded-lg transition-colors flex items-center justify-center ${
                        viewLayout === 'list'
                          ? 'bg-[#F5EFEB] dark:bg-[#272422] text-[#9A3412] dark:text-[#EA580C]'
                          : 'text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                      }`}
                    >
                      <ListIcon size={15} />
                    </button>
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsFilterDropdownOpen((prev) => !prev);
                      }}
                      className={`w-[126px] h-[36px] px-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-1.5 transition-colors shadow-2xs select-none ${
                        showFavoritesOnly || showArchivedOnly || isFilterDropdownOpen
                          ? 'border-[#9A3412] dark:border-[#EA580C] bg-white dark:bg-[#1E1C1A] text-[#9A3412] dark:text-[#EA580C]'
                          : 'border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#1E1C1A] text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2] dark:hover:bg-[#272422]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {showFavoritesOnly ? (
                          <Star size={12} fill="currentColor" className="shrink-0 text-[#B45309] dark:text-[#F59E0B]" />
                        ) : showArchivedOnly ? (
                          <Archive size={12} className="shrink-0" />
                        ) : (
                          <ArrowUpDown size={13} className="shrink-0 text-[#9C9388]" />
                        )}
                        <span className="truncate">{getMobileSortLabel()}</span>
                      </span>
                      <ChevronDown
                        size={13}
                        className={`shrink-0 text-[#9C9388] transition-transform duration-200 ${
                          isFilterDropdownOpen ? 'rotate-180 text-[#9A3412] dark:text-[#EA580C]' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Shared Custom Filter/Sort Popover Content */}
          {isFilterDropdownOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-3 sm:right-8 lg:right-14 mt-1 w-56 rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-xl py-2 z-40 animate-in fade-in zoom-in-95 duration-150"
            >
                    {/* Filter Status Group */}
                    <div className="px-3.5 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                      Filter Notes
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setShowFavoritesOnly(false);
                        setShowArchivedOnly(false);
                        setIsFilterDropdownOpen(false);
                      }}
                      className="w-full px-3.5 py-1.5 text-xs flex items-center justify-between hover:bg-[#FAF7F2] dark:hover:bg-[#272422] text-left transition-colors"
                    >
                      <span className={!showFavoritesOnly && !showArchivedOnly ? 'font-medium text-[#9A3412] dark:text-[#EA580C]' : 'text-[#6B635B] dark:text-[#A8A196]'}>
                        All
                      </span>
                      {!showFavoritesOnly && !showArchivedOnly && (
                        <Check size={13} className="text-[#9A3412] dark:text-[#EA580C]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowFavoritesOnly(true);
                        setShowArchivedOnly(false);
                        setIsFilterDropdownOpen(false);
                      }}
                      className="w-full px-3.5 py-1.5 text-xs flex items-center justify-between hover:bg-[#FAF7F2] dark:hover:bg-[#272422] text-left transition-colors"
                    >
                      <span className={showFavoritesOnly ? 'font-medium text-[#B45309] dark:text-[#F59E0B]' : 'text-[#6B635B] dark:text-[#A8A196]'}>
                        Favorites
                      </span>
                      {showFavoritesOnly && (
                        <Check size={13} className="text-[#B45309] dark:text-[#F59E0B]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowArchivedOnly(true);
                        setShowFavoritesOnly(false);
                        setIsFilterDropdownOpen(false);
                      }}
                      className="w-full px-3.5 py-1.5 text-xs flex items-center justify-between hover:bg-[#FAF7F2] dark:hover:bg-[#272422] text-left transition-colors"
                    >
                      <span className={showArchivedOnly ? 'font-medium text-[#221F1D] dark:text-[#EDE8E1]' : 'text-[#6B635B] dark:text-[#A8A196]'}>
                        Archived
                      </span>
                      {showArchivedOnly && (
                        <Check size={13} className="text-[#221F1D] dark:text-[#EDE8E1]" />
                      )}
                    </button>

                    <div className="h-px bg-[#E8E2D8]/70 dark:bg-[#2F2B28]/70 my-1.5" />

                    {/* Sort Order Group */}
                    <div className="px-3.5 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                      Sort Order
                    </div>

                    {[
                      { id: 'updated', label: 'Updated' },
                      { id: 'created', label: 'Created' },
                      { id: 'alpha', label: 'Alphabetical (A–Z)' },
                    ].map((item) => {
                      const isCurrentSort = sortBy === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setSortBy(item.id as any);
                            setIsFilterDropdownOpen(false);
                          }}
                          className="w-full px-3.5 py-1.5 text-xs flex items-center justify-between hover:bg-[#FAF7F2] dark:hover:bg-[#272422] text-left transition-colors"
                        >
                          <span className={isCurrentSort ? 'font-medium text-[#9A3412] dark:text-[#EA580C]' : 'text-[#6B635B] dark:text-[#A8A196]'}>
                            {item.label}
                          </span>
                          {isCurrentSort && (
                            <Check size={13} className="text-[#9A3412] dark:text-[#EA580C]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
        </div>

        {/* Notes Grid or List Layout */}
        {filteredNotes.length === 0 ? (
          <div className="py-12 sm:py-20 px-4 sm:px-6 text-center border border-dashed border-[#E8E2D8] dark:border-[#2F2B28] rounded-3xl p-6 sm:p-8 bg-white/40 dark:bg-[#1E1C1A]/40 flex flex-col items-center justify-center">
            <div className="w-14 h-14 rounded-2xl bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] flex items-center justify-center mb-3.5">
              <BookOpen size={24} />
            </div>

            {notes.length === 0 ? (
              <>
                <h3 className="font-serif text-xl sm:text-2xl font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                  Perpustakaan Masih Kosong
                </h3>
                <p className="text-xs sm:text-sm text-[#6B635B] dark:text-[#A8A196] mt-1.5 max-w-md leading-relaxed font-normal">
                  Mulai tuangkan pemikiran, kutipan buku, atau rancangan ide barumu ke dalam perpustakaan pribadi.
                </p>
                <button
                  onClick={handleCreateNew}
                  className="mt-5 px-5 py-2.5 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors shadow-xs flex items-center gap-2"
                >
                  <Feather size={14} />
                  <span>Tulis Catatan Pertama</span>
                </button>
              </>
            ) : isBookshelfView && !search.trim() && !showFavoritesOnly && !showArchivedOnly ? (
              <>
                <h3 className="font-serif text-xl font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                  Rak Buku Masih Kosong
                </h3>
                <p className="text-xs text-[#6B635B] dark:text-[#A8A196] mt-1 max-w-sm leading-relaxed">
                  Catat ringkasan, poin penting, dan pendapatmu tentang buku yang kamu baca di sini.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                  <button
                    onClick={() => setReferenceScope('all')}
                    className="px-3.5 py-1.5 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] text-xs font-medium text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2] dark:hover:bg-[#272422] transition-colors"
                  >
                    Semua Referensi
                  </button>
                  <button
                    onClick={handleCreateNew}
                    className="px-4 py-1.5 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] dark:hover:bg-[#C2410C] transition-colors flex items-center gap-1.5"
                  >
                    <BookOpen size={13} />
                    <span>Tambah Catatan Buku</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="font-serif text-xl font-medium text-[#221F1D] dark:text-[#EDE8E1]">
                  Tidak Ada Catatan yang Cocok
                </h3>
                <p className="text-xs text-[#6B635B] dark:text-[#A8A196] mt-1 max-w-sm">
                  Tidak ditemukan catatan dengan filter atau pencarian saat ini.
                </p>
                <div className="flex items-center gap-2 mt-4">
                  <button
                    onClick={() => {
                      setSearch('');
                      setSelectedType('all');
                      setReferenceScope('all');
                      setShowFavoritesOnly(false);
                      setShowArchivedOnly(false);
                    }}
                    className="px-3.5 py-1.5 rounded-xl border border-[#E8E2D8] dark:border-[#2F2B28] text-xs font-medium text-[#6B635B] dark:text-[#A8A196] hover:bg-[#FAF7F2] dark:hover:bg-[#272422] transition-colors"
                  >
                    Reset Filter
                  </button>
                  <button
                    onClick={handleCreateNew}
                    className="px-4 py-1.5 rounded-xl bg-[#9A3412] dark:bg-[#EA580C] text-white text-xs font-medium hover:bg-[#78280E] transition-colors flex items-center gap-1.5"
                  >
                    <Feather size={13} />
                    <span>Tulis Baru</span>
                  </button>
                </div>
              </>
            )}
          </div>
        ) : viewLayout === 'grid' ? (
          /* Unified Portrait Grid Mode (2 cols mobile, 3 cols tablet, 4 cols desktop — uniform 3:4 cards) */
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4 lg:gap-5">
            {filteredNotes.map((note) => {
              const isBookNote = note.type === 'reference' && Boolean(note.bookMeta);
              if (isBookNote) {
                const displayTitle =
                  note.title && note.title !== 'Untitled Note'
                    ? note.title
                    : note.bookMeta?.bookTitle || 'Buku Tanpa Judul';
                return (
                  <div
                    key={note.id}
                    onPointerDown={(e) => startCardLongPress(note.id, e)}
                    onPointerMove={handleCardPointerMove}
                    onPointerUp={cancelCardLongPress}
                    onPointerCancel={cancelCardLongPress}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      cancelCardLongPress();
                      setActionNoteId(note.id);
                    }}
                    onClick={() => handleCardClick(note.id)}
                    className="p-2 sm:p-2.5 rounded-xl sm:rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] hover:border-[#D6CEBE] dark:hover:border-[#443E3A] cursor-pointer flex flex-col aspect-[3/4] overflow-hidden transition-all shadow-xs group select-none [-webkit-touch-callout:none]"
                  >
                    <div className="relative flex-1 min-h-0">
                      <BookCoverThumb
                        coverUrl={note.bookMeta?.coverUrl}
                        title={displayTitle}
                        author={note.bookMeta?.author}
                        size="fill"
                        className="group-hover:shadow-sm transition-shadow"
                      />

                      {isSemanticSearch && search.trim() && semanticMatches.has(note.id) && (
                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] sm:text-[10px] font-mono font-medium bg-[#FAF7F2]/90 dark:bg-[#1E1C1A]/90 backdrop-blur-xs text-[#9A3412] dark:text-[#EA580C] border border-[#9A3412]/30 shadow-xs">
                          <Sparkles size={9} />
                          {Math.round((semanticMatches.get(note.id) || 0) * 100)}%
                        </span>
                      )}
                    </div>

                    <div className="pt-2 sm:pt-2.5 px-0.5 shrink-0 flex items-start justify-between gap-1">
                      <h3 className="font-serif text-xs sm:text-sm font-medium text-[#221F1D] dark:text-[#EDE8E1] tracking-tight group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] transition-colors line-clamp-2 leading-snug flex-1 min-w-0">
                        {displayTitle}
                      </h3>
                      <div className="flex items-center gap-0.5 shrink-0 mt-0.5">
                        {note.favorite && (
                          <Star
                            size={12}
                            fill="currentColor"
                            className="text-[#B45309] dark:text-[#F59E0B] shrink-0"
                          />
                        )}
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActionNoteId(note.id);
                          }}
                          aria-label="Opsi buku"
                          title="Opsi buku"
                          className="hidden sm:inline-flex p-0.5 rounded-md text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#FAF7F2] dark:hover:bg-[#272422] opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <MoreVertical size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }

              const fullPreviewText = extractCardPreviewText(note.content, note.excerpt);

              return (
                <div
                  key={note.id}
                  onPointerDown={(e) => startCardLongPress(note.id, e)}
                  onPointerMove={handleCardPointerMove}
                  onPointerUp={cancelCardLongPress}
                  onPointerCancel={cancelCardLongPress}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    cancelCardLongPress();
                    setActionNoteId(note.id);
                  }}
                  onClick={() => handleCardClick(note.id)}
                  className="p-2.5 sm:p-4 rounded-xl sm:rounded-2xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] hover:border-[#D6CEBE] dark:hover:border-[#443E3A] cursor-pointer flex flex-col aspect-[3/4] overflow-hidden transition-all shadow-xs group select-none [-webkit-touch-callout:none]"
                >
                  {/* Card Header: Type badge left, Favorite Star + Date (+ Desktop hover menu) right */}
                  <div className="flex items-center justify-between text-[10px] sm:text-xs font-mono text-[#9C9388] dark:text-[#736C62] mb-1.5 sm:mb-2 gap-1 shrink-0">
                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                      <span
                        className={`inline-flex items-center gap-1 uppercase tracking-wider font-semibold text-[10px] sm:text-[11px] shrink-0 ${
                          note.type === 'reference'
                            ? 'text-[#1E3A8A] dark:text-[#60A5FA]'
                            : note.type === 'idea'
                            ? 'text-[#B45309] dark:text-[#F59E0B]'
                            : note.type === 'synthesis'
                            ? 'text-[#6D28D9] dark:text-[#A78BFA]'
                            : 'text-[#9A3412] dark:text-[#EA580C]'
                        }`}
                      >
                        {note.type === 'synthesis' && <Sparkles size={10} />}
                        <span>{note.type || 'thought'}</span>
                      </span>
                      {isSemanticSearch && search.trim() && semanticMatches.has(note.id) && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] sm:text-[10px] font-mono font-medium bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] border border-[#9A3412]/20 shrink-0">
                          <Sparkles size={9} />
                          {Math.round((semanticMatches.get(note.id) || 0) * 100)}%
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {note.favorite && (
                        <Star
                          size={11}
                          fill="currentColor"
                          className="text-[#B45309] dark:text-[#F59E0B] shrink-0"
                        />
                      )}
                      <span className="truncate">{formatDate(note.updatedAt)}</span>
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActionNoteId(note.id);
                        }}
                        aria-label="Opsi catatan"
                        title="Opsi catatan"
                        className="hidden sm:inline-flex p-0.5 rounded-md text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#FAF7F2] dark:hover:bg-[#272422] opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <MoreVertical size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Title */}
                  <h3 className="font-serif text-sm sm:text-base font-medium text-[#221F1D] dark:text-[#EDE8E1] tracking-tight group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] transition-colors line-clamp-2 leading-snug shrink-0">
                    {note.title || 'Untitled Note'}
                  </h3>

                  {/* Full-Height Content Preview with soft bottom fade */}
                  <div className="relative flex-1 min-h-0 mt-1.5 sm:mt-2 overflow-hidden">
                    <p className="text-[11px] sm:text-xs text-[#6B635B] dark:text-[#A8A196] leading-relaxed whitespace-pre-line break-words">
                      {fullPreviewText}
                    </p>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-white dark:from-[#1E1C1A] to-transparent"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : isBookshelfView ? (
          /* Bookshelf List Mode */
          <div className="space-y-2.5 sm:space-y-3">
            {filteredNotes.map((note) => {
              const statusInfo = getReadStatusInfo(note.bookMeta?.readStatus);
              const displayTitle = note.bookMeta?.bookTitle || note.title || 'Buku Tanpa Judul';
              return (
                <div
                  key={note.id}
                  onClick={() => handleOpenNote(note.id)}
                  className="p-3 sm:p-4 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] hover:border-[#D6CEBE] dark:hover:border-[#443E3A] cursor-pointer group transition-all shadow-xs flex items-start gap-3 sm:gap-4"
                >
                  <BookCoverThumb
                    coverUrl={note.bookMeta?.coverUrl}
                    title={displayTitle}
                    author={note.bookMeta?.author}
                    size="sm"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-serif text-sm sm:text-base font-medium text-[#221F1D] dark:text-[#EDE8E1] tracking-tight group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] transition-colors truncate">
                          {displayTitle}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#6B635B] dark:text-[#A8A196] mt-0.5">
                          {note.bookMeta?.author && <span className="truncate">{note.bookMeta.author}</span>}
                          {note.bookMeta?.author && <span aria-hidden="true">·</span>}
                          <span className={`font-mono font-medium ${statusInfo.className}`}>
                            {statusInfo.label}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[#9C9388] dark:text-[#736C62]">
                            {formatDate(note.updatedAt)}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          onClick={() => toggleFavoriteNote(note.id)}
                          className={`p-1 rounded-lg transition-colors ${
                            note.favorite
                              ? 'text-[#B45309] dark:text-[#F59E0B]'
                              : 'text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                          }`}
                          title={note.favorite ? 'Favorited' : 'Add to Favorites'}
                        >
                          <Star size={14} fill={note.favorite ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          onClick={() => setNoteIdToDelete(note.id)}
                          className="p-1 rounded-lg text-[#9C9388] hover:text-red-600 transition-colors opacity-100 sm:opacity-0 group-hover:opacity-100"
                          title="Delete Note"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-[#6B635B] dark:text-[#A8A196] mt-1.5 leading-relaxed line-clamp-2">
                      {note.excerpt || 'Belum ada ringkasan'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* List Mode */
          <div className="space-y-2 sm:space-y-3">
            {filteredNotes.map((note) => {
              const isBookNote = note.type === 'reference' && Boolean(note.bookMeta);
              return (
                <div
                  key={note.id}
                  onClick={() => handleOpenNote(note.id)}
                  className="p-3 sm:p-4 rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] hover:border-[#D6CEBE] dark:hover:border-[#443E3A] cursor-pointer group transition-all shadow-xs"
                >
                  {/* Top Row: Category Type & Semantic Match on left, Date + Actions on top-right */}
                  <div className="flex items-center justify-between gap-3 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 uppercase tracking-wider font-semibold text-[10px] sm:text-[11px] font-mono shrink-0 ${
                          note.type === 'reference'
                            ? 'text-[#1E3A8A] dark:text-[#60A5FA]'
                            : note.type === 'idea'
                            ? 'text-[#B45309] dark:text-[#F59E0B]'
                            : note.type === 'synthesis'
                            ? 'text-[#6D28D9] dark:text-[#A78BFA]'
                            : 'text-[#9A3412] dark:text-[#EA580C]'
                        }`}
                      >
                        {note.type === 'synthesis' && <Sparkles size={10} />}
                        {isBookNote && <BookOpen size={10} />}
                        <span>{isBookNote ? 'reference · buku' : note.type || 'thought'}</span>
                      </span>
                      {isSemanticSearch && search.trim() && semanticMatches.has(note.id) && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-medium bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] border border-[#9A3412]/20 shrink-0">
                          <Sparkles size={10} />
                          {Math.round((semanticMatches.get(note.id) || 0) * 100)}% match
                        </span>
                      )}
                    </div>

                    <div
                      className="flex items-center gap-1.5 text-xs font-mono text-[#9C9388] dark:text-[#736C62] shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span>{formatDate(note.updatedAt)}</span>
                      <button
                        onClick={() => toggleFavoriteNote(note.id)}
                        className={`p-1 rounded-lg transition-colors ${
                          note.favorite
                            ? 'text-[#B45309] dark:text-[#F59E0B]'
                            : 'text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
                        }`}
                        title={note.favorite ? 'Favorited' : 'Add to Favorites'}
                      >
                        <Star size={14} fill={note.favorite ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        onClick={() => setNoteIdToDelete(note.id)}
                        className="p-1 rounded-lg text-[#9C9388] hover:text-red-600 transition-colors opacity-100 sm:opacity-0 group-hover:opacity-100"
                        title="Delete Note"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {/* Title & Preview (with optional mini book cover) */}
                  <div className={isBookNote ? 'flex items-start gap-3' : ''}>
                    {isBookNote && (
                      <BookCoverThumb
                        coverUrl={note.bookMeta?.coverUrl}
                        title={note.bookMeta?.bookTitle || note.title}
                        author={note.bookMeta?.author}
                        size="xs"
                        className="mt-0.5"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="font-serif text-base font-medium text-[#221F1D] dark:text-[#EDE8E1] tracking-tight group-hover:text-[#9A3412] dark:group-hover:text-[#EA580C] transition-colors leading-snug">
                        {note.title || note.bookMeta?.bookTitle || 'Untitled Note'}
                      </h3>
                      {isBookNote && note.bookMeta?.author && (
                        <p className="text-[11px] text-[#6B635B] dark:text-[#A8A196] mt-0.5 truncate">
                          {note.bookMeta.author}
                        </p>
                      )}
                      <p className="text-xs text-[#6B635B] dark:text-[#A8A196] mt-1 leading-relaxed line-clamp-2">
                        {note.excerpt || 'No content preview'}
                      </p>
                    </div>
                  </div>

                  {/* Bottom Row: Tags Only */}
                  {note.tags && note.tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9C9388] dark:text-[#736C62] font-mono mt-2.5 pt-2 border-t border-[#E8E2D8]/50 dark:border-[#2F2B28]/50">
                      {note.tags.map((t, idx) => (
                        <span key={t}>
                          #{t}
                          {idx < note.tags.length - 1 ? ' ·' : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Card Hold / Context Action Menu */}
      {actionNote &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-end md:items-center justify-center md:p-4 bg-black/45 backdrop-blur-[2px] animate-in fade-in duration-150"
            onClick={() => setActionNoteId(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Opsi Catatan"
              onClick={(e) => e.stopPropagation()}
              className="w-full md:max-w-xs rounded-t-2xl md:rounded-2xl bg-[#FAF7F2] dark:bg-[#1E1C1A] border-t md:border border-[#E8E2D8] dark:border-[#2F2B28] shadow-2xl overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-2 animate-in slide-in-from-bottom-4 md:zoom-in-95 duration-150 select-none"
            >
              {/* Mobile drag bar */}
              <div className="md:hidden flex justify-center pt-2.5 pb-1">
                <span className="w-9 h-1 rounded-full bg-[#D6CEBE] dark:bg-[#3A3532]" />
              </div>

              {/* Card summary header */}
              <div className="px-4 py-3 border-b border-[#E8E2D8] dark:border-[#2F2B28] flex items-center gap-3">
                {actionNote.type === 'reference' && actionNote.bookMeta && (
                  <BookCoverThumb
                    coverUrl={actionNote.bookMeta.coverUrl}
                    title={actionNote.bookMeta.bookTitle || actionNote.title}
                    author={actionNote.bookMeta.author}
                    size="xs"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
                    {actionNote.type === 'reference' && actionNote.bookMeta
                      ? 'reference · buku'
                      : actionNote.type || 'thought'}{' '}
                    · {formatDate(actionNote.updatedAt)}
                  </p>
                  <h4 className="font-serif text-sm font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate mt-0.5">
                    {actionNote.title || actionNote.bookMeta?.bookTitle || 'Untitled Note'}
                  </h4>
                </div>
              </div>

              {/* Action options */}
              <div className="p-2 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    toggleFavoriteNote(actionNote.id);
                    setActionNoteId(null);
                  }}
                  className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-left text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors"
                >
                  <Star
                    size={16}
                    className={
                      actionNote.favorite
                        ? 'text-[#B45309] dark:text-[#F59E0B]'
                        : 'text-[#6B635B] dark:text-[#A8A196]'
                    }
                    fill={actionNote.favorite ? 'currentColor' : 'none'}
                  />
                  <span>{actionNote.favorite ? 'Hapus dari Favorit' : 'Tambahkan ke Favorit'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    toggleArchiveNote(actionNote.id);
                    setActionNoteId(null);
                  }}
                  className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-left text-xs font-medium text-[#221F1D] dark:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors"
                >
                  <Archive size={16} className="text-[#6B635B] dark:text-[#A8A196]" />
                  <span>{actionNote.archived ? 'Pulihkan dari Arsip' : 'Arsipkan Catatan'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const id = actionNote.id;
                    setActionNoteId(null);
                    setNoteIdToDelete(id);
                  }}
                  className="w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center gap-3 text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                >
                  <Trash2 size={16} />
                  <span>Hapus Catatan</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={Boolean(noteIdToDelete)}
        onClose={() => setNoteIdToDelete(null)}
        onConfirm={() => {
          if (noteIdToDelete) {
            deleteNote(noteIdToDelete);
            setNoteIdToDelete(null);
          }
        }}
        itemType="note"
      />
    </div>
  );
};
