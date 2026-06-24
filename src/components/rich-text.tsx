import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import type { JSONContent } from "@tiptap/react";

/** Renders stored Tiptap JSON as read-only prose on public pages. */
export function RichText({ content }: { content?: JSONContent }) {
  const editor = useEditor({
    extensions: [StarterKit],
    content: content ?? "",
    editable: false,
    editorProps: {
      attributes: { class: "prose prose-zinc max-w-none" },
    },
    immediatelyRender: false,
  });
  if (!editor) return null;
  return <EditorContent editor={editor} />;
}
