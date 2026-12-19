import { useEffect } from "react";
import type { RefObject } from "react";
import { Result } from "effect";
import type { Schema } from "@tiptap/pm/model";
import type { Editor, JSONContent } from "@tiptap/react";
import { parseEditorDocument } from "@/components/rich-text/editor-document";
import { EMPTY_RICH_TEXT_CONTENT } from "@/components/rich-text/rich-text-content";

type SyncableEditor = {
  state: Editor["state"];
  schema: Editor["schema"];
  commands: {
    setContent: (content: JSONContent | string, options?: { emitUpdate?: boolean }) => boolean;
  };
};

function isSameEditorDocument(
  editor: Pick<SyncableEditor, "state" | "schema">,
  value: JSONContent | undefined,
): boolean {
  const target = value ?? EMPTY_RICH_TEXT_CONTENT;

  const parsed = parseEditorDocument(editor.schema, target);

  return Result.isSuccess(parsed) && editor.state.doc.eq(parsed.success);
}

/** Imperatively push an external `JSONContent` value into `editor` when it differs from `lastEmittedRef` and the current document, invoking `onExternalSync` before `setContent`. */
export function syncEditorContent(
  editor: SyncableEditor,
  value: JSONContent | undefined,
  {
    emitUpdate,
    lastEmittedRef,
    prepare,
    onExternalSync,
  }: {
    emitUpdate: boolean;
    lastEmittedRef?: RefObject<JSONContent | undefined>;
    prepare?: (schema: Schema, content: JSONContent | undefined) => JSONContent | undefined;
    onExternalSync?: () => void;
  },
) {
  if (value !== undefined && lastEmittedRef && value === lastEmittedRef.current) return;

  const prepared = prepare ? prepare(editor.schema, value) : value;

  if (isSameEditorDocument(editor, prepared)) return;

  onExternalSync?.();
  editor.commands.setContent(prepared ?? "", { emitUpdate });
}

/** Effect hook that keeps a Tiptap `editor` synchronised with an external controlled `value` using `syncEditorContent`. */
export function useTiptapContentSync(
  editor: Editor | null,
  value: JSONContent | undefined,
  options: {
    emitUpdate: boolean;
    lastEmittedRef?: RefObject<JSONContent | undefined>;
    prepare?: (schema: Schema, content: JSONContent | undefined) => JSONContent | undefined;
    onExternalSync?: () => void;
  },
) {
  const { emitUpdate, lastEmittedRef, prepare, onExternalSync } = options;

  useEffect(() => {
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- Pushing an external value into Tiptap is an imperative external-system sync.
    if (!editor) return;
    syncEditorContent(editor, value, { emitUpdate, lastEmittedRef, prepare, onExternalSync });
  }, [editor, value, emitUpdate, lastEmittedRef, prepare, onExternalSync]);
}
