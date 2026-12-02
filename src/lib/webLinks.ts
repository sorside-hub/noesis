import type { Editor } from '@tiptap/react';

const SAFE_WEB_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

export const normalizeWebUrl = (raw?: string | null): string | null => {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject unsafe schemes explicitly
  if (/^(javascript|data|vbscript):/i.test(trimmed)) {
    return null;
  }

  // Reject internal wikilink URI scheme here
  if (/^noesis:\/\//i.test(trimmed)) {
    return null;
  }

  if (/^(mailto:|tel:)/i.test(trimmed)) {
    return trimmed;
  }

  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[^\s]+\.[^\s]+/.test(trimmed)
    ? `https://${trimmed}`
    : '';

  if (!candidate) return null;

  try {
    const parsed = new URL(candidate);
    if (!SAFE_WEB_PROTOCOLS.has(parsed.protocol)) return null;
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.hostname.includes('.')) {
      // Allow localhost explicitly; require a dot otherwise
      if (parsed.hostname !== 'localhost') return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
};

export const formatWebUrlDisplay = (href: string): string => {
  const clean = href.trim();
  return clean.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') || clean;
};

export const applyWebLinkToEditor = (
  editor: Editor,
  rawUrl: string,
  customLabel?: string
): { ok: boolean; error?: string } => {
  if (!editor || editor.isDestroyed) {
    return { ok: false, error: 'Editor belum siap.' };
  }

  const trimmedUrl = rawUrl.trim();
  if (!trimmedUrl) {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    return { ok: true };
  }

  const normalized = normalizeWebUrl(trimmedUrl);
  if (!normalized) {
    return {
      ok: false,
      error: 'Masukkan URL yang valid, misalnya https://example.com',
    };
  }

  const isSelectionOrExistingLink = !editor.state.selection.empty || editor.isActive('link');
  if (isSelectionOrExistingLink) {
    editor.chain().focus().extendMarkRange('link').setLink({ href: normalized }).run();
    return { ok: true };
  }

  const label = customLabel?.trim() || formatWebUrlDisplay(normalized);
  editor
    .chain()
    .focus()
    .insertContent([
      {
        type: 'text',
        text: label,
        marks: [{ type: 'link', attrs: { href: normalized } }],
      },
      {
        type: 'text',
        text: ' ',
      },
    ])
    .unsetMark('link')
    .run();

  return { ok: true };
};

export const computeFloatingPopoverStyle = (coords: {
  left: number;
  top: number;
  bottom: number;
}): { left: number; top: number } => {
  if (typeof window === 'undefined') {
    return { left: coords.left, top: coords.bottom + 6 };
  }
  const vv = window.visualViewport;
  const vvTop = vv?.offsetTop ?? 0;
  const vvBottom = vvTop + (vv?.height ?? window.innerHeight);
  const toolbarEl =
    typeof document !== 'undefined' && window.innerWidth < 768
      ? document.querySelector('[aria-label="Editor formatting toolbar"]')
      : null;
  const bottomLimit = toolbarEl
    ? Math.min(vvBottom, toolbarEl.getBoundingClientRect().top) - 8
    : vvBottom - 16;
  const flipAbove = coords.bottom + 48 > bottomLimit;

  return {
    left: Math.max(12, Math.min(coords.left, window.innerWidth - 290)),
    top: flipAbove ? Math.max(vvTop + 56, coords.top - 44) : coords.bottom + 6,
  };
};
