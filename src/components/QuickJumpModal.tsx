import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  BookOpen,
  Feather,
  FolderKanban,
  ArrowUpRight,
  X,
  Plus,
} from 'lucide-react';
import { useNoesis } from '../context/NoesisContext';
import { useBackOverlay } from '../hooks/useBackOverlay';
import { cleanTextForEmbedding } from '../lib/cloudflareEmbedding';

interface QuickJumpItem {
  id: string;
  kind: 'note' | 'fragment' | 'project' | 'action';
  title: string;
  meta: string;
  preview?: string;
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
  } = useNoesis();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useBackOverlay(isQuickJumpOpen, closeQuickJump, 'global-quick-jump');

  useEffect(() => {
    if (isQuickJumpOpen) {
      setQuery('');
      setActiveIndex(0);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 30);
      return () => clearTimeout(timer);
    }
  }, [isQuickJumpOpen]);

  const results = useMemo<QuickJumpItem[]>(() => {
    if (!isQuickJumpOpen) return [];
    const q = query.trim().toLowerCase();

    if (!q) {
      const quickActions: QuickJumpItem[] = [
        {
          id: 'action-new-note',
          kind: 'action',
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

      return [...quickActions, ...recentItems];
    }

    const matchedNotes: QuickJumpItem[] = notes
      .filter((n) => {
        const plain = cleanTextForEmbedding(n.content || '').toLowerCase();
        return (
          (n.title || '').toLowerCase().includes(q) ||
          plain.includes(q) ||
          (n.source || '').toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .map((n) => ({
        id: `note-${n.id}`,
        kind: 'note' as const,
        title: n.title?.trim() || 'Untitled Note',
        meta: `Note · ${n.type}${n.archived ? ' · Archive' : ''}${n.tags.length > 0 ? ` · #${n.tags.slice(0, 2).join(' #')}` : ''}`,
        preview: n.excerpt || cleanTextForEmbedding(n.content || '').slice(0, 90),
        updatedTs: new Date(n.updatedAt || n.createdAt).getTime() || 0,
        archived: n.archived,
        onSelect: () => {
          openNoteFromFragment(n.id);
        },
      }));

    const matchedFragments: QuickJumpItem[] = fragments
      .filter((f) => {
        return (
          (f.title || '').toLowerCase().includes(q) ||
          (f.content || '').toLowerCase().includes(q) ||
          (f.source || '').toLowerCase().includes(q) ||
          f.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .map((f) => ({
        id: `frag-${f.id}`,
        kind: 'fragment' as const,
        title: f.title?.trim() || 'Untitled Fragment',
        meta: `Fragment · ${f.type}${f.source ? ` · ${f.source}` : ''}`,
        preview: (f.content || '').slice(0, 90),
        updatedTs: new Date(f.updatedAt || f.date).getTime() || 0,
        onSelect: () => {
          openFragmentDrawer(f.id);
        },
      }));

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
        title: p.title?.trim() || 'Untitled Project',
        meta: `Project · ${p.sections?.length || 0} bagian`,
        preview: p.description?.slice(0, 90),
        updatedTs: new Date(p.updatedAt || p.createdAt || 0).getTime() || 0,
        onSelect: () => {
          openProject(p.id);
        },
      }));

    return [...matchedProjects, ...matchedNotes, ...matchedFragments]
      .sort((a, b) => {
        const aArch = a.archived ? 1 : 0;
        const bArch = b.archived ? 1 : 0;
        if (aArch !== bArch) return aArch - bArch;
        const aTitleMatch = a.title.toLowerCase().includes(q) ? 1 : 0;
        const bTitleMatch = b.title.toLowerCase().includes(q) ? 1 : 0;
        if (aTitleMatch !== bTitleMatch) return bTitleMatch - aTitleMatch;
        return b.updatedTs - a.updatedTs;
      })
      .slice(0, 20);
  }, [
    isQuickJumpOpen,
    query,
    notes,
    fragments,
    projects,
    createNote,
    openNoteFromFragment,
    openFragmentDrawer,
    openProject,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, results.length]);

  if (!isQuickJumpOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeQuickJump();
      return;
    }
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[activeIndex] || results[0];
      target?.onSelect();
    }
  };

  const renderIcon = (kind: QuickJumpItem['kind']) => {
    if (kind === 'action') return <Plus size={15} className="text-[#9A3412] dark:text-[#EA580C]" />;
    if (kind === 'fragment') return <Feather size={15} className="text-[#9A3412] dark:text-[#EA580C]" />;
    if (kind === 'project') return <FolderKanban size={15} className="text-[#6B635B] dark:text-[#A8A196]" />;
    return <BookOpen size={15} className="text-[#6B635B] dark:text-[#A8A196]" />;
  };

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
        <div className="px-3.5 py-3 border-b border-[#E8E2D8] dark:border-[#2F2B28] bg-white dark:bg-[#1E1C1A] flex items-center gap-2.5">
          <Search size={17} className="text-[#9A3412] dark:text-[#EA580C] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Lompat ke Note, Fragment, atau Project..."
            className="flex-1 min-w-0 bg-transparent text-sm text-[#221F1D] dark:text-[#EDE8E1] placeholder:text-[#9C9388] dark:placeholder:text-[#736C62] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="p-1 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422]"
              aria-label="Bersihkan pencarian"
            >
              <X size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={closeQuickJump}
            className="p-1.5 rounded-lg text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] hover:bg-[#ECE4DC] dark:hover:bg-[#272422] transition-colors"
            aria-label="Tutup Quick Jump"
          >
            <X size={16} />
          </button>
        </div>

        {/* Results List */}
        <div ref={listRef} className="overflow-y-auto overscroll-contain p-2 space-y-1">
          <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-[#9C9388] dark:text-[#736C62]">
            {query.trim() ? `Hasil (${results.length})` : 'Aksi Cepat & Terbaru'}
          </div>

          {results.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[#9C9388] dark:text-[#736C62]">
              Tidak ditemukan Note, Fragment, atau Project untuk &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            results.map((item, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => item.onSelect()}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`w-full min-h-[44px] px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-white dark:bg-[#272422] border border-[#E8E2D8] dark:border-[#332F2C] shadow-2xs'
                      : 'border border-transparent hover:bg-white/70 dark:hover:bg-[#221F1E]'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="mt-0.5 shrink-0">{renderIcon(item.kind)}</div>
                    <div className="min-w-0 flex-1">
                      <p className="font-serif text-sm font-medium text-[#221F1D] dark:text-[#EDE8E1] truncate">
                        {item.title}
                      </p>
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
            })
          )}
        </div>

        {/* Subtle Desktop Keyboard Hint Footer */}
        <div className="hidden sm:flex items-center justify-between px-3.5 py-2 border-t border-[#E8E2D8] dark:border-[#2F2B28] bg-[#F5EFEB]/60 dark:bg-[#1E1C1A] text-[10px] font-mono text-[#9C9388] dark:text-[#736C62]">
          <span>↑↓ pilih · Enter buka</span>
          <span>Esc tutup</span>
        </div>
      </div>
    </div>
  );
};
