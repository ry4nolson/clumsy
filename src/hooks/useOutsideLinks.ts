import { useEffect, type RefObject } from "react";
import { isExternalUrl } from "../lib/markdownLinks";

export function useOutsideLinks(containerRef: RefObject<HTMLElement | null>, onOpenUrl: (url: string) => void) {
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const outsideHref = (event: MouseEvent) => {
      const href = (event.target as HTMLElement).closest("a[href]")?.getAttribute("href");
      return href && !href.startsWith("#") ? href : null;
    };
    const onClick = (event: MouseEvent) => {
      const href = outsideHref(event);
      if (href) {
        event.preventDefault();
        event.stopPropagation();
        if (event.type === "click" && isExternalUrl(href)) {
          onOpenUrl(href);
        }
      }
    };
    container.addEventListener("click", onClick, true);
    container.addEventListener("auxclick", onClick, true);
    return () => {
      container.removeEventListener("click", onClick, true);
      container.removeEventListener("auxclick", onClick, true);
    };
  }, [containerRef, onOpenUrl]);
}
