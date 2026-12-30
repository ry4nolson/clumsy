import { useEffect, useRef, useState, type RefObject } from "react";
import type { PosterRequest } from "../components/PosterDialog";
import type { InkGrid, Size } from "../lib/posterPlan";
import { pageSizes, releaseCanvas, renderPosterPage } from "../lib/posterRender";

export function usePosterPages(request: PosterRequest | null, pages: number[], shown: number, needInk: boolean, canvasRef: RefObject<HTMLCanvasElement | null>) {
  const [sizes, setSizes] = useState<Map<number, Size>>(new Map());
  const [inks, setInks] = useState<Map<number, InkGrid | null>>(new Map());
  const [failed, setFailed] = useState(false);
  const current = useRef(request);
  current.current = request;
  const page = pages.at(shown);

  useEffect(() => {
    setSizes(new Map());
    setInks(new Map());
    setFailed(false);
  }, [request]);

  useEffect(() => {
    if (!request) {
      return;
    }
    pageSizes(request.preview, pages).then(
      (found) => {
        if (current.current === request) {
          setSizes(new Map(pages.map((index, at) => [index, found[at]])));
        }
      },
      () => current.current === request && setFailed(true),
    );
  }, [request, pages]);

  const noteInk = (index: number, ink: InkGrid | null) => setInks((known) => new Map(known).set(index, ink));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!request || page === undefined || !canvas) {
      return;
    }
    let stopped = false;
    const drawn = document.createElement("canvas");
    setFailed(false);
    renderPosterPage(request.preview, page, drawn)
      .then((ink) => {
        if (!stopped) {
          canvas.width = drawn.width;
          canvas.height = drawn.height;
          canvas.getContext("2d")?.drawImage(drawn, 0, 0);
          noteInk(page, ink);
        }
      })
      .catch(() => {
        if (!stopped) {
          releaseCanvas(canvas);
          setFailed(true);
          noteInk(page, null);
        }
      })
      .finally(() => releaseCanvas(drawn));
    return () => {
      stopped = true;
    };
  }, [request, page]);

  const next = needInk ? pages.find((index) => index !== page && !inks.has(index)) : undefined;

  useEffect(() => {
    if (!request || next === undefined) {
      return;
    }
    let stopped = false;
    const scratch = document.createElement("canvas");
    renderPosterPage(request.preview, next, scratch)
      .catch(() => null)
      .then((ink) => !stopped && noteInk(next, ink))
      .finally(() => releaseCanvas(scratch));
    return () => {
      stopped = true;
    };
  }, [request, next]);

  return { sizes, inks, failed, looking: needInk && pages.some((index) => !inks.has(index)) };
}
