import { describe, expect, it } from "vitest";
import { parkAnchors } from "../src/lib/markdownPrint";

function fakeLink(href: string) {
  const attributes = new Map([["href", href]]);
  return {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
  };
}

const hrefs = (links: ReturnType<typeof fakeLink>[]) => links.map((link) => link.getAttribute("href"));

describe("parkAnchors", () => {
  it("points links nowhere while a document prints, then puts them back", () => {
    const links = [fakeLink("#section-1"), fakeLink("#caf%C3%A9"), fakeLink("#")];
    const restore = parkAnchors(links);
    expect(hrefs(links)).toEqual(["#", "#", "#"]);
    restore();
    expect(hrefs(links)).toEqual(["#section-1", "#caf%C3%A9", "#"]);
  });

  it("leaves a link alone when something else changed it in the meantime", () => {
    const link = fakeLink("#old");
    const restore = parkAnchors([link]);
    link.setAttribute("href", "#new");
    restore();
    expect(link.getAttribute("href")).toBe("#new");
  });
});
