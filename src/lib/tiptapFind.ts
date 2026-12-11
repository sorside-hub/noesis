import { Extension } from '@tiptap/react';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface FindMatch {
  from: number;
  to: number;
}

export interface FindPluginState {
  searchTerm: string;
  activeIndex: number;
  matches: FindMatch[];
  decorations: DecorationSet;
}

export const findInNotePluginKey = new PluginKey<FindPluginState>('noesisFindInNote');

interface TextRunPart {
  strStart: number;
  strEnd: number;
  docFrom: number;
}

interface TextRun {
  text: string;
  parts: TextRunPart[];
}

function mapRunOffsetToDocPos(parts: TextRunPart[], offset: number): number | null {
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (offset >= part.strStart && offset <= part.strEnd) {
      return part.docFrom + (offset - part.strStart);
    }
  }
  return null;
}

export function findMatchesInDoc(doc: ProseMirrorNode, searchTerm: string): FindMatch[] {
  const query = searchTerm.trim();
  if (!query) return [];

  const queryLower = query.toLowerCase();
  const matches: FindMatch[] = [];

  doc.descendants((node, pos) => {
    if (!node.isTextblock) {
      return true;
    }

    const runs: TextRun[] = [];
    let currentRun: TextRun = { text: '', parts: [] };

    node.descendants((child, relPos) => {
      if (child.isText && child.text) {
        const strStart = currentRun.text.length;
        const strEnd = strStart + child.text.length;
        currentRun.text += child.text;
        currentRun.parts.push({
          strStart,
          strEnd,
          docFrom: pos + 1 + relPos,
        });
      } else if (child.isLeaf) {
        if (currentRun.text.length > 0) {
          runs.push(currentRun);
          currentRun = { text: '', parts: [] };
        }
      }
      return false;
    });

    if (currentRun.text.length > 0) {
      runs.push(currentRun);
    }

    for (const run of runs) {
      const haystack = run.text.toLowerCase();
      let cursor = 0;
      while (cursor <= haystack.length - queryLower.length) {
        const foundAt = haystack.indexOf(queryLower, cursor);
        if (foundAt === -1) break;
        const from = mapRunOffsetToDocPos(run.parts, foundAt);
        const to = mapRunOffsetToDocPos(run.parts, foundAt + queryLower.length);
        if (from !== null && to !== null && to > from) {
          matches.push({ from, to });
        }
        cursor = foundAt + Math.max(1, queryLower.length);
      }
    }

    return false;
  });

  return matches;
}

function buildDecorations(
  doc: ProseMirrorNode,
  matches: FindMatch[],
  activeIndex: number
): DecorationSet {
  if (matches.length === 0) return DecorationSet.empty;

  const clampedActive = ((activeIndex % matches.length) + matches.length) % matches.length;
  const decorations = matches.map((match, idx) =>
    Decoration.inline(match.from, match.to, {
      class: idx === clampedActive ? 'noesis-find-match noesis-find-active' : 'noesis-find-match',
    })
  );

  return DecorationSet.create(doc, decorations);
}

export const FindInNoteExtension = Extension.create({
  name: 'findInNote',

  addProseMirrorPlugins() {
    return [
      new Plugin<FindPluginState>({
        key: findInNotePluginKey,
        state: {
          init: () => ({
            searchTerm: '',
            activeIndex: 0,
            matches: [],
            decorations: DecorationSet.empty,
          }),
          apply: (tr, prev) => {
            const meta = tr.getMeta(findInNotePluginKey) as
              | { searchTerm?: string; activeIndex?: number }
              | undefined;

            if (!meta && !tr.docChanged) {
              return prev;
            }

            const nextSearchTerm =
              meta && typeof meta.searchTerm === 'string' ? meta.searchTerm : prev.searchTerm;

            if (!nextSearchTerm.trim()) {
              if (!prev.searchTerm && prev.matches.length === 0) {
                return prev;
              }
              return {
                searchTerm: '',
                activeIndex: 0,
                matches: [],
                decorations: DecorationSet.empty,
              };
            }

            const shouldRecompute =
              tr.docChanged || nextSearchTerm !== prev.searchTerm || (meta && prev.matches.length === 0);
            const matches = shouldRecompute ? findMatchesInDoc(tr.doc, nextSearchTerm) : prev.matches;

            let nextActiveIndex =
              meta && typeof meta.activeIndex === 'number' ? meta.activeIndex : prev.activeIndex;
            if (matches.length === 0) {
              nextActiveIndex = 0;
            } else {
              nextActiveIndex = ((nextActiveIndex % matches.length) + matches.length) % matches.length;
            }

            return {
              searchTerm: nextSearchTerm,
              activeIndex: nextActiveIndex,
              matches,
              decorations: buildDecorations(tr.doc, matches, nextActiveIndex),
            };
          },
        },
        props: {
          decorations(state) {
            return findInNotePluginKey.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});
