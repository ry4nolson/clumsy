import { describe, expect, it, vi } from "vitest";
import { createRenderQueue, nextTask } from "../src/lib/renderQueue";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const reaches = (order: number[], count: number) => vi.waitFor(() => expect(order).toHaveLength(count), 10_000);

describe("nextTask", () => {
  it("picks the task closest to the focus, the earliest on a tie", () => {
    const waiting = new Map([
      ["a", { index: 0 }],
      ["b", { index: 9 }],
      ["c", { index: 11 }],
      ["d", { index: 4 }],
    ]);
    expect(nextTask(waiting, 10)).toBe("b");
    expect(nextTask(waiting, 3)).toBe("d");
    expect(nextTask(new Map(), 3)).toBeNull();
  });

  it("puts pages that only need a copy first, then priority, then distance", () => {
    const waiting = new Map([
      ["far map page already drawn", { index: 40, priority: 1, ready: () => true }],
      ["map page here", { index: 0, priority: 1, ready: () => false }],
      ["thumbnail nearby", { index: 3, priority: 0 }],
    ]);
    const order: string[] = [];
    for (let next = nextTask(waiting, 0); next; next = nextTask(waiting, 0)) {
      order.push(next);
      waiting.delete(next);
    }
    expect(order).toEqual(["far map page already drawn", "thumbnail nearby", "map page here"]);
  });
});

describe("createRenderQueue", () => {
  it("runs one task at a time, nearest to the focus first, even when queued top-down", async () => {
    const order: number[] = [];
    let focus = 5;
    const queue = createRenderQueue(() => focus);
    for (const index of [0, 1, 2, 3, 4, 5, 6, 7]) {
      queue({ index }, async () => {
        order.push(index);
        await settle();
      });
    }
    focus = 1;
    await reaches(order, 8);
    expect(order).toEqual([1, 0, 2, 3, 4, 5, 6, 7]);
  });

  it("reads the focus again before each task", async () => {
    const order: number[] = [];
    let focus = 0;
    const queue = createRenderQueue(() => focus);
    for (const index of [0, 1, 8, 9]) {
      queue({ index }, async () => {
        order.push(index);
        focus = 9;
        await settle();
      });
    }
    await reaches(order, 4);
    expect(order).toEqual([0, 9, 8, 1]);
  });

  it("skips removed tasks and keeps going after a failure", async () => {
    const order: number[] = [];
    const queue = createRenderQueue(() => 0);
    queue({ index: 0 }, async () => {
      order.push(0);
      throw new Error("render failed");
    });
    const remove = queue({ index: 1 }, async () => {
      order.push(1);
    });
    queue({ index: 2 }, async () => {
      order.push(2);
    });
    remove();
    await reaches(order, 2);
    expect(order).toEqual([0, 2]);
  });
});
