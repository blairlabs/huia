import { webkit, chromium } from "playwright-core";
for (const bt of [webkit, chromium]) {
  const b = await bt.launch();
  const p = await b.newPage();
  const r = await p.evaluate(async () => {
    const c = new OffscreenCanvas(960, 540);
    const x = c.getContext("2d");
    x.fillStyle = "#3a7";
    x.fillRect(0, 0, 960, 540);
    for (let i = 0; i < 2000; i++) {
      x.fillStyle = `hsl(${i % 360},60%,50%)`;
      x.fillRect((i * 37) % 960, (i * 91) % 540, 20, 20);
    }
    const bl = await c.convertToBlob({ type: "image/webp", quality: 0.8 });
    return { type: bl.type, size: bl.size, ua: navigator.userAgent };
  });
  console.log(bt.name(), r);
  await b.close();
}
