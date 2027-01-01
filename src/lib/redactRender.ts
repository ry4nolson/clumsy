import type { PDFPageProxy } from "pdfjs-dist";
import { renderScale } from "./imageExport";
import type { Box } from "./redactGeometry";
import type { Frame, Pixels } from "./redactPixels";

type Drawing = { dpi: number; annotationMode: number; rotation?: number };

const around = (frames: Frame[], margin: number): Frame => ({
  left: Math.floor(Math.min(...frames.map(({ left }) => left)) - margin),
  top: Math.floor(Math.min(...frames.map(({ top }) => top)) - margin),
  right: Math.ceil(Math.max(...frames.map(({ right }) => right)) + margin),
  bottom: Math.ceil(Math.max(...frames.map(({ bottom }) => bottom)) + margin),
});

const within = (frame: Frame, width: number, height: number): Frame => {
  const left = Math.min(Math.max(0, frame.left), width - 1);
  const top = Math.min(Math.max(0, frame.top), height - 1);
  return { left, top, right: Math.max(left + 1, Math.min(width, frame.right)), bottom: Math.max(top + 1, Math.min(height, frame.bottom)) };
};

export async function drawPage(page: PDFPageProxy, { dpi, annotationMode, rotation = page.rotate }: Drawing, part?: { boxes: Box[]; margin: number }) {
  const natural = page.getViewport({ scale: 1, rotation });
  const scale = renderScale(natural.width, natural.height, dpi);
  const whole = page.getViewport({ scale, rotation });
  const framed = (viewport: typeof whole, { left, bottom, right, top }: Box): Frame => {
    const [[x1, y1], [x2, y2]] = [viewport.convertToViewportPoint(left, bottom), viewport.convertToViewportPoint(right, top)];
    return { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) };
  };
  const [width, height] = [whole.width, whole.height].map((length) => Math.max(1, Math.round(length)));
  const area = part
    ? within(
        around(
          part.boxes.map((box) => framed(whole, box)),
          part.margin * scale,
        ),
        width,
        height,
      )
    : { left: 0, top: 0, right: width, bottom: height };
  const viewport = page.getViewport({ scale, rotation, offsetX: -area.left, offsetY: -area.top });
  const canvas = document.createElement("canvas");
  canvas.width = area.right - area.left;
  canvas.height = area.bottom - area.top;
  await page.render({ canvas, viewport, intent: "print", annotationMode }).promise;
  const frameOf = (box: Box) => framed(viewport, box);
  const boxOf = ({ left, top, right, bottom }: Frame): Box => {
    const [[x1, y1], [x2, y2]] = [viewport.convertToPdfPoint(left, top), viewport.convertToPdfPoint(right, bottom)];
    return { left: Math.min(x1, x2), bottom: Math.min(y1, y2), right: Math.max(x1, x2), top: Math.max(y1, y2) };
  };
  const pixelsAround = (frame: Frame, margin: number): { pixels: Pixels; x: number; y: number } => {
    const { left, top, right, bottom } = within(around([frame], margin), canvas.width, canvas.height);
    const pixels = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(left, top, right - left, bottom - top);
    return { pixels, x: left, y: top };
  };
  const release = () => {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  };
  return { canvas, scale, frameOf, boxOf, pixelsAround, release };
}

export const shifted = ({ left, top, right, bottom }: Frame, x: number, y: number): Frame => ({ left: left + x, top: top + y, right: right + x, bottom: bottom + y });
