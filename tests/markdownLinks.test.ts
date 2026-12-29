import { describe, expect, it } from "vitest";
import { anchorIds, classifyHref, isExternalUrl, isLocalImage, localImagePath, opensElsewhere, printedHref } from "../src/lib/markdownLinks";

describe("classifyHref", () => {
  it("scrolls to anchors inside the document", () => {
    expect(classifyHref("#install-pnpm")).toEqual({ kind: "anchor", id: "install-pnpm" });
    expect(classifyHref("#caf%C3%A9")).toEqual({ kind: "anchor", id: "café" });
    expect(classifyHref("#")).toEqual({ kind: "ignored" });
  });

  it("sends web and mail links out", () => {
    expect(classifyHref("https://example.com/a")).toEqual({ kind: "external", url: "https://example.com/a" });
    expect(classifyHref("mailto:a@b.c")).toEqual({ kind: "external", url: "mailto:a@b.c" });
  });

  it("opens linked Markdown and PDF files", () => {
    expect(classifyHref("docs/setup.md")).toEqual({ kind: "file", path: "docs/setup.md", anchor: null });
    expect(classifyHref("../Guide%20One.MD#usage")).toEqual({ kind: "file", path: "../Guide One.MD", anchor: "usage" });
    expect(classifyHref("./spec.pdf?x=1")).toEqual({ kind: "file", path: "./spec.pdf", anchor: null });
  });

  it("ignores everything else", () => {
    for (const href of ["", null, "javascript:alert(1)", "file:///etc/passwd.md", "//evil.example/a.md", "src/main.ts", "data:text/html,x"]) {
      expect(classifyHref(href)).toEqual({ kind: "ignored" });
    }
  });
});

describe("local images", () => {
  it("only resolves relative and absolute file paths", () => {
    expect(isLocalImage("img/a.png")).toBe(true);
    expect(isLocalImage("/Users/me/a.png")).toBe(true);
    expect(isLocalImage("https://shields.io/badge.svg")).toBe(false);
    expect(isLocalImage("data:image/png;base64,AA")).toBe(false);
    expect(isLocalImage("//cdn.example/a.png")).toBe(false);
    expect(isLocalImage("")).toBe(false);
    expect(localImagePath("img/my%20shot.png?raw=1")).toBe("img/my shot.png");
  });
});

describe("network paths", () => {
  it("are never opened or loaded, encoded or not", () => {
    for (const path of ["//server/share/a", "\\\\server\\share\\a", "%5C%5Cserver%5Cshare%5Ca", "/%2Fserver/share/a", "/\\server/share/a"]) {
      expect(classifyHref(`${path}.md`), path).toEqual({ kind: "ignored" });
      expect(isLocalImage(`${path}.png`), path).toBe(false);
    }
  });
});

describe("isExternalUrl", () => {
  it("only lets web and mail links leave the app", () => {
    for (const url of ["https://example.com", "HTTP://example.com", " mailto:a@b.c"]) {
      expect(isExternalUrl(url)).toBe(true);
    }
    for (const url of ["tel:5551234", "ftp://example.com", "file:///etc/hosts", "javascript:alert(1)", "/", "x-apple.systempreferences:"]) {
      expect(isExternalUrl(url)).toBe(false);
    }
  });
});

describe("anchorIds", () => {
  it("looks for the sanitizer's prefixed ids", () => {
    expect(anchorIds("install")).toEqual(["user-content-install"]);
    expect(anchorIds("user-content-install")).toEqual(["user-content-user-content-install", "user-content-install"]);
  });
});

describe("opensElsewhere", () => {
  it("flags links that would hand a scheme to another app", () => {
    for (const href of ["tel:5551234", "sms:1", "facetime:a@b.c", "x-apple.systempreferences:", "file:///etc/hosts"]) {
      expect(opensElsewhere(href)).toBe(true);
    }
    for (const href of ["https://example.com", "mailto:a@b.c", "#top", "notes.md", "/abs/path.pdf", ""]) {
      expect(opensElsewhere(href)).toBe(false);
    }
  });
});

describe("opensElsewhere with characters the URL parser ignores", () => {
  it("still flags the scheme", () => {
    for (const href of ["t\tel:5551234", "s\nms:1", "\u0001tel:5551234", " te\rl:5551234"]) {
      expect(opensElsewhere(href)).toBe(true);
    }
    expect(opensElsewhere("ht\ttps://example.com")).toBe(false);
    expect(opensElsewhere("notes/part 1.md")).toBe(false);
  });
});

describe("printedHref", () => {
  const targets = new Set(["print-user-content-wide-table", "print-user-content-café"]);
  const href = (value: string | null) => printedHref(value, (id) => targets.has(id));

  it("points heading links at the print copy's own ids", () => {
    expect(href("#wide-table")).toBe("#print-user-content-wide-table");
    expect(href("#user-content-wide-table")).toBe("#print-user-content-wide-table");
    expect(href("#caf%C3%A9")).toBe("#print-user-content-caf%C3%A9");
  });

  it("keeps web and mail links and drops the ones a PDF can't follow", () => {
    expect(href("https://example.com/a?b=1#c")).toBe("https://example.com/a?b=1#c");
    expect(href("mailto:a@b.c")).toBe("mailto:a@b.c");
    for (const dead of ["#missing", "#", "other.md", "../plan.pdf#page", "tel:5551234", "", null]) {
      expect(href(dead), String(dead)).toBeNull();
    }
  });
});
