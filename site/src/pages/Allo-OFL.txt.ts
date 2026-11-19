import fontLicense from "../../../src/assets/fonts/Allo-OFL.txt?raw";

export function GET() {
  return new Response(fontLicense, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
