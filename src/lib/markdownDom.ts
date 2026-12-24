import DOMPurify from "dompurify";
import { clearHighlights } from "./domFind";
import { isLocalImage, opensElsewhere, printedHref, printedId } from "./markdownLinks";
import { lineAtOffset, offsetForLine, type LineBlock } from "./markdownScroll";

const purifier = DOMPurify();

purifier.addHook("afterSanitizeAttributes", (node) => {
  if (node instanceof HTMLImageElement || node instanceof HTMLSourceElement) {
    const srcset = node.getAttribute("srcset");
    if (srcset && !srcset.split(",").every((entry) => /^\s*https:/i.test(entry))) {
      node.removeAttribute("srcset");
    }
  }
  if (node instanceof HTMLImageElement) {
    const src = node.getAttribute("src");
    if (isLocalImage(src)) {
      node.setAttribute("data-local-src", src!);
      node.removeAttribute("src");
    }
    node.setAttribute("loading", "lazy");
  }
  if (node instanceof HTMLAnchorElement) {
    node.removeAttribute("target");
    if (opensElsewhere(node.getAttribute("href") ?? "")) {
      node.removeAttribute("href");
    }
  } else {
    node.removeAttribute("href");
    node.removeAttribute("xlink:href");
  }
});

export function sanitizeMarkdownHtml(html: string) {
  return purifier.sanitize(html, {
    FORBID_TAGS: ["style", "link", "meta", "base", "form", "button", "select", "textarea", "iframe", "object", "embed", "dialog", "map", "area"],
    FORBID_ATTR: ["autofocus", "popover", "popovertarget", "popovertargetaction", "commandfor", "command"],
    SANITIZE_NAMED_PROPS: true,
  });
}

export function measureBlocks(container: HTMLElement, content: HTMLElement): LineBlock[] {
  const origin = container.getBoundingClientRect().top - container.scrollTop;
  const blocks: LineBlock[] = [];
  content.querySelectorAll<HTMLElement>("[data-line]").forEach((element) => {
    const rect = element.getBoundingClientRect();
    if (!rect.height) {
      return;
    }
    blocks.push({
      start: Number(element.dataset.line),
      end: Number(element.dataset.lineEnd),
      top: rect.top - origin,
      bottom: rect.bottom - origin,
    });
  });
  return blocks;
}

export const renderedLineAtTop = (container: HTMLElement, content: HTMLElement) => lineAtOffset(measureBlocks(container, content), container.scrollTop);

export const renderedOffsetOf = (container: HTMLElement, content: HTMLElement, line: number) => offsetForLine(measureBlocks(container, content), line);

export function offsetWithin(container: HTMLElement, element: Element) {
  return element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
}

type ImageLoader = (root: HTMLElement) => Promise<unknown>;

function relinkForPrint(article: HTMLElement) {
  const targets = new Set<string>();
  article.querySelectorAll("[id], [name]").forEach((element) => {
    for (const attribute of ["id", "name"]) {
      const value = element.getAttribute(attribute);
      if (value) {
        element.setAttribute(attribute, printedId(value));
        targets.add(printedId(value));
      }
    }
  });
  article.querySelectorAll("a[href]").forEach((link) => {
    const href = printedHref(link.getAttribute("href"), (id) => targets.has(id));
    if (href) {
      link.setAttribute("href", href);
    } else {
      link.removeAttribute("href");
    }
  });
}

async function readyForPrint(article: HTMLElement, loadImages: ImageLoader) {
  clearHighlights(article);
  relinkForPrint(article);
  await loadImages(article);
  article.querySelectorAll("img").forEach((image) => {
    image.loading = "eager";
  });
  return article;
}

export function printableArticle(html: string, loadImages: ImageLoader) {
  const article = document.createElement("article");
  article.className = "markdown-body";
  article.innerHTML = sanitizeMarkdownHtml(html);
  return readyForPrint(article, loadImages);
}

export function printCopy(article: HTMLElement, loadImages: ImageLoader) {
  return readyForPrint(article.cloneNode(true) as HTMLElement, loadImages);
}
