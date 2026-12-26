import path from "node:path";
import type { Plugin, Rollup } from "vite";

const MODULE_ID = "virtual:client-chunk-preloads";
const RESOLVED_ID = `\0${MODULE_ID}`;

function isChunk(entry: Rollup.OutputChunk | Rollup.OutputAsset): entry is Rollup.OutputChunk {
  return entry.type === "chunk";
}

/** Every chunk a client chunk needs before it runs: the chunk and its static imports, transitively. */
function staticClosure(bundle: Rollup.OutputBundle, fileName: string): string[] {
  const seen = new Set<string>();
  const pending = [fileName];

  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const chunk = bundle[next];

    if (seen.has(next) || chunk === undefined || !isChunk(chunk)) continue;

    seen.add(next);
    pending.push(...chunk.imports);
  }

  return [...seen];
}

/**
 * Lets the server render emit `<link rel="modulepreload">` for code that the client loads with
 * `import()`. The client build records, for each named source module, the URLs of its chunk and
 * the chunks it imports; the server build reads them from `virtual:client-chunk-preloads`, which
 * exports `clientChunkPreloads: Record<name, string[]>`. In dev and in the client build the record is
 * empty, so callers must treat a missing name as "nothing to preload".
 *
 * TanStack Start builds the client before the server, as its own start manifest relies on.
 */
export function clientChunkPreloads(modules: Record<string, string>): Plugin[] {
  let preloads: Record<string, string[]> = {};
  let root = process.cwd();
  let base = "/";

  return [
    {
      name: "huia:client-chunk-preloads-capture",
      apply: "build",
      applyToEnvironment: (environment) => environment.name === "client",
      configResolved(config) {
        root = config.root;
        base = config.base;
      },
      generateBundle(_options, bundle) {
        const chunks = Object.values(bundle).filter(isChunk);

        preloads = Object.fromEntries(
          Object.entries(modules).map(([name, source]) => {
            const id = path.resolve(root, source);
            const chunk = chunks.find((candidate) => candidate.moduleIds.includes(id));

            if (!chunk)
              this.error(`client-chunk-preloads: no client chunk contains ${source}`);

            return [name, staticClosure(bundle, chunk.fileName).map((file) => `${base}${file}`)];
          }),
        );
      },
    },
    {
      name: "huia:client-chunk-preloads-module",
      enforce: "pre",
      resolveId: (id) => (id === MODULE_ID ? RESOLVED_ID : undefined),
      load(id) {
        if (id !== RESOLVED_ID) return;

        const record = this.environment.name === "client" ? {} : preloads;

        return `export const clientChunkPreloads = ${JSON.stringify(record)};`;
      },
    },
  ];
}
