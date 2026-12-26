import fs from "node:fs";
import path from "node:path";
const root = process.argv[2];
function closure(entry) {
  const seen = new Map();
  const stack = [path.resolve(root, entry)];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    const src = fs.readFileSync(f, "utf8");
    seen.set(f, src.length);
    for (const m of src.matchAll(/(?:import|export)\s*(?:[^'"]*?from\s*)?["'](\.[^"']+)["']/g))
      stack.push(path.resolve(path.dirname(f), m[1]));
  }
  return seen;
}
for (const e of process.argv.slice(3)) {
  const s = closure(e);
  let t = 0;
  for (const v of s.values()) t += v;
  const top = [...s]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([f, n]) => `${path.relative(root, f)}:${(n / 1024).toFixed(0)}K`);
  console.log(e, "files", s.size, "KB", (t / 1024).toFixed(0), top.join(" "));
}
