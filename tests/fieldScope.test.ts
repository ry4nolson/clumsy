import { describe, expect, it } from "vitest";
import { scopedFields, scopedRadio, scopeFieldLookups, scopeOf } from "../src/lib/fieldScope";

describe("form fields of several open documents", () => {
  it("gives each document its own radio groups", () => {
    const [first, second] = [{}, {}];
    const radio = { radioButton: true, fieldName: "Rating" };
    const names = [first, second].map((owner) => scopedRadio(radio, scopeOf(owner)).fieldName);
    expect(names[0]).not.toBe(names[1]);
    expect(scopeOf(first)).toBe(scopeOf(first));
    expect(scopedRadio({ radioButton: false, fieldName: "Name" }, scopeOf(first)).fieldName).toBe("Name");
  });

  it("still finds a field's widgets by the group's name", () => {
    const fields = scopedFields(new Map([["Rating", ["7R", "8R"]]]));
    expect(fields.get(`Rating${scopeOf({})}`)).toEqual(["7R", "8R"]);
    expect(fields.get("Rating")).toEqual(["7R", "8R"]);
    expect(scopedFields(null)).toBeNull();
  });

  it("looks for a field only in the viewer whose event is running", () => {
    const viewer = { querySelector: (selector: string) => `inside ${selector}` };
    const page = { querySelector: (selector: string) => `anywhere ${selector}` } as unknown as Document;
    let target: unknown = { closest: () => viewer };
    scopeFieldLookups(page, () => target as EventTarget);
    expect(page.querySelector('[data-element-id="7R"]')).toBe('inside [data-element-id="7R"]');
    expect(page.querySelector(".app")).toBe("anywhere .app");
    target = { closest: () => null };
    expect(page.querySelector('[data-element-id="7R"]')).toBe('anywhere [data-element-id="7R"]');
    target = null;
    expect(page.querySelector('[data-element-id="7R"]')).toBe('anywhere [data-element-id="7R"]');
  });
});
