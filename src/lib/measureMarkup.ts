import { isClosedKind, isMeasureKind, type Markup, type MarkupPreset, type MeasureSettings } from "./markup";
import { angleArc, arcCurves, defaultFormat, defaultVolume, fullSize, labelPoint, lineCaption, measureCaption, pathCaption, uprightAngle, type Caption, type MeasureKind, type VolumeSettings } from "./measure";

export const CAPTION_SIZE = 10;
export const CAPTION_GAP = 3;
export const CAPTION_CAP_HEIGHT = 0.72;
const CAPTION_DESCENT = 0.22;
const WIDEST_GLYPH = 0.62;
const ANGLE_CAPTION_GAP = 14;

type MeasureShape = Pick<Markup, "kind" | "line" | "vertices" | "measure" | "rotation">;

export const fallbackSettings: MeasureSettings = { scale: fullSize, format: defaultFormat };

export const settingsOf = (markup: Pick<Markup, "measure">) => markup.measure ?? fallbackSettings;

export function toolSettings(settings: MeasureSettings, kind: MeasureKind, preset: MarkupPreset | undefined, remembered: () => VolumeSettings): MeasureSettings {
  const scaled = preset?.format ? { ...settings, format: preset.format } : settings;
  return kind === "measure-volume" ? { ...scaled, volume: preset?.volume ?? remembered() } : scaled;
}

export function withVolume(markup: Markup, patch: Partial<VolumeSettings>, date: string): Markup | null {
  const settings = settingsOf(markup);
  const before = settings.volume ?? defaultVolume;
  const volume = { ...before, ...patch };
  return volume.depth === before.depth && volume.unit === before.unit ? null : { ...markup, measure: { ...settings, volume }, date };
}

export const measurePoints = (markup: MeasureShape) => (markup.kind === "measure-length" ? markup.line : markup.vertices) ?? [];

export function captionText(markup: MeasureShape) {
  if (!isMeasureKind(markup.kind)) {
    return "";
  }
  const { scale, format, volume } = settingsOf(markup);
  return measureCaption(markup.kind, measurePoints(markup), scale, format, volume);
}

export type CaptionPlacement = Caption & { centered: boolean };

export function captionPlacement(markup: MeasureShape): CaptionPlacement {
  const points = measurePoints(markup);
  const level = uprightAngle((markup.rotation * Math.PI) / 180, markup.rotation);
  if (isClosedKind(markup.kind)) {
    const [x, y] = labelPoint(points);
    return { x, y, angle: level, centered: true };
  }
  if (markup.kind === "measure-angle") {
    const arc = angleArc(points);
    if (!arc) {
      return { x: points.at(-2) ?? 0, y: points.at(-1) ?? 0, angle: level, centered: true };
    }
    const middle = arc.start + arc.sweep / 2;
    const reach = arc.radius + ANGLE_CAPTION_GAP;
    return { x: arc.x + reach * Math.cos(middle), y: arc.y + reach * Math.sin(middle), angle: level, centered: true };
  }
  const caption = markup.kind === "measure-length" ? lineCaption(points, markup.rotation) : pathCaption(points, markup.rotation);
  return { ...caption, centered: false };
}

export const captionBaseline = ({ centered }: CaptionPlacement) => (centered ? (-CAPTION_SIZE * CAPTION_CAP_HEIGHT) / 2 : CAPTION_GAP);

export function captionCorners(markup: MeasureShape, text = captionText(markup)) {
  if (!text) {
    return [];
  }
  const placement = captionPlacement(markup);
  const half = (text.length * CAPTION_SIZE * WIDEST_GLYPH) / 2 + 1;
  const baseline = captionBaseline(placement);
  const [bottom, top] = [baseline - CAPTION_SIZE * CAPTION_DESCENT - 1, baseline + CAPTION_SIZE + 1];
  const [cos, sin] = [Math.cos(placement.angle), Math.sin(placement.angle)];
  return [
    [-half, bottom],
    [half, bottom],
    [half, top],
    [-half, top],
  ].map(([u, v]) => [placement.x + u * cos - v * sin, placement.y + u * sin + v * cos]);
}

const fmt = (value: number) => String(Math.round(value * 1000) / 1000);

export function vertexPath(vertices: number[], closed: boolean) {
  const parts: string[] = [];
  for (let index = 0; index + 1 < vertices.length; index += 2) {
    parts.push(`${index ? "L" : "M"} ${fmt(vertices[index])} ${fmt(vertices[index + 1])}`);
  }
  return `${parts.join(" ")}${closed && parts.length ? " Z" : ""}`;
}

export function measureOutline(markup: Pick<Markup, "kind" | "vertices">) {
  const vertices = markup.vertices ?? [];
  const outline = vertexPath(vertices, isClosedKind(markup.kind));
  const arc = markup.kind === "measure-angle" ? angleArc(vertices) : null;
  if (!arc) {
    return outline;
  }
  const curves = arcCurves(arc);
  return `${outline} M ${fmt(curves[0][0])} ${fmt(curves[0][1])} ${curves.map((curve) => `C ${curve.slice(2).map(fmt).join(" ")}`).join(" ")}`;
}
