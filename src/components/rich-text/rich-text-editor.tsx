import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import type { Editor, JSONContent } from "@tiptap/react";
import {
  BoldIcon,
  Heading2Icon,
  Heading3Icon,
  ItalicIcon,
  Link2Icon,
  ListIcon,
  ListOrderedIcon,
} from "lucide-react";
import { z } from "zod";
import { InlineFieldError } from "@/components/forms/field-errors";
import { Row, Stack } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import { Toggle } from "@/components/ui/toggle";
import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator } from "@/components/ui/toolbar";
import {
  prepareEditorContent,
  richTextContentClass,
} from "@/components/rich-text/rich-text-content";
import { richTextExtensions, richTextSchema } from "@/components/rich-text/rich-text-schema";
import { useTiptapContentSync } from "@/components/rich-text/use-tiptap-content-sync";
import { cn } from "@/lib/utils";
import { safeAbsoluteLinkHref } from "@/shared/rich-text-links";

const proseClass = cn("max-w-none text-sm focus:outline-none min-h-40", richTextContentClass);
const linkHrefSchema = z.string();

/** Imperative handle exposed via `RichTextEditor`'s `ref` for inserting text at the current selection. */
export type RichTextEditorHandle = {
  insertText: (text: string) => void;
};

function insertTokenWithSpacing(editor: Editor, token: string) {
  const { from, to } = editor.state.selection;
  const charBefore = from > 1 ? editor.state.doc.textBetween(from - 1, from, "\n") : "";

  const charAfter =
    to < editor.state.doc.content.size ? editor.state.doc.textBetween(to, to + 1, "\n") : "";

  const leadingSpace = charBefore.length > 0 && !/\s/.test(charBefore) ? " " : "";
  const trailingSpace = charAfter.length > 0 && !/\s/.test(charAfter) ? " " : "";

  editor.chain().focus().insertContent(`${leadingSpace}${token}${trailingSpace}`).run();
}

function currentLinkHref(editor: Editor): string {
  const parsed = linkHrefSchema.safeParse(editor.getAttributes("link").href);

  return parsed.success ? parsed.data : "";
}

function LinkToolbarControl({
  editor,
  isActive,
  disabled,
}: {
  editor: Editor;
  isActive: boolean;
  disabled: boolean;
}) {
  const inputId = useId();
  const errorId = useId();
  const returnFocusToEditorRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setUrl(currentLinkHref(editor));
      setError(null);
    }

    setOpen(nextOpen);
  }

  function applyLink() {
    const trimmed = url.trim();

    if (!trimmed) {
      if (isActive) editor.chain().focus().extendMarkRange("link").unsetLink().run();
      returnFocusToEditorRef.current = true;
      setOpen(false);

      return;
    }

    const href = safeAbsoluteLinkHref(trimmed);

    if (!href) {
      setError("Enter an http://, https://, or mailto: link");

      return;
    }

    if (editor.isActive("link")) {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    } else if (editor.state.selection.empty) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: href,
          marks: [{ type: "link", attrs: { href } }],
        })
        .run();
    } else {
      editor.chain().focus().setLink({ href }).run();
    }

    setError(null);
    returnFocusToEditorRef.current = true;
    setOpen(false);
  }

  function removeLink() {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    setError(null);
    returnFocusToEditorRef.current = true;
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <ToolbarButton
        disabled={disabled}
        render={
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant={isActive ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="Link"
                aria-pressed={isActive}
              />
            }
          />
        }
      >
        <Link2Icon />
      </ToolbarButton>
      <PopoverPopup
        align="start"
        className="w-80"
        finalFocus={() => {
          if (returnFocusToEditorRef.current) {
            returnFocusToEditorRef.current = false;

            return editor.view.dom;
          }

          return true;
        }}
      >
        <Stack gap={3}>
          <Stack gap={1}>
            <Label htmlFor={inputId}>Link URL</Label>
            <Input
              id={inputId}
              type="text"
              inputMode="url"
              placeholder="https://example.com"
              value={url}
              aria-invalid={error !== null || undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(e) => {
                setUrl(e.target.value);

                if (error) setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyLink();
                }
              }}
            />
            <InlineFieldError id={errorId} message={error ?? undefined} />
          </Stack>
          <Row gap={2} className="justify-end">
            {isActive ? (
              <Button type="button" variant="ghost" size="sm" onClick={removeLink}>
                Remove
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={applyLink}>
              Apply
            </Button>
          </Row>
        </Stack>
      </PopoverPopup>
    </Popover>
  );
}

function buildEditorAttributes(opts: {
  id?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  invalid: boolean;
  required: boolean;
}) {
  const entries: [string, string][] = [["class", proseClass]];

  if (opts.id) entries.push(["id", opts.id]);

  if (opts.ariaLabelledBy) entries.push(["aria-labelledby", opts.ariaLabelledBy]);

  if (opts.ariaDescribedBy) entries.push(["aria-describedby", opts.ariaDescribedBy]);

  if (opts.invalid) entries.push(["aria-invalid", "true"]);

  if (opts.required) entries.push(["aria-required", "true"]);

  return Object.fromEntries(entries);
}

/** Controlled Tiptap rich-text editor supporting bold, italic, h2/h3 headings, bullet/ordered lists, validated `http://`/`https://`/`mailto:` links, and imperative token insertion with surrounding spacing. */
export function RichTextEditor({
  ref,
  value,
  onChange,
  onBlur,
  disabled = false,
  invalid = false,
  required = false,
  id,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  toolbarEnd,
}: {
  ref?: Ref<RichTextEditorHandle>;
  value?: JSONContent;
  onChange: (json: JSONContent) => void;
  onBlur?: () => void;
  disabled?: boolean;
  invalid?: boolean;
  required?: boolean;
  id?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  toolbarEnd?: ReactNode;
}) {
  const [initialContent] = useState(() => prepareEditorContent(richTextSchema, value));
  const lastEmittedRef = useRef<JSONContent | undefined>(undefined);

  const editor = useEditor({
    extensions: richTextExtensions,
    content: initialContent ?? "",
    editable: !disabled,
    editorProps: {
      attributes: buildEditorAttributes({ id, ariaLabelledBy, ariaDescribedBy, invalid, required }),
    },
    onUpdate: ({ editor: e }) => {
      const next = e.getJSON();
      lastEmittedRef.current = next;
      onChange(next);
    },
    onBlur: () => onBlur?.(),
    immediatelyRender: false,
  });

  useImperativeHandle(
    ref,
    () => ({
      insertText: (token) => {
        if (editor) insertTokenWithSpacing(editor, token);
      },
    }),
    [editor],
  );

  const handleExternalSync = useCallback(() => {
    lastEmittedRef.current = undefined;
  }, []);

  useTiptapContentSync(editor, value, {
    emitUpdate: false,
    lastEmittedRef,
    prepare: prepareEditorContent,
    onExternalSync: handleExternalSync,
  });

  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [disabled, editor]);

  useEffect(() => {
    editor?.setOptions({
      editorProps: {
        attributes: buildEditorAttributes({
          id,
          ariaLabelledBy,
          ariaDescribedBy,
          invalid,
          required,
        }),
      },
    });
  }, [ariaDescribedBy, ariaLabelledBy, editor, id, invalid, required]);

  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e?.isActive("bold") ?? false,
      italic: e?.isActive("italic") ?? false,
      heading2: e?.isActive("heading", { level: 2 }) ?? false,
      heading3: e?.isActive("heading", { level: 3 }) ?? false,
      bulletList: e?.isActive("bulletList") ?? false,
      orderedList: e?.isActive("orderedList") ?? false,
      link: e?.isActive("link") ?? false,
    }),
  });

  if (!editor || !active) return null;

  return (
    <div
      className={cn(
        "w-full rounded-lg border border-input bg-background not-dark:bg-clip-padding shadow-xs/5 ring-ring/24 transition-shadow focus-within:border-ring focus-within:ring-[3px] dark:bg-input/32",
        invalid && "border-destructive/64 ring-destructive/16 focus-within:border-destructive",
      )}
    >
      <Toolbar
        aria-label="Formatting"
        className="flex-wrap rounded-none rounded-t-[inherit] border-0 border-b bg-transparent"
      >
        <ToolbarGroup>
          <ToolbarButton
            aria-label="Bold"
            disabled={disabled}
            render={
              <Toggle
                size="sm"
                pressed={active.bold}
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
                pressed={active.italic}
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
            aria-label="Heading 2"
            disabled={disabled}
            render={
              <Toggle
                size="sm"
                pressed={active.heading2}
                onPressedChange={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
              />
            }
          >
            <Heading2Icon />
          </ToolbarButton>
          <ToolbarButton
            aria-label="Heading 3"
            disabled={disabled}
            render={
              <Toggle
                size="sm"
                pressed={active.heading3}
                onPressedChange={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
              />
            }
          >
            <Heading3Icon />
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
                pressed={active.bulletList}
                onPressedChange={() => editor.chain().focus().toggleBulletList().run()}
              />
            }
          >
            <ListIcon />
          </ToolbarButton>
          <ToolbarButton
            aria-label="Numbered list"
            disabled={disabled}
            render={
              <Toggle
                size="sm"
                pressed={active.orderedList}
                onPressedChange={() => editor.chain().focus().toggleOrderedList().run()}
              />
            }
          >
            <ListOrderedIcon />
          </ToolbarButton>
        </ToolbarGroup>
        <ToolbarSeparator />
        <ToolbarGroup>
          <LinkToolbarControl editor={editor} isActive={active.link} disabled={disabled} />
        </ToolbarGroup>
        {toolbarEnd ? (
          <Row gap={0} className="ms-auto">
            {toolbarEnd}
          </Row>
        ) : null}
      </Toolbar>
      <div className="p-3">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
