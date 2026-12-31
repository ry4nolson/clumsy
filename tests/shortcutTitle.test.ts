import { describe, expect, it } from "vitest";
import { withShortcut } from "../src/lib/shortcutTitle";

describe("withShortcut", () => {
  it("names the keys for the platform", () => {
    expect(withShortcut("Zoom out", "zoomOut", true)).toBe("Zoom out (⌘-)");
    expect(withShortcut("Zoom out", "zoomOut", false)).toBe("Zoom out (Ctrl+-)");
    expect(withShortcut("Previous match", "findPrevious", false)).toBe("Previous match (Shift+Ctrl+G)");
  });
});
