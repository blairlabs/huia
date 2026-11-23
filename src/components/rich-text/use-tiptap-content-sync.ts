import { useEffect } from "react";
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

export function useTiptapContentSync(
  editor: Editor | null,
  value: JSONContent | undefined,
  { emitUpdate }: { emitUpdate: boolean },
) {
  useEffect(() => {
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- Pushing an external value into Tiptap is an imperative external-system sync.
    if (!editor) return;

    if (isSameEditorDocument(editor, value)) return;
    editor.commands.setContent(value ?? "", { emitUpdate });
  }, [editor, value, emitUpdate]);
}
