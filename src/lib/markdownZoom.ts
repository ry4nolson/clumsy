const ZOOM_STEPS = [0.75, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];

export function nextZoom(zoom: number, step: -1 | 0 | 1) {
  const index = ZOOM_STEPS.indexOf(zoom);
  return step === 0 ? 1 : ZOOM_STEPS[Math.min(Math.max((index < 0 ? 2 : index) + step, 0), ZOOM_STEPS.length - 1)];
}
