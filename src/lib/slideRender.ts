export type Size = { width: number; height: number };

export type Fit = { left: number; top: number; width: number; height: number; pixelWidth: number; pixelHeight: number; scale: number };

const MAX_SIDE = 16384;
const MAX_PIXELS = 2 ** 25;

export function fitSlide(page: Size, box: Size, ratio = 1): Fit | null {
  if (!(page.width > 0 && page.height > 0 && box.width > 0 && box.height > 0)) {
    return null;
  }
  const fill = Math.min(box.width / page.width, box.height / page.height);
  const width = page.width * fill;
  const height = page.height * fill;
  const density = Math.min(ratio, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / (width * height)));
  const pixelWidth = Math.max(1, Math.round(width * density));
  const pixelHeight = Math.max(1, Math.round(height * density));
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height, pixelWidth, pixelHeight, scale: pixelWidth / page.width };
}

export function windowedSize(page: Size, display: Size, share = 0.7, widest = 1280): Size {
  const fit = fitSlide(page, { width: Math.min(display.width * share, widest), height: display.height * share });
  return fit ? { width: Math.round(fit.width), height: Math.round(fit.height) } : { width: 960, height: 540 };
}

export function wantedSlides(current: number, count: number, ahead = 2, behind = 1) {
  const wanted = [current];
  for (let step = 1; step <= ahead; step++) {
    wanted.push(current + step);
  }
  for (let step = 1; step <= behind; step++) {
    wanted.push(current - step);
  }
  return wanted.filter((index) => index >= 0 && index < count);
}

type Entry<T> = { controller: AbortController; state: "queued" | "drawing" | "ready"; item?: T; waiters: Array<(item: T | null) => void> };

export type SlideCache<T> = {
  show(current: number, count: number): void;
  ready(index: number): T | null;
  whenReady(index: number): Promise<T | null>;
  held(): number[];
  clear(): void;
};

export function createSlideCache<T>(draw: (index: number, signal: AbortSignal) => Promise<T>, release: (item: T) => void, ahead = 2, behind = 1): SlideCache<T> {
  const entries = new Map<number, Entry<T>>();
  let order: number[] = [];

  const drop = (index: number) => {
    const entry = entries.get(index);
    if (!entry) {
      return;
    }
    entries.delete(index);
    if (entry.item !== undefined) {
      release(entry.item);
    } else {
      entry.controller.abort();
    }
    entry.waiters.forEach((resolve) => resolve(null));
  };

  const pump = () => {
    if ([...entries.values()].some((entry) => entry.state === "drawing")) {
      return;
    }
    const index = order.find((candidate) => entries.get(candidate)?.state === "queued");
    const entry = index === undefined ? undefined : entries.get(index);
    if (index === undefined || !entry) {
      return;
    }
    entry.state = "drawing";
    draw(index, entry.controller.signal).then(
      (item) => {
        if (entries.get(index) !== entry) {
          release(item);
        } else {
          entry.state = "ready";
          entry.item = item;
          entry.waiters.splice(0).forEach((resolve) => resolve(item));
        }
        pump();
      },
      () => {
        if (entries.get(index) === entry) {
          entries.delete(index);
          entry.waiters.forEach((resolve) => resolve(null));
        }
        pump();
      },
    );
  };

  return {
    show(current, count) {
      order = wantedSlides(current, count, ahead, behind);
      for (const index of [...entries.keys()]) {
        if (!order.includes(index)) {
          drop(index);
        }
      }
      for (const index of order) {
        if (!entries.has(index)) {
          entries.set(index, { controller: new AbortController(), state: "queued", waiters: [] });
        }
      }
      const busy = [...entries].find(([, entry]) => entry.state === "drawing");
      if (busy && busy[0] !== current && entries.get(current)?.state === "queued") {
        busy[1].controller.abort();
        entries.set(busy[0], { controller: new AbortController(), state: "queued", waiters: busy[1].waiters });
      }
      pump();
    },
    ready: (index) => entries.get(index)?.item ?? null,
    whenReady(index) {
      const entry = entries.get(index);
      if (!entry) {
        return Promise.resolve(null);
      }
      return entry.item !== undefined ? Promise.resolve(entry.item) : new Promise((resolve) => entry.waiters.push(resolve));
    },
    held: () => [...entries.keys()].sort((a, b) => a - b),
    clear() {
      order = [];
      [...entries.keys()].forEach(drop);
    },
  };
}
