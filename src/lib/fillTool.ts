import { AnnotationMode, type PDFPageProxy } from "pdfjs-dist";
import { fillMessages, fillOutline, fillScale, gapFor, maskFromPixels, type InkMask } from "./dynamicFill";
import type { Markup, MarkupStyle, MeasureSettings } from "./markup";
import type { Point } from "./markupShapes";
import { finishedMarkup } from "./measureBuild";
import { pdfDate } from "./notes";

type PageInk = { mask: InkMask; viewport: ReturnType<PDFPageProxy["getViewport"]> };

let latest: { page: PDFPageProxy; layers: unknown; ink: Promise<PageInk> } | null = null;

async function renderInk(page: PDFPageProxy, layers: unknown): Promise<PageInk> {
  const natural = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: fillScale(natural.width, natural.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE, optionalContentConfigPromise: layers as never }).promise;
    const pixels = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data;
    return { mask: maskFromPixels(pixels, canvas.width, canvas.height), viewport };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}

function pageInk(page: PDFPageProxy, layers: unknown) {
  if (latest?.page === page && latest.layers === layers) {
    return latest.ink;
  }
  const ink = renderInk(page, layers);
  latest = { page, layers, ink };
  ink.catch(() => {
    if (latest?.ink === ink) {
      latest = null;
    }
  });
  return ink;
}

export const forgetInk = () => {
  latest = null;
};

export type FillToolDeps = {
  page(pageIndex: number): { rotate: number } | null | undefined;
  layers(): unknown;
  current(): unknown;
  style(): MarkupStyle;
  settings(pageIndex: number): MeasureSettings;
  finish(markup: Markup): void;
  notify(text: string): void;
  busy(on: boolean): void;
};

export function createFillTool(deps: FillToolDeps) {
  let filling = false;

  return async (pageIndex: number, [x, y]: Point) => {
    const page = deps.page(pageIndex);
    const armed = deps.current();
    if (filling || !page) {
      return;
    }
    filling = true;
    deps.busy(true);
    try {
      const { mask, viewport } = await pageInk(page as unknown as PDFPageProxy, deps.layers());
      const [px, py] = viewport.convertToViewportPoint(x, y);
      const result = fillOutline(mask, px, py, gapFor(viewport.scale));
      if (deps.current() !== armed || deps.page(pageIndex) !== page) {
        return;
      }
      if ("failure" in result) {
        deps.notify(fillMessages[result.failure]);
        return;
      }
      const vertices: number[] = [];
      for (let index = 0; index + 1 < result.outline.length; index += 2) {
        vertices.push(...viewport.convertToPdfPoint(result.outline[index], result.outline[index + 1]));
      }
      const build = { id: `markup-${crypto.randomUUID()}`, pageIndex, kind: "measure-area" as const, vertices, rotation: page.rotate, settings: deps.settings(pageIndex) };
      const markup = finishedMarkup(build, deps.style(), pdfDate(new Date()));
      if (markup) {
        deps.finish(markup);
      } else {
        deps.notify(fillMessages.small);
      }
    } catch {
      if (deps.current() === armed && deps.page(pageIndex) === page) {
        deps.notify("Clumsy couldn't read this page to fill it.");
      }
    } finally {
      filling = false;
      deps.busy(false);
    }
  };
}
