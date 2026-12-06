import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { moveCrop, normalizeCrop, resizeCrop, type CropHandle, type CropRect } from "../lib/cropPlan";

const handles: CropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const NUDGE = 0.002;

type Drag = { kind: "move"; from: { x: number; y: number }; start: CropRect } | { kind: "resize"; handle: CropHandle } | { kind: "draw"; from: { x: number; y: number } };

type CropStageProps = {
  rect: CropRect;
  minSize: { width: number; height: number };
  width: number;
  height: number;
  onChange: (rect: CropRect) => void;
  children: ReactNode;
};

const percent = (value: number) => `${value * 100}%`;

export function CropStage({ rect, minSize, width, height, onChange, children }: CropStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  const pointAt = (event: PointerEvent) => {
    const bounds = stageRef.current!.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target as HTMLElement;
    const handle = target.dataset.handle as CropHandle | undefined;
    const point = pointAt(event);
    drag.current = handle ? { kind: "resize", handle } : target.closest(".crop-box") ? { kind: "move", from: point, start: rect } : { kind: "draw", from: point };
    event.currentTarget.setPointerCapture(event.pointerId);
    stageRef.current?.querySelector<HTMLElement>(".crop-box")?.focus();
    event.preventDefault();
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) {
      return;
    }
    const point = pointAt(event);
    if (current.kind === "move") {
      onChange(moveCrop(current.start, point.x - current.from.x, point.y - current.from.y));
    } else if (current.kind === "resize") {
      onChange(resizeCrop(rect, current.handle, point.x, point.y, minSize.width, minSize.height));
    } else if (Math.abs(point.x - current.from.x) >= minSize.width && Math.abs(point.y - current.from.y) >= minSize.height) {
      onChange(normalizeCrop({ left: current.from.x, top: current.from.y, right: point.x, bottom: point.y }));
    }
  };

  const onPointerUp = () => {
    drag.current = null;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? NUDGE * 10 : NUDGE;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      onChange(moveCrop(rect, move[0], move[1]));
    }
  };

  return (
    <div
      ref={stageRef}
      className="crop-stage"
      style={{ width, height }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {children}
      <div
        className="crop-box"
        tabIndex={0}
        role="group"
        aria-label="Crop area. Drag to move, drag a corner or edge to resize, or use the arrow keys."
        style={{ left: percent(rect.left), top: percent(rect.top), width: percent(rect.right - rect.left), height: percent(rect.bottom - rect.top) }}
        onKeyDown={onKeyDown}
      >
        {handles.map((handle) => (
          <span key={handle} className={`crop-handle crop-handle-${handle}`} data-handle={handle} />
        ))}
      </div>
    </div>
  );
}
