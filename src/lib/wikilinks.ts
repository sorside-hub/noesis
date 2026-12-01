import type { Editor } from '@tiptap/react';

export interface WikilinkTarget {
  kind: 'note' | 'fragment';
  id: string;
}

export interface WikilinkTriggerMatch {
  from: number;
  to: number;
  query: string;
  coords: { left: number; top: number; bottom: number };
}

export const WIKILINK_PROTOCOL = 'noesis';

export const buildNoteWikilinkHref = (noteId: string): string =>
  `${WIKILINK_PROTOCOL}://note/${encodeURIComponent(noteId)}`;

export const buildFragmentWikilinkHref = (fragmentId: string): string =>
  `${WIKILINK_PROTOCOL}://fragment/${encodeURIComponent(fragmentId)}`;

export const parseWikilinkHref = (href?: string | null): WikilinkTarget | null => {
  if (!href || typeof href !== 'string') return null;
  const match = href.trim().match(/^noesis:\/\/(note|fragment)\/([^#?\s]+)$/i);
  if (!match) return null;
  const kind = match[1].toLowerCase() === 'fragment' ? 'fragment' : 'note';
  try {
    const id = decodeURIComponent(match[2]);
    return id ? { kind, id } : null;
  } catch {
    return match[2] ? { kind, id: match[2] } : null;
  }
};

export const isWikilinkAllowedUri = (
  url: string,
  defaultValidate: (uri: string) => boolean
): boolean => {
  if (typeof url === 'string' && /^noesis:\/\/(note|fragment)\//i.test(url.trim())) {
    return true;
  }
  return defaultValidate(url);
};

export const extractWikilinksFromHtml = (rawHtml?: string | null): WikilinkTarget[] => {
  if (!rawHtml || typeof rawHtml !== 'string') return [];
  const results: WikilinkTarget[] = [];
  const seen = new Set<string>();
  const regex = /href\s*=\s*["'](noesis:\/\/(?:note|fragment)\/[^"'\s>]+)["']/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rawHtml)) !== null) {
    const parsed = parseWikilinkHref(match[1]);
    if (!parsed) continue;
    const key = `${parsed.kind}:${parsed.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push(parsed);
    }
  }

  return results;
};

export const hasWikilinkToTarget = (
  rawHtml: string | undefined | null,
  kind: 'note' | 'fragment',
  targetId: string
): boolean => {
  if (!rawHtml || !targetId) return false;
  const encodedId = encodeURIComponent(targetId);
  const direct = `${WIKILINK_PROTOCOL}://${kind}/${targetId}`;
  const encoded = `${WIKILINK_PROTOCOL}://${kind}/${encodedId}`;
  return rawHtml.includes(direct) || (encoded !== direct && rawHtml.includes(encoded));
};

export const detectWikilinkTrigger = (editor: Editor): WikilinkTriggerMatch | null => {
  if (!editor || editor.isDestroyed) return null;
  const { selection } = editor.state;
  if (!selection.empty) return null;

  const { $from } = selection;
  if (!$from.parent.isTextblock) return null;

  const textBeforeCursor = $from.parent.textBetween(0, $from.parentOffset, '\n', ' ');
  const match = textBeforeCursor.match(/\[\[([^\]\n]{0,40})$/);
  if (!match) return null;

  const fullToken = match[0]; // e.g. "[[" or "[[filsafat"
  const query = match[1] || '';
  const to = selection.from;
  const from = to - fullToken.length;

  try {
    const coords = editor.view.coordsAtPos(to);
    return {
      from,
      to,
      query,
      coords: { left: coords.left, top: coords.top, bottom: coords.bottom },
    };
  } catch {
    return {
      from,
      to,
      query,
      coords: { left: 24, top: 120, bottom: 144 },
    };
  }
};

export const insertWikilinkAtRange = (
  editor: Editor,
  range: { from: number; to: number },
  target: { kind: 'note' | 'fragment'; id: string; title: string }
) => {
  if (!editor || editor.isDestroyed) return;
  const href =
    target.kind === 'fragment'
      ? buildFragmentWikilinkHref(target.id)
      : buildNoteWikilinkHref(target.id);
  const label = target.title.trim() || (target.kind === 'fragment' ? 'Untitled Fragment' : 'Untitled Note');

  const safeFrom = Math.max(0, Math.min(range.from, editor.state.doc.content.size));
  const safeTo = Math.max(safeFrom, Math.min(range.to, editor.state.doc.content.size));

  const linkMark = editor.schema.marks.link?.create({ href });
  if (!linkMark) return;

  editor
    .chain()
    .focus()
    .deleteRange({ from: safeFrom, to: safeTo })
    .insertContent([
      {
        type: 'text',
        text: label,
        marks: [{ type: 'link', attrs: { href } }],
      },
      {
        type: 'text',
        text: ' ',
      },
    ])
    .unsetMark('link')
    .run();
};

export const applyWikilinkOnSelectionOrCursor = (
  editor: Editor,
  target: { kind: 'note' | 'fragment'; id: string; title: string }
) => {
  if (!editor || editor.isDestroyed) return;
  const href =
    target.kind === 'fragment'
      ? buildFragmentWikilinkHref(target.id)
      : buildNoteWikilinkHref(target.id);
  const { from, to, empty } = editor.state.selection;

  if (!empty) {
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    return;
  }

  insertWikilinkAtRange(editor, { from, to }, target);
};
