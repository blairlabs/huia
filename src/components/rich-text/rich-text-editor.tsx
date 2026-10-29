import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  TextBoldIcon,
  TextItalicIcon,
  LeftToRightListBulletIcon,
} from "@hugeicons/core-free-icons";
import { Toggle } from "@/components/ui/toggle";
import { richTextListClass } from "@/components/rich-text/rich-text-content";
import { useTiptapContentSync } from "@/components/rich-text/use-tiptap-content-sync";
import { cn } from "@/lib/utils";
import type { JSONContent } from "@tiptap/react";

const proseClass = cn(
  "prose prose-sm prose-zinc max-w-none focus:outline-none min-h-40",
  richTextListClass,
);

export function RichTextEditor({
  value,
  onChange,
  disabled = false,
}: {
  value?: JSONContent;
  onChange: (json: JSONContent) => void;
  disabled?: boolean;
}) {
  const editor = useEditor({
    extensions: [StarterKit],
    content: value ?? "",
    editable: !disabled,
    editorProps: { attributes: { class: proseClass } },
    onUpdate: ({ editor: e }) => onChange(e.getJSON()),
    immediatelyRender: false,
  });

  useTiptapContentSync(editor, value, { emitUpdate: false });

  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [disabled, editor]);

  if (!editor) return null;

  return (
    <div className="rounded-md border">
      <div className="flex gap-1 border-b p-1">
        <Toggle
          size="sm"
          pressed={editor.isActive("bold")}
          disabled={disabled}
          onPressedChange={() => editor.chain().focus().toggleBold().run()}
        >
          <HugeiconsIcon icon={TextBoldIcon} size={16} />
        </Toggle>
        <Toggle
          size="sm"
          pressed={editor.isActive("italic")}
          disabled={disabled}
          onPressedChange={() => editor.chain().focus().toggleItalic().run()}
        >
          <HugeiconsIcon icon={TextItalicIcon} size={16} />
        </Toggle>
        <Toggle
          size="sm"
          pressed={editor.isActive("bulletList")}
          disabled={disabled}
          onPressedChange={() => editor.chain().focus().toggleBulletList().run()}
        >
          <HugeiconsIcon icon={LeftToRightListBulletIcon} size={16} />
        </Toggle>
      </div>
      <div className="p-3">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
