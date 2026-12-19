import { Data, Result } from "effect";
import type { Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";
import type { JSONContent } from "@tiptap/react";

/** Expected failure when stored rich text does not fit the editor schema (unknown node or mark types, malformed attributes). */
export class EditorDocumentError extends Data.TaggedError("EditorDocumentError")<{
  readonly operation: "parseEditorDocument";
  readonly reason: "IncompatibleDocument";
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Builds a ProseMirror document from `content`, translating the `RangeError` ProseMirror raises for
 * content outside `schema` while leaving any other error to propagate as a defect.
 *
 * @returns The parsed document, or fails with `EditorDocumentError` when `schema` rejects `content`.
 */
export function parseEditorDocument(
  schema: Pick<Schema, "nodeFromJSON">,
  content: JSONContent,
): Result.Result<ProseMirrorNode, EditorDocumentError> {
  try {
    return Result.succeed(schema.nodeFromJSON(content));
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause;

    return Result.fail(
      new EditorDocumentError({
        operation: "parseEditorDocument",
        reason: "IncompatibleDocument",
        message:
          "The rich text does not fit the editor schema. Normalise the content and load it again.",
        cause,
      }),
    );
  }
}
