import { useEffect, type RefObject } from "react";
import type { Schema } from "@tiptap/pm/model";
import type { Editor, JSONContent } from "@tiptap/react";
import { EMPTY_RICH_TEXT_CONTENT } from "@/components/rich-text/rich-text-content";

function isSameEditorDocument(editor: Editor, value: JSONContent | undefined): boolean {
  const target = value ?? EMPTY_RICH_TEXT_CONTENT;

  try {
    return editor.state.doc.eq(editor.schema.nodeFromJSON(target));
  } catch {
    return false;
  }
}

function syncEditorContent(
  editor: Editor,
  value: JSONContent | undefined,
  {
    emitUpdate,
    lastEmittedRef,
    prepare,
  }: {
    emitUpdate: boolean;
    lastEmittedRef?: RefObject<JSONContent | undefined>;
    prepare?: (schema: Schema, content: JSONContent | undefined) => JSONContent | undefined;
  },
) {
  if (value !== undefined && lastEmittedRef && value === lastEmittedRef.current) return;

  const prepared = prepare ? prepare(editor.schema, value) : value;

  if (isSameEditorDocument(editor, prepared)) return;
  editor.commands.setContent(prepared ?? "", { emitUpdate });
}

export function useTiptapContentSync(
  editor: Editor | null,
  value: JSONContent | undefined,
  options: {
    emitUpdate: boolean;
    lastEmittedRef?: RefObject<JSONContent | undefined>;
    prepare?: (schema: Schema, content: JSONContent | undefined) => JSONContent | undefined;
  },
) {
  const { emitUpdate, lastEmittedRef, prepare } = options;

  useEffect(() => {
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- Pushing an external value into Tiptap is an imperative external-system sync.
    if (!editor) return;
    syncEditorContent(editor, value, { emitUpdate, lastEmittedRef, prepare });
  }, [editor, value, emitUpdate, lastEmittedRef, prepare]);
}
