import { describe, expect, it } from "vitest";
import { deviceFrom } from "../src/lib/device";

const macAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";

describe("deviceFrom", () => {
  it("reads a Mac", () => {
    expect(deviceFrom(macAgent)).toBe("mac");
  });

  it("reads Android before anything else in its user agent", () => {
    expect(deviceFrom("Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 Chrome/124.0 Safari/537.36")).toBe("android");
  });

  it("reads a touch-screen Windows machine as Windows", () => {
    expect(deviceFrom("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/124.0")).toBe("windows");
  });

  it("falls back to other", () => {
    expect(deviceFrom("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15")).toBe("other");
  });
});
