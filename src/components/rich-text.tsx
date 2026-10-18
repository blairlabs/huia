import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import type { RichTextContent } from "@/lib/rich-text-content";

export function RichText({ content }: { content?: RichTextContent }) {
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
