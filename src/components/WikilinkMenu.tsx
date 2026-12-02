import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Feather, Link2, X } from 'lucide-react';
import { Fragment, Note } from '../types';
import { WikilinkTriggerMatch } from '../lib/wikilinks';

export interface WikilinkCandidate {
  kind: 'note' | 'fragment';
  id: string;
  title: string;
  sublabel: string;
  updatedAt: string;
}

interface WikilinkMenuProps {
  trigger: WikilinkTriggerMatch | null;
  notes: Note[];
  fragments: Fragment[];
  currentNoteId?: string;
  onSelect: (candidate: WikilinkCandidate) => void;
  onClose: () => void;
}

export const WikilinkMenu: React.FC<WikilinkMenuProps> = ({
  trigger,
  notes,
  fragments,
  currentNoteId,
  onSelect,
  onClose,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);

  const candidates = useMemo<WikilinkCandidate[]>(() => {
    if (!trigger) return [];
    const q = trigger.query.trim().toLowerCase();

    const noteItems: WikilinkCandidate[] = notes
      .filter((n) => !n.archived && n.id !== currentNoteId)
      .filter((n) => {
        if (!q) return true;
        return (
          (n.title || '').toLowerCase().includes(q) ||
          (n.excerpt || '').toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .map((n) => ({
        kind: 'note' as const,
        id: n.id,
        title: n.title?.trim() || 'Untitled Note',
        sublabel: `Note · ${n.type}`,
        updatedAt: n.updatedAt || n.createdAt,
      }));

    const fragmentItems: WikilinkCandidate[] = fragments
      .filter((f) => {
        if (!q) return true;
        return (
          (f.title || '').toLowerCase().includes(q) ||
          (f.content || '').toLowerCase().includes(q) ||
          (f.source || '').toLowerCase().includes(q) ||
          f.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .map((f) => ({
        kind: 'fragment' as const,
        id: f.id,
        title: f.title?.trim() || 'Untitled Fragment',
        sublabel: `Fragment · ${f.type}`,
        updatedAt: f.updatedAt || f.date,
      }));

    return [...noteItems, ...fragmentItems]
      .sort((a, b) => {
        if (q) {
          const aStarts = a.title.toLowerCase().startsWith(q) ? 1 : 0;
          const bStarts = b.title.toLowerCase().startsWith(q) ? 1 : 0;
          if (aStarts !== bStarts) return bStarts - aStarts;
        }
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      })
      .slice(0, 12);
  }, [trigger, notes, fragments, currentNoteId]);

  useEffect(() => {
    setActiveIndex(0);
  }, [trigger?.query, candidates.length]);

  useEffect(() => {
    if (!trigger) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (candidates.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => (prev + 1) % candidates.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => (prev - 1 + candidates.length) % candidates.length);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const selected = candidates[activeIndex] || candidates[0];
        if (selected) onSelect(selected);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [trigger, candidates, activeIndex, onSelect, onClose]);

  const [viewportTick, setViewportTick] = useState(0);

  useEffect(() => {
    if (!trigger || typeof window === 'undefined') return;
    const handleViewportChange = () => setViewportTick((t) => t + 1);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', handleViewportChange);
    vv?.addEventListener('scroll', handleViewportChange);
    window.addEventListener('resize', handleViewportChange);
    return () => {
      vv?.removeEventListener('resize', handleViewportChange);
      vv?.removeEventListener('scroll', handleViewportChange);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [trigger]);

  const layout = useMemo(() => {
    if (!trigger || typeof window === 'undefined') {
      return {
        isMobile: false,
        left: 24,
        top: 80,
        flipAbove: false,
        listMaxHeight: 220,
      };
    }

    const isMobile = window.innerWidth < 768;
    const vv = window.visualViewport;
    const vvTop = vv?.offsetTop ?? 0;
    const vvHeight = vv?.height ?? window.innerHeight;
    const vvBottom = vvTop + vvHeight;

    const minTop = vvTop + (isMobile ? 54 : 58);
    let maxBottom = vvBottom - (isMobile ? 10 : 16);

    if (isMobile) {
      const mobileToolbar = document.querySelector('[aria-label="Editor formatting toolbar"]');
      if (mobileToolbar) {
        const tbRect = mobileToolbar.getBoundingClientRect();
        if (tbRect.height > 0 && tbRect.top > minTop) {
          maxBottom = Math.min(maxBottom, tbRect.top - 8);
        }
      }
    }

    const cursorTop = trigger.coords.top;
    const cursorBottom = trigger.coords.bottom;
    const gap = 8;

    const spaceBelow = Math.max(0, maxBottom - (cursorBottom + gap));
    const spaceAbove = Math.max(0, (cursorTop - gap) - minTop);

    // Hybrid Smart Flip:
    // Show right below cursor (Obsidian-style) when there's comfortable room,
    // and flip cleanly above cursor when near the mobile toolbar/keyboard.
    const comfortableBelow = isMobile ? 144 : 220;
    const flipAbove = spaceBelow < comfortableBelow && spaceAbove > spaceBelow;

    const anchorTop = flipAbove
      ? Math.min(maxBottom, cursorTop - gap)
      : Math.max(minTop, cursorBottom + gap);

    const availableSpace = flipAbove
      ? Math.max(0, anchorTop - minTop)
      : Math.max(0, maxBottom - anchorTop);

    const idealListMax = isMobile ? 156 : 240;
    const listMaxHeight = Math.max(64, Math.min(idealListMax, Math.floor(availableSpace - 40)));

    const safeLeft = isMobile
      ? 12
      : Math.max(12, Math.min(trigger.coords.left, window.innerWidth - 300));

    return {
      isMobile,
      left: safeLeft,
      top: anchorTop,
      flipAbove,
      listMaxHeight,
    };
  }, [trigger, viewportTick]);

  if (!trigger) return null;

  return (
    <div
      style={{
        left: layout.left,
        right: layout.isMobile ? 12 : undefined,
        top: layout.top,
        transform: layout.flipAbove ? 'translateY(-100%)' : undefined,
      }}
      onMouseDown={(e) => e.preventDefault()}
      className="fixed z-40 md:w-72"
      role="listbox"
      aria-label="Tautkan catatan atau fragment"
    >
      <div className="rounded-xl bg-white dark:bg-[#1E1C1A] border border-[#E8E2D8] dark:border-[#2F2B28] shadow-2xl overflow-hidden animate-in fade-in duration-100">
        <div className="px-3 py-1.5 sm:py-2 border-b border-[#E8E2D8] dark:border-[#2F2B28] flex items-center justify-between gap-2 bg-[#FAF7F2] dark:bg-[#151413]">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#9A3412] dark:text-[#EA580C] flex items-center gap-1.5 min-w-0">
            <Link2 size={11} className="shrink-0" />
            <span className="truncate normal-case">
              {trigger.query.trim() ? `[[${trigger.query}` : 'Tautkan Catatan / Fragment'}
            </span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-0.5 rounded text-[#9C9388] hover:text-[#221F1D] dark:hover:text-[#EDE8E1] shrink-0"
            aria-label="Tutup menu tautan"
          >
            <X size={13} />
          </button>
        </div>

        <div
          style={{ maxHeight: layout.listMaxHeight }}
          className="overflow-y-auto overscroll-contain p-1.5 space-y-0.5"
        >
          {candidates.length === 0 ? (
          <p className="px-2.5 py-3 text-xs text-[#9C9388] dark:text-[#736C62] italic text-center">
            Tidak ada catatan atau fragment yang cocok.
          </p>
        ) : (
          candidates.map((item, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={`${item.kind}:${item.id}`}
                type="button"
                onClick={() => onSelect(item)}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#F5EFEB] dark:bg-[#272422] text-[#221F1D] dark:text-[#EDE8E1]'
                    : 'text-[#221F1D] dark:text-[#EDE8E1] hover:bg-[#FAF7F2] dark:hover:bg-[#221F1E]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {item.kind === 'fragment' ? (
                    <Feather size={13} className="shrink-0 text-[#9A3412] dark:text-[#EA580C]" />
                  ) : (
                    <BookOpen size={13} className="shrink-0 text-[#6B635B] dark:text-[#A8A196]" />
                  )}
                  <span className="font-serif text-xs font-medium truncate">
                    {item.title}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-[#9C9388] dark:text-[#736C62] uppercase shrink-0">
                  {item.kind === 'fragment' ? 'Fragment' : 'Note'}
                </span>
              </button>
            );
          })
        )}
        </div>
      </div>
    </div>
  );
};
