/// <reference types="node" />
import {
  CLOUDFLARE_IPV4_RANGES,
  CLOUDFLARE_IPV4_RANGES_URL,
  CLOUDFLARE_IPV6_RANGES,
  CLOUDFLARE_IPV6_RANGES_URL,
} from "../shared/cloudflare-ip-ranges.ts";

async function publishedRanges(url: string): Promise<string[]> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });

  if (!response.ok) throw new Error(`${url} answered ${response.status}`);

  const text = await response.text();

  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

let drifted = false;

for (const [url, bundled] of [
  [CLOUDFLARE_IPV4_RANGES_URL, CLOUDFLARE_IPV4_RANGES],
  [CLOUDFLARE_IPV6_RANGES_URL, CLOUDFLARE_IPV6_RANGES],
] as const) {
  const published = await publishedRanges(url);
  const added = published.filter((range) => !bundled.includes(range));
  const removed = bundled.filter((range) => !published.includes(range));

  if (added.length === 0 && removed.length === 0) {
    console.log(`${url} matches shared/cloudflare-ip-ranges.ts.`);
    continue;
  }

  drifted = true;
  console.error(`::error::${url} differs from shared/cloudflare-ip-ranges.ts.`);

  for (const range of added) console.error(`  published, not bundled: ${range}`);

  for (const range of removed) console.error(`  bundled, no longer published: ${range}`);
}

if (drifted) {
  console.error("Update shared/cloudflare-ip-ranges.ts to the published ranges.");
  process.exit(1);
}
