import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { shouldNeverHappen } from "@/shared/defects";

/** Container that observes its content's border-box height and transitions CSS height changes smoothly (disabled under reduced motion). */
export function AnimatedHeight({ children }: { children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const content = contentRef.current;

    if (!content) return;

    const observer = new ResizeObserver(([entry]) => {
      setHeight(
        entry?.borderBoxSize[0]?.blockSize ??
          shouldNeverHappen("Expected ResizeObserver to report a border box"),
      );
    });

    observer.observe(content);

    return () => observer.disconnect();
  }, []);

  return (
    <div
      className="-m-1 overflow-hidden p-1 transition-[height] duration-200 ease-out motion-reduce:transition-none"
      style={height === null ? undefined : { height: `calc(${height}px + var(--spacing) * 2)` }}
    >
      <div ref={contentRef}>{children}</div>
    </div>
  );
}
