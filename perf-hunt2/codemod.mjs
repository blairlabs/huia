import fs from "node:fs";
const files = process.argv.slice(2);
let changed = 0;
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const out = src.replace(/^import \{([^}]*)\} from "effect";$/gms, (m, names) => {
    const parts = names
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const lines = [];
    const types = [];
    for (const p of parts) {
      if (p.startsWith("type ")) {
        types.push(p.slice(5));
        continue;
      }
      const [mod, alias] = p.split(/\s+as\s+/);
      lines.push(`import * as ${alias ?? mod} from "effect/${mod}";`);
    }
    if (types.length) lines.push(`import type { ${types.join(", ")} } from "effect";`);
    return lines.join("\n");
  });
  if (out !== src) {
    fs.writeFileSync(f, out);
    changed++;
  }
}
console.log("changed", changed);
