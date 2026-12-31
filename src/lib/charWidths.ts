import type { CharWidth } from "./diffTokens";

const widths = new Map<string, Map<string, number>>();
let context: CanvasRenderingContext2D | null | undefined;

function measure(char: string, family: string) {
  context ??= document.createElement("canvas").getContext("2d");
  if (!context) {
    return 1;
  }
  context.font = `100px ${family}`;
  return context.measureText(char).width;
}

export function charWidthIn(styles: Record<string, { fontFamily: string }>): CharWidth {
  return (char, fontName) => {
    const family = (fontName && styles[fontName]?.fontFamily) || "sans-serif";
    let known = widths.get(family);
    if (!known) {
      known = new Map();
      widths.set(family, known);
    }
    let width = known.get(char);
    if (width === undefined) {
      width = measure(char, family);
      known.set(char, width);
    }
    return width;
  };
}
