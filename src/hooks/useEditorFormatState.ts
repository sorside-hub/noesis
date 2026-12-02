import { Editor, useEditorState } from '@tiptap/react';

export interface EditorFormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  h1: boolean;
  h2: boolean;
  h3: boolean;
  blockquote: boolean;
  bulletList: boolean;
  orderedList: boolean;
  link: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

const DEFAULT_FORMAT_STATE: EditorFormatState = {
  bold: false,
  italic: false,
  underline: false,
  h1: false,
  h2: false,
  h3: false,
  blockquote: false,
  bulletList: false,
  orderedList: false,
  link: false,
  canUndo: false,
  canRedo: false,
};

/**
 * Subscribes reactively to active marks, block types, and undo/redo state on Tiptap v3
 * transactions (including `storedMarks` toggles before typing) without re-rendering on
 * plain character keystrokes when formatting stays unchanged.
 */
export function useEditorFormatState(editor: Editor | null): EditorFormatState {
  const state = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      if (!ed || ed.isDestroyed) return DEFAULT_FORMAT_STATE;
      return {
        bold: ed.isActive('bold'),
        italic: ed.isActive('italic'),
        underline: ed.isActive('underline'),
        h1: ed.isActive('heading', { level: 1 }),
        h2: ed.isActive('heading', { level: 2 }),
        h3: ed.isActive('heading', { level: 3 }),
        blockquote: ed.isActive('blockquote'),
        bulletList: ed.isActive('bulletList'),
        orderedList: ed.isActive('orderedList'),
        link: ed.isActive('link'),
        canUndo: ed.can().undo(),
        canRedo: ed.can().redo(),
      };
    },
  });

  return state ?? DEFAULT_FORMAT_STATE;
}
