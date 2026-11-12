import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { BoldIcon, ItalicIcon, ListIcon } from "lucide-react";
import { Toggle } from "@/components/ui/toggle";
import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator } from "@/components/ui/toolbar";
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
    <div className="rounded-lg border border-input bg-background not-dark:bg-clip-padding shadow-xs/5 ring-ring/24 transition-shadow focus-within:border-ring focus-within:ring-[3px] dark:bg-input/32">
      <Toolbar
        aria-label="Formatting"
        className="rounded-none rounded-t-[inherit] border-0 border-b bg-transparent"
      >
        <ToolbarGroup>
          <ToolbarButton
            aria-label="Bold"
            disabled={disabled}
            render={
              <Toggle
                size="sm"
                pressed={editor.isActive("bold")}
                onPressedChange={() => editor.chain().focus().toggleBold().run()}
              />
            }
          >
            <BoldIcon />
          </ToolbarButton>
          <ToolbarButton
            aria-label="Italic"
            disabled={disabled}
            render={
              <Toggle
                size="sm"
                pressed={editor.isActive("italic")}
                onPressedChange={() => editor.chain().focus().toggleItalic().run()}
              />
            }
          >
            <ItalicIcon />
          </ToolbarButton>
        </ToolbarGroup>
        <ToolbarSeparator />
        <ToolbarGroup>
          <ToolbarButton
            aria-label="Bulleted list"
            disabled={disabled}
            render={
              <Toggle
                size="sm"
                pressed={editor.isActive("bulletList")}
                onPressedChange={() => editor.chain().focus().toggleBulletList().run()}
              />
            }
          >
            <ListIcon />
          </ToolbarButton>
        </ToolbarGroup>
      </Toolbar>
      <div className="p-3">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
