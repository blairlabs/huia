export function atAppOrigin(request: Request, appUrl: string): Request {
  const url = new URL(request.url);
  const canonical = new URL(`${url.pathname}${url.search}`, appUrl);

  return new Request(canonical, request);
}
