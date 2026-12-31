import type { Matrix } from "./contentPlacements";

export type Box = { left: number; bottom: number; right: number; top: number };
export type Point = [number, number];
export type Segment = { points: Point[] };
export type Subpath = { start: Point; segments: Segment[]; closed: boolean };

const EPSILON = 1e-9;
const CURVE_STEPS = 24;

export const applyTo = ([a, b, c, d, e, f]: Matrix, [x, y]: Point): Point => [a * x + c * y + e, b * x + d * y + f];

export function inverse([a, b, c, d, e, f]: Matrix): Matrix | null {
  const det = a * d - b * c;
  if (!Number.isFinite(1 / det)) {
    return null;
  }
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

export function boundsOf(points: Point[]): Box {
  const box = { left: Infinity, bottom: Infinity, right: -Infinity, top: -Infinity };
  for (const [x, y] of points) {
    box.left = Math.min(box.left, x);
    box.right = Math.max(box.right, x);
    box.bottom = Math.min(box.bottom, y);
    box.top = Math.max(box.top, y);
  }
  return box;
}

export const boxPoints = ({ left, bottom, right, top }: Box): Point[] => [
  [left, bottom],
  [right, bottom],
  [right, top],
  [left, top],
];

export const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.bottom < b.top && a.top > b.bottom;

export const contains = (outer: Box, inner: Box) => outer.left <= inner.left && outer.right >= inner.right && outer.bottom <= inner.bottom && outer.top >= inner.top;

export const grown = ({ left, bottom, right, top }: Box, by: number): Box => ({ left: left - by, bottom: bottom - by, right: right + by, top: top + by });

export const intersection = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), bottom: Math.max(a.bottom, b.bottom), right: Math.min(a.right, b.right), top: Math.min(a.top, b.top) });

function clippedAt(points: Point[], axis: 0 | 1, limit: number, below: boolean): Point[] {
  const out: Point[] = [];
  const inside = (point: Point) => (below ? point[axis] <= limit : point[axis] >= limit);
  points.forEach((point, index) => {
    const previous = points[(index + points.length - 1) % points.length];
    if (inside(point) !== inside(previous)) {
      const share = (limit - previous[axis]) / (point[axis] - previous[axis]);
      const other = previous[1 - axis] + (point[1 - axis] - previous[1 - axis]) * share;
      out.push(axis === 0 ? [limit, other] : [other, limit]);
    }
    if (inside(point)) {
      out.push(point);
    }
  });
  return out;
}

export function clippedTo(points: Point[], box: Box) {
  let out = clippedAt(points, 0, box.right, true);
  out = clippedAt(out, 0, box.left, false);
  out = clippedAt(out, 1, box.top, true);
  return clippedAt(out, 1, box.bottom, false);
}

export function areaOf(points: Point[]) {
  let sum = 0;
  points.forEach(([x, y], index) => {
    const [nextX, nextY] = points[(index + 1) % points.length];
    sum += x * nextY - nextX * y;
  });
  return Math.abs(sum) / 2;
}

export const polygonTouches = (points: Point[], box: Box) => overlaps(boundsOf(points), box) && areaOf(clippedTo(points, box)) > EPSILON;

function curvePoints(from: Point, [first, second, end]: Point[]): Point[] {
  return Array.from({ length: CURVE_STEPS }, (_, step): Point => {
    const t = (step + 1) / CURVE_STEPS;
    const u = 1 - t;
    const mix = (axis: 0 | 1) => u * u * u * from[axis] + 3 * u * u * t * first[axis] + 3 * u * t * t * second[axis] + t * t * t * end[axis];
    return step + 1 === CURVE_STEPS ? end : [mix(0), mix(1)];
  });
}

export function flattened({ start, segments }: Subpath): Point[] {
  const points: Point[] = [start];
  for (const { points: next } of segments) {
    points.push(...(next.length === 1 ? next : curvePoints(points[points.length - 1], next)));
  }
  return points;
}

export const pointsOf = ({ start, segments }: Subpath): Point[] => [start, ...segments.flatMap((segment) => segment.points)];

const same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) < EPSILON && Math.abs(a[1] - b[1]) < EPSILON;

function insideShare([x0, y0]: Point, [x1, y1]: Point, box: Box): [number, number] | null {
  let enter = 0;
  let leave = 1;
  for (const [delta, near, far] of [
    [x1 - x0, box.left - x0, box.right - x0],
    [y1 - y0, box.bottom - y0, box.top - y0],
  ]) {
    if (Math.abs(delta) < EPSILON) {
      if (near >= 0 || far <= 0) {
        return null;
      }
      continue;
    }
    const [first, last] = delta > 0 ? [near / delta, far / delta] : [far / delta, near / delta];
    enter = Math.max(enter, first);
    leave = Math.min(leave, last);
  }
  return enter < leave ? [enter, leave] : null;
}

const between = (from: Point, to: Point, share: number): Point => [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];

const polygon = (points: Point[]): Subpath => ({ start: points[0], segments: points.slice(1).map((point) => ({ points: [point] })), closed: true });

const crosses = (points: Point[], box: Box) => points.some((point, index) => insideShare(points[(index + points.length - 1) % points.length], point, box) !== null || strictlyInside(point, box));

const strictlyInside = ([x, y]: Point, box: Box) => x > box.left && x < box.right && y > box.bottom && y < box.top;

export function fillOutside(path: Subpath, box: Box): Subpath[] {
  if (!overlaps(boundsOf(pointsOf(path)), box)) {
    return [path];
  }
  const points = flattened(path);
  if (!crosses(points, box)) {
    return [path];
  }
  const middle = clippedAt(clippedAt(points, 0, box.left, false), 0, box.right, true);
  const parts = [clippedAt(points, 0, box.left, true), clippedAt(points, 0, box.right, false), clippedAt(middle, 1, box.bottom, true), clippedAt(middle, 1, box.top, false)];
  return parts.filter((part) => part.length > 2 && areaOf(part) > EPSILON).map(polygon);
}

export function strokeOutside(path: Subpath, box: Box): Subpath[] {
  const reach = boundsOf(pointsOf(path));
  if (reach.left > box.right || reach.right < box.left || reach.bottom > box.top || reach.top < box.bottom) {
    return [path];
  }
  const segments = path.closed ? [...path.segments, { points: [path.start] }] : path.segments;
  const pieces: Subpath[] = [];
  let open: Subpath | null = null;
  let at = path.start;
  let cut = !segments.length && strictlyInside(path.start, box);
  const add = (from: Point, segment: Segment) => {
    if (!open || !same(open.segments.at(-1)?.points.at(-1) ?? open.start, from)) {
      open = { start: from, segments: [], closed: false };
      pieces.push(open);
    }
    open.segments.push(segment);
  };
  for (const segment of segments) {
    const end = segment.points[segment.points.length - 1];
    const steps = segment.points.length === 1 ? segment.points : curvePoints(at, segment.points);
    let from = at;
    const touched = steps.some((to) => {
      const hit = insideShare(from, to, box);
      from = to;
      return hit;
    });
    if (!touched) {
      add(at, segment);
    } else {
      cut = true;
      from = at;
      for (const to of steps) {
        const inside = insideShare(from, to, box);
        if (!inside) {
          add(from, { points: [to] });
        } else {
          if (inside[0] > 0) {
            add(from, { points: [between(from, to, inside[0])] });
          }
          open = null;
          if (inside[1] < 1) {
            add(between(from, to, inside[1]), { points: [to] });
          }
        }
        from = to;
      }
    }
    at = end;
  }
  return cut ? pieces : [path];
}

export const cutPaths = (paths: Subpath[], boxes: Box[], cut: (path: Subpath, box: Box) => Subpath[]) =>
  boxes.reduce((left, box) => left.flatMap((path) => cut(path, box)), paths);
