import { webkit, chromium } from "playwright-core";
import fs from "node:fs";
const b64 = fs.readFileSync("/tmp/a025img/photo.jpg").toString("base64");
for (const bt of [webkit, chromium]) {
  const b = await bt.launch();
  const p = await b.newPage();
  const r = await p.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
    const out = [];
    for (const w of [480, 960, 1440]) {
      const h = Math.round((bmp.height * w) / bmp.width);
      const c = new OffscreenCanvas(w, h);
      c.getContext("2d").drawImage(bmp, 0, 0, w, h);
      for (const type of ["image/webp", "image/jpeg"]) {
        const bl = await c.convertToBlob({ type, quality: 0.8 });
        out.push(`${w} ${type}->${bl.type} ${bl.size}`);
      }
    }
    return out;
  }, b64);
  console.log(bt.name(), r);
  await b.close();
}
