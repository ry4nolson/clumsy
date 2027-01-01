import { describe, expect, it, vi } from "vitest";
import { restAfter } from "../src/lib/pagePreviews";

vi.mock("../src/lib/imageRestore", () => ({}));

describe("restAfter", () => {
  it("rests only after slow pages, and never for more than a second", () => {
    expect([20, 99, 400, 5000].map(restAfter)).toEqual([0, 0, 400, 1000]);
  });
});
