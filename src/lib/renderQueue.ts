export type RenderTask = () => Promise<void>;
export type RenderRequest = { index: number; priority?: number; ready?: () => boolean };
export type RenderQueue = (request: RenderRequest, task: RenderTask) => () => void;

export function createRenderQueue(focus: () => number): RenderQueue {
  const waiting = new Map<RenderTask, RenderRequest>();
  let running = false;
  let scheduled = false;

  const runNext = () => {
    scheduled = false;
    const task = running ? null : nextTask(waiting, focus());
    if (!task) {
      return;
    }
    waiting.delete(task);
    running = true;
    task()
      .catch(() => {})
      .finally(() => {
        running = false;
        runNext();
      });
  };

  return (request, task) => {
    waiting.set(task, request);
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(runNext);
    }
    return () => {
      waiting.delete(task);
    };
  };
}

export function nextTask<T>(waiting: Map<T, RenderRequest>, focus: number) {
  let best: T | null = null;
  let bestRank = [Infinity, Infinity, Infinity];
  for (const [task, { index, priority = 0, ready }] of waiting) {
    const rank = [ready?.() ? 0 : 1, priority, Math.abs(index - focus)];
    const differs = rank.findIndex((value, place) => value !== bestRank[place]);
    if (differs >= 0 && rank[differs] < bestRank[differs]) {
      best = task;
      bestRank = rank;
    }
  }
  return best;
}
