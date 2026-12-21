import { BunFileSystem } from "@effect/platform-bun";
import { Effect, FileSystem, Layer, Path } from "effect";

/** Real `FileSystem` and `Path` services for tests that work in a temporary directory. */
export const filesLayer = Layer.merge(BunFileSystem.layer, Path.layer);

/** Runs `program` on the real file system, rejecting with its failure. */
export function runFiles<A, E>(program: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>) {
  return Effect.runPromise(Effect.provide(program, filesLayer));
}

/** Creates a temporary directory whose name starts with `prefix`. */
export function tempDirectory(prefix: string): Promise<string> {
  return runFiles(FileSystem.FileSystem.use((fs) => fs.makeTempDirectory({ prefix })));
}

/** Deletes everything in `directory`, creating it when it does not exist. */
export function emptyDirectory(directory: string): Promise<void> {
  return runFiles(
    FileSystem.FileSystem.use((fs) =>
      Effect.andThen(
        fs.remove(directory, { recursive: true, force: true }),
        fs.makeDirectory(directory, { recursive: true }),
      ),
    ),
  );
}

/** Writes `text` to `file` with permission bits `mode`. */
export function writeFile(file: string, text: string, mode = 0o600): Promise<void> {
  return runFiles(FileSystem.FileSystem.use((fs) => fs.writeFileString(file, text, { mode })));
}

/** Reads `file` as text. */
export function readFile(file: string): Promise<string> {
  return runFiles(FileSystem.FileSystem.use((fs) => fs.readFileString(file)));
}

/** Returns whether `file` exists. */
export function fileExists(file: string): Promise<boolean> {
  return runFiles(FileSystem.FileSystem.use((fs) => fs.exists(file)));
}

/** Returns the permission bits of `file`. */
export function fileMode(file: string): Promise<number> {
  return runFiles(
    FileSystem.FileSystem.use((fs) => Effect.map(fs.stat(file), ({ mode }) => mode & 0o777)),
  );
}
