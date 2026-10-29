import { useEffect } from "react";
import type { Editor, JSONContent } from "@tiptap/react";

export function useTiptapContentSync(
  editor: Editor | null,
  value: JSONContent | undefined,
  { emitUpdate }: { emitUpdate: boolean },
) {
  useEffect(() => {
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- Pushing an external value into Tiptap is an imperative external-system sync.
    if (!editor) return;

    if (JSON.stringify(editor.getJSON()) === JSON.stringify(value ?? "")) return;
    editor.commands.setContent(value ?? "", { emitUpdate });
  }, [editor, value, emitUpdate]);
}
