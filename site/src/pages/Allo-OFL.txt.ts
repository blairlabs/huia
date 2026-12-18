import fontLicense from "../../../src/assets/fonts/Allo-OFL.txt?raw";

/** Serve the bundled Allo font SIL Open Font License (`Allo-OFL.txt`) as UTF-8 plain text. */
export function GET() {
  return new Response(fontLicense, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
