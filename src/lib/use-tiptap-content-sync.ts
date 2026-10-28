import { useEffect } from "react";
import type { Editor, JSONContent } from "@tiptap/react";

/**
 * Pushes an external rich text value into a Tiptap editor when it differs from
 * what the editor already holds. A form reset then updates the editor without
 * an update loop. `emitUpdate` controls whether that push calls `onUpdate`.
 */
export function useTiptapContentSync(
  editor: Editor | null,
  value: JSONContent | undefined,
  { emitUpdate }: { emitUpdate: boolean },
) {
  useEffect(() => {
    if (!editor) return;
    if (JSON.stringify(editor.getJSON()) === JSON.stringify(value ?? "")) return;
    editor.commands.setContent(value ?? "", { emitUpdate });
  }, [editor, value, emitUpdate]);
}
