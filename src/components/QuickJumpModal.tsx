import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  BookOpen,
  Feather,
  FolderKanban,
  ArrowUpRight,
  X,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { useBackOverlay } from '../hooks/useBackOverlay';
import { cleanTextForEmbedding } from '../lib/cloudflareEmbedding';

interface QuickJumpItem {
  id: string;
  kind: 'note' | 'fragment' | 'project' | 'action';
  section: 'main' | 'semantic';
  title: string;
  meta: string;
  preview?: string;
  similarity?: number;
  updatedTs: number;
  archived?: boolean;
  onSelect: () => void;
}

export const QuickJumpModal: React.FC = () => {
  const {
    isQuickJumpOpen,
    closeQuickJump,
    notes,
    fragments,
    projects,
    openNoteFromFragment,
    openFragmentDrawer,
    openProject,
    createNote,
    isSupabaseConnected,
    semanticThreshold,
    performSemanticGlobalSearch,
  } = useNoesis();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [isAiMode, setIsAiMode] = useState(false);
  const [isSearchingSemantic, setIsSearchingSemantic] = useState(false);
  const [semanticNotesMap, setSemanticNotesMap] = useState<Map<string, number>>(new Map());
  const [semanticFragmentsMap, setSemanticFragmentsMap] = useState<Map<string, number>>(new Map());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useBackOverlay(isQuickJumpOpen, closeQuickJump, 'global-quick-jump');

  useEffect(() => {
    if (isQuickJumpOpen) {
      setQuery('');
      setActiveIndex(0);
      setIsAiMode(false);
      setIsSearchingSemantic(false);
      setSemanticNotesMap(new Map());
      setSemanticFragmentsMap(new Map());
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 30);
      return () => clearTimeout(timer);
    }
  }, [isQuickJumpOpen]);

  // Debounced optional AI semantic search across Notes & Fragments
  useEffect(() => {
    const trimmed = query.trim();
    if (!isQuickJumpOpen || !isAiMode || trimmed.length < 2 || !isSupabaseConnected) {
      setSemanticNotesMap(new Map());
      setSemanticFragmentsMap(new Map());
      setIsSearchingSemantic(false);
      return;
    }

    let isMounted = true;
    setIsSearchingSemantic(true);
    const timer = setTimeout(async () => {
      try {
        const res = await performSemanticGlobalSearch(trimmed);
        if (!isMounted) return;
        const nMap = new Map<string, number>();
        const fMap = new Map<string, number>();
        if (res) {
          res.notes.forEach((r) => nMap.set(r.id, r.similarity));
          res.fragments.forEach((r) => fMap.set(r.id, r.similarity));
        }
        setSemanticNotesMap(nMap);
        setSemanticFragmentsMap(fMap);
      } catch (err) {
        console.warn('QuickJump semantic search error:', err);
        if (isMounted) {
          setSemanticNotesMap(new Map());
          setSemanticFragmentsMap(new Map());
        }
      } finally {
        if (isMounted) setIsSearchingSemantic(false);
      }
    }, 320);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [isQuickJumpOpen, isAiMode, query, isSupabaseConnected, semanticThreshold]);

  const { instantResults, semanticExtraResults, allResults } = useMemo<{
    instantResults: QuickJumpItem[];
    semanticExtraResults: QuickJumpItem[];
    allResults: QuickJumpItem[];
  }>(() => {
    if (!isQuickJumpOpen) {
      return { instantResults: [], semanticExtraResults: [], allResults: [] };
    }

    const q = query.trim().toLowerCase();

    if (!q) {
      const quickActions: QuickJumpItem[] = [
        {
          id: 'action-new-note',
          kind: 'action',
          section: 'main',
          title: 'Tulis Catatan Baru',
          meta: 'Aksi cepat · Editor',
          updatedTs: Number.MAX_SAFE_INTEGER,
          onSelect: () => {
            createNote('thought');
          },
        },
        {
          id: 'action-capture-fragment',
          kind: 'action',
          section: 'main',
          title: 'Capture Fragment Baru',
          meta: 'Aksi cepat · Fragments',
          updatedTs: Number.MAX_SAFE_INTEGER - 1,
          onSelect: () => {
            openFragmentDrawer(null);
          },
        },
      ];

      const recentNotes: QuickJumpItem[] = notes
        .filter((n) => !n.archived)
        .map((n) => ({
          id: `note-${n.id}`,
          kind: 'note' as const,
          section: 'main' as const,
          title: n.title?.trim() || 'Untitled Note',
          meta: `Note · ${n.type}${n.tags.length > 0 ? ` · #${n.tags.slice(0, 2).join(' #')}` : ''}`,
          updatedTs: new Date(n.updatedAt || n.createdAt).getTime() || 0,
          onSelect: () => {
            openNoteFromFragment(n.id);
          },
        }));

      const recentFragments: QuickJumpItem[] = fragments.map((f) => ({
        id: `frag-${f.id}`,
        kind: 'fragment' as const,
        section: 'main' as const,
        title: f.title?.trim() || 'Untitled Fragment',
        meta: `Fragment · ${f.type}${f.source ? ` · ${f.source}` : ''}`,
        updatedTs: new Date(f.updatedAt || f.date).getTime() || 0,
        onSelect: () => {
          openFragmentDrawer(f.id);
        },
      }));

      const recentProjects: QuickJumpItem[] = projects.map((p) => ({
        id: `proj-${p.id}`,
        kind: 'project' as const,
        section: 'main' as const,
        title: p.title?.trim() || 'Untitled Project',
        meta: `Project · ${p.sections?.length || 0} bagian`,
        updatedTs: new Date(p.updatedAt || p.createdAt || 0).getTime() || 0,
        onSelect: () => {
          openProject(p.id);
        },
      }));

      const recentItems = [...recentNotes, ...recentFragments, ...recentProjects]
        .sort((a, b) => b.updatedTs - a.updatedTs)
        .slice(0, 10);

      const combined = [...quickActions, ...recentItems];
      return { instantResults: combined, semanticExtraResults: [], allResults: combined };
    }

    const matchedNoteIds = new Set<string>();
    const matchedFragmentIds = new Set<string>();

    const tagQ = q.replace(/^#+/, '').trim();

    const matchedNotes: QuickJumpItem[] = notes
      .filter((n) => {
        const plain = cleanTextForEmbedding(n.content || '').toLowerCase();
        const matchTag = n.tags.some((t) => {
          const lt = t.toLowerCase();
          return lt.includes(q) || (tagQ.length > 0 && lt.includes(tagQ));
        });
        return (
          (n.title || '').toLowerCase().includes(q) ||
          plain.includes(q) ||
          (n.source || '').toLowerCase().includes(q) ||
          matchTag
        );
      })
      .map((n) => {
        matchedNoteIds.add(n.id);
        return {
          id: `note-${n.id}`,
          kind: 'note' as const,
          section: 'main' as const,
          title: n.title?.trim() || 'Untitled Note',
          meta: `Note · ${n.type}${n.archived ? ' · Archive' : ''}${n.tags.length > 0 ? ` · #${n.tags.slice(0, 2).join(' #')}` : ''}`,
          preview: n.excerpt || cleanTextForEmbedding(n.content || '').slice(0, 90),
          similarity: isAiMode ? semanticNotesMap.get(n.id) : undefined,
          updatedTs: new Date(n.updatedAt || n.createdAt).getTime() || 0,
          archived: n.archived,
          onSelect: () => {
            openNoteFromFragment(n.id);
          },
        };
      });

    const matchedFragments: QuickJumpItem[] = fragments
      .filter((f) => {
        const matchTag = f.tags.some((t) => {
          const lt = t.toLowerCase();
          return lt.includes(q) || (tagQ.length > 0 && lt.includes(tagQ));
        });
        return (
          (f.title || '').toLowerCase().includes(q) ||
          (f.content || '').toLowerCase().includes(q) ||
          (f.source || '').toLowerCase().includes(q) ||
          matchTag
        );
      })
      .map((f) => {
        matchedFragmentIds.add(f.id);
        return {
          id: `frag-${f.id}`,
          kind: 'fragment' as const,
          section: 'main' as const,
          title: f.title?.trim() || 'Untitled Fragment',
          meta: `Fragment · ${f.type}${f.source ? ` · ${f.source}` : ''}`,
          preview: (f.content || '').slice(0, 90),
          similarity: isAiMode ? semanticFragmentsMap.get(f.id) : undefined,
          updatedTs: new Date(f.updatedAt || f.date).getTime() || 0,
          onSelect: () => {
            openFragmentDrawer(f.id);
          },
        };
      });

    const matchedProjects: QuickJumpItem[] = projects
      .filter((p) => {
        return (
          (p.title || '').toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q) ||
          (p.sections || []).some((s) => (s.title || '').toLowerCase().includes(q))
        );
      })
      .map((p) => ({
        id: `proj-${p.id}`,
        kind: 'project' as const,
        section: 'main' as const,
        title: p.title?.trim() || 'Untitled Project',
        meta: `Project · ${p.sections?.length || 0} bagian`,
        preview: p.description?.slice(0, 90),
        updatedTs: new Date(p.updatedAt || p.createdAt || 0).getTime() || 0,
        onSelect: () => {
          openProject(p.id);
        },
      }));

    const instantSorted = [...matchedProjects, ...matchedNotes, ...matchedFragments]
      .sort((a, b) => {
        const aArch = a.archived ? 1 : 0;
        const bArch = b.archived ? 1 : 0;
        if (aArch !== bArch) return aArch - bArch;
        const aTitleMatch = a.title.toLowerCase().includes(q) ? 1 : 0;
        const bTitleMatch = b.title.toLowerCase().includes(q) ? 1 : 0;
        if (aTitleMatch !== bTitleMatch) return bTitleMatch - aTitleMatch;
        const aSim = a.similarity ?? 0;
        const bSim = b.similarity ?? 0;
        if (aSim !== bSim) return bSim - aSim;
        return b.updatedTs - a.updatedTs;
      })
      .slice(0, isAiMode ? 12 : 20);

    // Build extra semantic-only matches (not already matched by exact keyword)
    const semanticExtras: QuickJumpItem[] = [];
    if (isAiMode && q.length >= 2) {
      for (const n of notes) {
        if (n.archived || matchedNoteIds.has(n.id)) continue;
        const sim = semanticNotesMap.get(n.id);
        if (typeof sim === 'number') {
          semanticExtras.push({
            id: `sem-note-${n.id}`,
            kind: 'note',
            section: 'semantic',
            title: n.title?.trim() || 'Untitled Note',
            meta: `Note · ${n.type}${n.tags.length > 0 ? ` · #${n.tags.slice(0, 2).join(' #')}` : ''}`,
            preview: n.excerpt || cleanTextForEmbedding(n.content || '').slice(0, 90),
            similarity: sim,
            updatedTs: new Date(n.updatedAt || n.createdAt).getTime() || 0,
            onSelect: () => {
              openNoteFromFragment(n.id);
            },
          });
        }
      }

      for (const f of fragments) {
        if (matchedFragmentIds.has(f.id)) continue;
        const sim = semanticFragmentsMap.get(f.id);
        if (typeof sim === 'number') {
          semanticExtras.push({
            id: `sem-frag-${f.id}`,
            kind: 'fragment',
            section: 'semantic',
            title: f.title?.trim() || 'Untitled Fragment',
            meta: `Fragment · ${f.type}${f.source ? ` · ${f.source}` : ''}`,
            preview: (f.content || '').slice(0, 90),
            similarity: sim,
            updatedTs: new Date(f.updatedAt || f.date).getTime() || 0,
            onSelect: () => {
              openFragmentDrawer(f.id);
            },
          });
        }
      }

      semanticExtras.sort((a, b) => (b.similarity || 0) - (a.similarity || 0));
    }

    const cappedSemantic = semanticExtras.slice(0, 10);
    return {
      instantResults: instantSorted,
      semanticExtraResults: cappedSemantic,
      allResults: [...instantSorted, ...cappedSemantic],
    };
  }, [
    isQuickJumpOpen,
    query,
    notes,
    fragments,
    projects,
    isAiMode,
    semanticNotesMap,
    semanticFragmentsMap,
    createNote,
    openNoteFromFragment,
    openFragmentDrawer,
    openProject,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, isAiMode, allResults.length]);

  if (!isQuickJumpOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeQuickJump();
      return;
    }
    if (allResults.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % allResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + allResults.length) % allResults.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = allResults[activeIndex] || allResults[0];
      target?.onSelect();
    }
  };

  const renderIcon = (kind: QuickJumpItem['kind']) => {
    if (kind === 'action') return <Plus size={15} className="text-[#9A3412] dark:text-[#EA580C]" />;
    if (kind === 'fragment') return <Feather size={15} className="text-[#9A3412] dark:text-[#EA580C]" />;
    if (kind === 'project') return <FolderKanban size={15} className="text-[#6B635B] dark:text-[#A8A196]" />;
    return <BookOpen size={15} className="text-[#6B635B] dark:text-[#A8A196]" />;
  };

  const renderResultRow = (item: QuickJumpItem, flatIdx: number) => {
    const isActive = flatIdx === activeIndex;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => item.onSelect()}
        onMouseEnter={() => setActiveIndex(flatIdx)}
        className={`w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
          isActive
            ? 'bg-white dark:bg-[#272422] border border-[#E8E2D8] dark:border-[#332F2C] shadow-2xs'
            : 'border border-transparent hover:bg-white/70 dark:hover:bg-[#221F1E]'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="mt-0.5 shrink-0">{renderIcon(item.kind)}</div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <p className="font-serif text-sm font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate">
                {item.title}
              </p>
              {typeof item.similarity === 'number' && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-medium bg-[#9A3412]/10 dark:bg-[#EA580C]/20 text-[#9A3412] dark:text-[#EA580C] border border-[#9A3412]/20 shrink-0">
                  <Sparkles size={9} />
                  {Math.round(item.similarity * 100)}%
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#6B635B] dark:text-[#A8A196] truncate">
              {item.meta}
            </p>
            {item.preview && query.trim() && (
              <p className="text-[11px] text-[#9C9388] dark:text-[#736C62] truncate mt-0.5">
                {item.preview}
              </p>
            )}
          </div>
        </div>
        <ArrowUpRight size={14} className="text-[#9C9388] shrink-0" />
      </button>
    );
  };

  const trimmedQuery = query.trim();

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-20 bg-black/45 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={closeQuickJump}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Jump"
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#FAF7F2] dark:bg-[#1A1817] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-2xl overflow-hidden flex flex-col max-h-[80dvh] animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="px-3.5 py-3 border-b border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#1E1C1A] flex items-center gap-2">
          <Search size={17} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isAiMode
                ? 'Lompat cepat + cari makna (AI)...'
                : 'Lompat ke Note, Fragment, atau Project...'
            }
            className="flex-1 min-w-0 bg-transparent text-sm text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] dark:placeholder:text-[#736C62] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] shrink-0"
              aria-label="Bersihkan pencarian"
            >
              <X size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setIsAiMode((prev) => !prev);
              inputRef.current?.focus();
            }}
            title={
              isAiMode
                ? 'Nonaktifkan AI Semantic di Quick Jump'
                : 'Aktifkan AI Semantic (cari Note & Fragment berdasarkan makna)'
            }
            aria-label="Toggle AI Semantic Search"
            className={`px-2 py-1 rounded-lg text-[11px] font-mono flex items-center gap-1 transition-all shrink-0 cursor-pointer select-none ${
              isAiMode
                ? 'bg-[#9A3412] dark:bg-[#EA580C] text-white font-medium shadow-2xs'
                : 'bg-[#E8E2D8]/70 dark:bg-[#2A2624] text-[#6B635B] dark:text-[#A8A196] hover:text-[#221F1D] dark:hover:text-[#EDE8E1]'
            }`}
          >
            <Sparkles size={11} className={isSearchingSemantic ? 'animate-spin' : ''} />
            <span>AI</span>
          </button>
          <button
            type="button"
            onClick={closeQuickJump}
            className="p-1.5 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors shrink-0"
            aria-label="Tutup Quick Jump"
          >
            <X size={16} />
          </button>
        </div>

        {/* Results List */}
        <div ref={listRef} className="overflow-y-auto overscroll-contain p-2 space-y-1">
          <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62] flex items-center justify-between">
            <span>
              {trimmedQuery
                ? `Hasil Instan (${instantResults.length})`
                : 'Aksi Cepat & Terbaru'}
            </span>
            {isAiMode && isSearchingSemantic && (
              <span className="inline-flex items-center gap-1 text-[#9A3412] dark:text-[#EA580C]">
                <Sparkles size={10} className="animate-spin" />
                <span>Mencari makna...</span>
              </span>
            )}
          </div>

          {instantResults.length > 0 ? (
            instantResults.map((item, idx) => renderResultRow(item, idx))
          ) : (
            !isAiMode && (
              <div className="px-4 py-6 text-center space-y-2.5">
                <p className="text-xs text-[#9C9388] dark:text-[#736C62]">
                  Tidak ditemukan Note, Fragment, atau Project untuk &ldquo;{trimmedQuery}&rdquo;.
                </p>
                {trimmedQuery.length >= 2 && isSupabaseConnected && (
                  <button
                    type="button"
                    onClick={() => setIsAiMode(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#9A3412]/30 dark:border-[#EA580C]/40 bg-[#9A3412]/10 dark:bg-[#EA580C]/15 text-[#9A3412] dark:text-[#EA580C] text-xs font-medium hover:bg-[#9A3412]/15 dark:hover:bg-[#EA580C]/25 transition-colors cursor-pointer"
                  >
                    <Sparkles size={13} />
                    <span>Cari berdasarkan makna dengan AI Semantic</span>
                  </button>
                )}
              </div>
            )
          )}

          {/* Optional AI Semantic Results Section */}
          {isAiMode && trimmedQuery.length >= 2 && (
            <div className="pt-1.5 mt-1.5 border-t border-[#E8E2D8]/80 dark:border-[#2F2B28]/80 space-y-1">
              <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9A3412] dark:text-[#EA580C] flex items-center gap-1.5">
                <Sparkles size={10} />
                <span>Cocok Secara Makna · AI ({semanticExtraResults.length})</span>
              </div>

              {!isSupabaseConnected ? (
                <div className="px-3 py-2 text-[11px] text-[#9C9388] dark:text-[#736C62]">
                  Pencarian makna AI membutuhkan koneksi Supabase &amp; internet aktif.
                </div>
              ) : isSearchingSemantic && semanticExtraResults.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-[#9C9388] dark:text-[#736C62]">
                  Menelusuri Note &amp; Fragment berdasarkan kemiripan makna...
                </div>
              ) : semanticExtraResults.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-[#9C9388] dark:text-[#736C62]">
                  {instantResults.some((r) => typeof r.similarity === 'number')
                    ? 'Semua item relevan secara makna sudah tampil di hasil instan di atas.'
                    : 'Belum ada Note atau Fragment ter-embed yang cocok secara makna.'}
                </div>
              ) : (
                semanticExtraResults.map((item, idx) =>
                  renderResultRow(item, instantResults.length + idx)
                )
              )}
            </div>
          )}
        </div>

        {/* Subtle Desktop Keyboard Hint Footer */}
        <div className="hidden sm:flex items-center justify-between px-3.5 py-2 border-t border-[#E8E2D8] dark:border-[#2F2B28] bg-[#F5EFEB]/60 dark:bg-[#1E1C1A] text-[10px] font-mono text-[#9C9388] dark:text-[#736C62]">
          <span>↑↓ pilih · Enter buka · klik AI untuk cari makna</span>
          <span>Esc tutup</span>
        </div>
      </div>
    </div>
  );
};
