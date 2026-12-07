import type { ReactNode } from "react";
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround } from "lucide-react";
import { arrangeMinimum, type Arrangement } from "../lib/markupArrange";
import { IconButton } from "./IconButton";
import "./Arrange.css";

const choices: Array<{ arrangement: Arrangement; title: string; icon: ReactNode }> = [
  { arrangement: "left", title: "Align left", icon: <AlignStartVertical size={18} /> },
  { arrangement: "center", title: "Align center", icon: <AlignCenterVertical size={18} /> },
  { arrangement: "right", title: "Align right", icon: <AlignEndVertical size={18} /> },
  { arrangement: "top", title: "Align top", icon: <AlignStartHorizontal size={18} /> },
  { arrangement: "middle", title: "Align middle", icon: <AlignCenterHorizontal size={18} /> },
  { arrangement: "bottom", title: "Align bottom", icon: <AlignEndHorizontal size={18} /> },
  { arrangement: "horizontal", title: "Distribute horizontally", icon: <AlignHorizontalSpaceAround size={18} /> },
  { arrangement: "vertical", title: "Distribute vertically", icon: <AlignVerticalSpaceAround size={18} /> },
];

export function ArrangeBar({ count, onArrange }: { count: number; onArrange: (arrangement: Arrangement) => void }) {
  if (count < 2) {
    return null;
  }
  return (
    <div className="arrange-bar" role="toolbar" aria-label="Align and distribute" onMouseDown={(event) => event.preventDefault()}>
      <span className="arrange-count">{count} selected</span>
      {choices.map(({ arrangement, title, icon }) => {
        const short = count < arrangeMinimum(arrangement);
        return (
          <IconButton key={arrangement} title={short ? `${title} (select three or more)` : title} disabled={short} onClick={() => onArrange(arrangement)}>
            {icon}
          </IconButton>
        );
      })}
    </div>
  );
}
