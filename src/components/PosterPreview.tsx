import type { CSSProperties, RefObject } from "react";
import { posterTiles, type PosterPlan } from "../lib/posterPlan";

type PosterPreviewProps = {
  plan: PosterPlan | undefined;
  skipped: Set<number>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onToggle: (index: number) => void;
};

const PREVIEW = { width: 440, height: 300 };

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

const NUMBERED_CELL = 18;

export function PosterPreview({ plan, skipped, canvasRef, onToggle }: PosterPreviewProps) {
  const fitted = plan ? Math.min(PREVIEW.width / plan.grid.width, PREVIEW.height / plan.grid.height) : 1;
  const place = ({ left, top, width, height }: { left: number; top: number; width: number; height: number }): CSSProperties | undefined =>
    plan && { left: percent(left, plan.grid.width), top: percent(top, plan.grid.height), width: percent(width, plan.grid.width), height: percent(height, plan.grid.height) };
  const numbered = !!plan && Math.min(plan.step.width, plan.step.height) * fitted >= NUMBERED_CELL;
  const inner = (count: number) => Array.from({ length: count - 1 }, (_, index) => index + 1);

  return (
    <div className="poster-preview">
      <div className="poster-stage" style={plan && { width: plan.grid.width * fitted, height: plan.grid.height * fitted }}>
        <canvas
          ref={canvasRef}
          className="poster-canvas"
          style={plan && place({ left: plan.offset.x, top: plan.grid.height - plan.poster.height - plan.offset.y, ...plan.poster })}
        />
        {plan && plan.overlap > 0 && (
          <>
            {inner(plan.columns).map((column) => (
              <span key={`c${column}`} className="poster-overlap" style={place({ left: column * plan.step.width, top: 0, width: plan.overlap, height: plan.grid.height })} />
            ))}
            {inner(plan.rows).map((row) => (
              <span key={`r${row}`} className="poster-overlap" style={place({ left: 0, top: row * plan.step.height, width: plan.grid.width, height: plan.overlap })} />
            ))}
          </>
        )}
        {plan &&
          posterTiles(plan).map(({ index, row, column }) => {
            const out = skipped.has(index);
            const name = `Sheet ${index + 1}, row ${row + 1}, column ${column + 1}`;
            return (
              <button
                key={index}
                type="button"
                className="poster-sheet"
                aria-pressed={!out}
                aria-label={name}
                title={`${name}. ${out ? "Click to print it" : "Click to leave it out"}`}
                style={place({
                  left: column * plan.step.width,
                  top: row * plan.step.height,
                  width: plan.step.width + (column === plan.columns - 1 ? plan.overlap : 0),
                  height: plan.step.height + (row === plan.rows - 1 ? plan.overlap : 0),
                })}
                onClick={() => onToggle(index)}
              >
                {numbered && <span className="poster-number">{index + 1}</span>}
              </button>
            );
          })}
      </div>
    </div>
  );
}
