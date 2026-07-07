import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import type { JSONContent } from "@tiptap/react";

export function RichText({ content }: { content?: JSONContent | null }) {
  const editor = useEditor({
    extensions: [StarterKit],
    content: content ?? "",
    editable: false,
    editorProps: {
      attributes: { class: "prose prose-zinc max-w-none" },
    },
    immediatelyRender: false,
  });

  useEffect(() => {
    if (!editor) return;
    const currentContent = editor.getJSON();
    if (JSON.stringify(currentContent) !== JSON.stringify(content ?? "")) {
      editor.commands.setContent(content ?? "");
    }
  }, [editor, content]);

  if (!editor) return null;
  return <EditorContent editor={editor} />;
}
