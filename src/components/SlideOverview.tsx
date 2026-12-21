import { useEffect, useRef } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { pageLabelOf } from "../lib/pageLabels";
import { OVERVIEW_COLUMNS } from "../lib/slideshow";
import { SlideCanvas } from "./SlideCanvas";

type SlideOverviewProps = {
  doc: PDFDocumentProxy;
  count: number;
  current: number;
  selected: number;
  labels: string[] | null;
  onPick: (index: number) => void;
};

export function SlideOverview({ doc, count, current, selected, labels, onPick }: SlideOverviewProps) {
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    grid.current?.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <div ref={grid} className="slide-overview" style={{ gridTemplateColumns: `repeat(${OVERVIEW_COLUMNS}, 1fr)` }}>
      {Array.from({ length: count }, (_, index) => (
        <button
          key={index}
          type="button"
          tabIndex={-1}
          className={`slide-cell${index === selected ? " selected" : ""}${index === current ? " current" : ""}`}
          onClick={(event) => {
            event.stopPropagation();
            onPick(index);
          }}
        >
          <SlideCanvas doc={doc} index={index} lazy />
          <span className="slide-cell-label">{pageLabelOf(labels, index + 1)}</span>
        </button>
      ))}
    </div>
  );
}
