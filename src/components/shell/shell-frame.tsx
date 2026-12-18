/** Non-interactive, `aria-hidden` structural skeleton matching the dashboard sidebar and main content frame. */
export function ShellFrame() {
  return (
    <div aria-hidden="true" className="flex min-h-svh w-full bg-sidebar">
      <div className="hidden w-60 shrink-0 md:block" />
      <div className="flex flex-1 flex-col bg-background md:m-2 md:ms-0 md:rounded-xl md:border md:border-border/80 md:shadow-sm/5" />
    </div>
  );
}
