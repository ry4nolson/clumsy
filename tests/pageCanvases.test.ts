import type { PDFPageProxy } from "pdfjs-dist";
import { describe, expect, it, vi } from "vitest";
import { canvasGeneration, completeKinds, copyRenderedPage, forgetPageCanvases, forgetPreviews, hasPageCanvas, keepPreview, publishPageCanvas } from "../src/lib/pageCanvases";

const SQUARE = { annotationType: 5 };
const WIDGET = { annotationType: 20 };

function canvasOf(width: number, height = width) {
  const drawImage = vi.fn();
  return { canvas: { width, height, getContext: () => ({ drawImage }) } as unknown as HTMLCanvasElement, drawImage };
}

const pageOf = (annotations: object[], index = 0) => ({ pageNumber: index + 1, getAnnotations: vi.fn(async () => annotations) }) as unknown as PDFPageProxy;

const copy = (document: object, page: PDFPageProxy, target = canvasOf(0).canvas) => copyRenderedPage(document, page, 0, target, 100, () => false);

describe("completeKinds", () => {
  it("trusts the viewer's canvas unless something is drawn outside it", () => {
    expect(completeKinds([])).toContain("editing");
    expect(completeKinds([SQUARE])).toEqual(["preview", "page"]);
    expect(completeKinds([SQUARE, WIDGET])).toEqual(["preview"]);
    expect(completeKinds([{ ...SQUARE, noRotate: true }])).toEqual(["preview"]);
    expect(completeKinds([{ ...SQUARE, hasOwnCanvas: true }])).toEqual(["preview"]);
  });
});

describe("copyRenderedPage", () => {
  it("copies a page with markup from the viewer, asking for its annotations once", async () => {
    const document = {};
    const page = pageOf([SQUARE]);
    const { canvas: target, drawImage } = canvasOf(0);
    const viewer = canvasOf(1000, 500).canvas;
    publishPageCanvas(document, 0, viewer, 0, "page");
    expect(await copy(document, page, target)).toBe(true);
    expect(await copy(document, page, target)).toBe(true);
    expect([target.width, target.height]).toEqual([100, 50]);
    expect(drawImage).toHaveBeenCalledWith(viewer, 0, 0, 100, 50);
    expect(page.getAnnotations).toHaveBeenCalledTimes(1);
  });

  it("doesn't copy a form page, or markup while an editing tool hides it", async () => {
    const document = {};
    publishPageCanvas(document, 0, canvasOf(1000).canvas, 0, "page");
    publishPageCanvas(document, 1, canvasOf(1000).canvas, 0, "editing");
    expect(await copy(document, pageOf([WIDGET]))).toBe(false);
    expect(await copy(document, pageOf([SQUARE], 1))).toBe(false);
  });

  it("copies a kept preview of a form page", async () => {
    const document = {};
    keepPreview(document, 0, canvasOf(120).canvas, 0);
    expect(await copy(document, pageOf([WIDGET]))).toBe(true);
  });
});

describe("keepPreview", () => {
  it("frees the oldest previews past the limit", () => {
    const document = {};
    const canvases = Array.from({ length: 65 }, () => canvasOf(120).canvas);
    canvases.forEach((canvas, index) => keepPreview(document, index, canvas, 0));
    expect(canvases.filter((canvas) => canvas.width)).toHaveLength(60);
    expect(canvases[4].width).toBe(0);
    expect(hasPageCanvas(document, 4, 0, 100)).toBe(false);
    expect(hasPageCanvas(document, 5, 0, 100)).toBe(true);
  });

  it("lets previews go without dropping the viewer's canvases", () => {
    const document = {};
    keepPreview(document, 0, canvasOf(120).canvas, 0);
    publishPageCanvas(document, 1, canvasOf(1000).canvas, 0, "page");
    forgetPreviews(document);
    expect(hasPageCanvas(document, 0, 0, 100)).toBe(false);
    expect(hasPageCanvas(document, 1, 0, 100)).toBe(true);
    const generation = canvasGeneration(document);
    forgetPageCanvases(document);
    expect(hasPageCanvas(document, 1, 0, 100)).toBe(false);
    expect(canvasGeneration(document)).not.toBe(generation);
  });
});
