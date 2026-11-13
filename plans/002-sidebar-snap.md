# 002 — Stop the sidebar animating on Cmd/Ctrl+B and on nav expand

- **Status**: DONE
- **Commit**: c28c642
- **Severity**: HIGH
- **Category**: Purpose & frequency / Performance
- **Estimated scope**: 2 files, class-string edits only

## Problem

The desktop sidebar collapses and expands with a 200ms **linear** animation of `width` and `left`. It's toggled by a keyboard shortcut (`SIDEBAR_KEYBOARD_SHORTCUT = "b"` with Cmd/Ctrl, `src/components/ui/sidebar.tsx:27`, handled at `:118`). Keyboard-triggered, high-frequency actions must not animate. Animating the gap div's `width` also reflows the whole dashboard (`SidebarInset`, data tables) on every frame for 200ms.

```tsx
// src/components/ui/sidebar.tsx:228 — current (sidebar-gap div)
"relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear",
// src/components/ui/sidebar.tsx:239 — current (sidebar-container div)
"fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) transition-[left,right,width] duration-200 ease-linear md:flex",
```

The same file carries dead or unjustified transitions:

```tsx
// src/components/ui/sidebar.tsx:34 — sidebarMenuButtonVariants base (only matters in collapsible="icon", which the app doesn't use)
"... outline-hidden ring-sidebar-ring transition-[width,height,padding] hover:bg-sidebar-accent ...";
// src/components/ui/sidebar.tsx:299 — SidebarRail
"absolute inset-y-0 z-20 hidden w-4 -translate-x-1/2 transition-all ease-linear after:absolute ...";
// src/components/ui/sidebar.tsx:417 — SidebarGroupLabel (icon mode only)
"... outline-hidden ring-sidebar-ring transition-[margin,opacity] duration-200 ease-linear focus-visible:ring-2 ...";
```

The sidebar nav chevron rotates over 150ms while the sub-list it controls appears instantly, so only the chevron moves. It fires on every expand (mouse or Enter):

```tsx
// src/components/shell/nav-menu.tsx:33-36 — current
className={cn(
  "ml-auto text-muted-foreground transition-transform",
  open && "rotate-90",
)}
```

## Target

- Sidebar collapse/expand snaps instantly (no transition on gap or container).
- The rail transitions only its colours: `transition-colors`.
- Menu button and group label have no layout-property transitions. The menu button keeps hover colour feedback through `transition-colors`.
- The chevron snaps to `rotate-90` with no transition.

## Repo conventions to follow

- Class strings use `cn(...)` with one concern per string. Keep that shape; only remove or replace tokens.
- Exemplar of colour-only hover feedback: `transition-colors` on list rows, e.g. `src/components/public/event-list-row.tsx`.

## Steps

1. `src/components/ui/sidebar.tsx:228`: remove `transition-[width] duration-200 ease-linear`. Result:
   `"relative w-(--sidebar-width) bg-transparent",`
2. `src/components/ui/sidebar.tsx:239`: remove `transition-[left,right,width] duration-200 ease-linear`. Result:
   `"fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) md:flex",`
3. `src/components/ui/sidebar.tsx:34`: replace `transition-[width,height,padding]` with `transition-colors`.
4. `src/components/ui/sidebar.tsx:299`: replace `transition-all ease-linear` with `transition-colors`.
5. `src/components/ui/sidebar.tsx:417`: remove `transition-[margin,opacity] duration-200 ease-linear` (leave the rest of the string unchanged).
6. `src/components/shell/nav-menu.tsx:34`: change `"ml-auto text-muted-foreground transition-transform",` to `"ml-auto text-muted-foreground",`.

## Boundaries

- Do NOT touch the mobile sidebar (it renders through `Sheet`; plan 003 covers it).
- Do NOT touch `transition-transform` on other sidebar parts (e.g. around `sidebar.tsx:439`, `:534`) unless they are on lines listed above.
- Do NOT change the keyboard shortcut or any behaviour.
- If any quoted line doesn't match (drift since c28c642), STOP and report.

## Verification

- **Mechanical**: `pnpm check:changed` passes. `grep -n "ease-linear" src/components/ui/sidebar.tsx` returns nothing.
- **Feel check**: on desktop width, press Cmd/Ctrl+B repeatedly. The sidebar appears and disappears in one frame, and the content area re-lays out once, not over 200ms. Click the rail; same result. Expand a nav group (e.g. an event's sub-pages): the chevron and sub-list change together, in the same frame.
- **Done when**: no `width`/`left`/`margin`/`padding` transitions remain in `sidebar.tsx`, and the chevron in `nav-menu.tsx` has no transition class.
