export type Matrix = [number, number, number, number, number, number];

export type Placement = { name: string; matrix: Matrix };

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export const multiply = (first: Matrix, then: Matrix): Matrix => [
  first[0] * then[0] + first[1] * then[2],
  first[0] * then[1] + first[1] * then[3],
  first[2] * then[0] + first[3] * then[2],
  first[2] * then[1] + first[3] * then[3],
  first[4] * then[0] + first[5] * then[2] + then[4],
  first[4] * then[1] + first[5] * then[3] + then[5],
];

export const drawnSize = (matrix: Matrix) => ({ width: Math.hypot(matrix[0], matrix[1]), height: Math.hypot(matrix[2], matrix[3]) });

const WHITESPACE = new Set([0, 9, 10, 12, 13, 32]);
const DELIMITERS = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);
const MAX_DEPTH = 64;
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

const regular = (byte: number) => !WHITESPACE.has(byte) && !DELIMITERS.has(byte);

function endOfWord(bytes: Uint8Array, start: number) {
  let end = start;
  while (end < bytes.length && regular(bytes[end])) {
    end += 1;
  }
  return end;
}

function skipString(bytes: Uint8Array, start: number) {
  let depth = 1;
  let at = start;
  while (at < bytes.length && depth) {
    const byte = bytes[at];
    if (byte === 0x5c) {
      at += 1;
    } else if (byte === 0x28) {
      depth += 1;
    } else if (byte === 0x29) {
      depth -= 1;
    }
    at += 1;
  }
  return at;
}

function skipInlineImage(bytes: Uint8Array, start: number) {
  for (let at = start; at + 2 < bytes.length; at += 1) {
    const ends = bytes[at + 1] === 0x45 && bytes[at + 2] === 0x49 && (at + 3 >= bytes.length || !regular(bytes[at + 3]));
    if (WHITESPACE.has(bytes[at]) && ends) {
      return at + 3;
    }
  }
  return bytes.length;
}

function word(bytes: Uint8Array, start: number, end: number) {
  let text = "";
  for (let at = start; at < end; at += 1) {
    text += String.fromCharCode(bytes[at]);
  }
  return text;
}

const nameOf = (raw: string) => raw.replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

type Operand = number | string | null;

type OnOperator = (operator: string, operands: Operand[], end: number) => number | void;

function scanContent(content: Uint8Array, onOperator: OnOperator) {
  let operands: Operand[] = [];
  let at = 0;
  while (at < content.length) {
    const byte = content[at];
    if (WHITESPACE.has(byte)) {
      at += 1;
    } else if (byte === 0x25) {
      while (at < content.length && content[at] !== 10 && content[at] !== 13) {
        at += 1;
      }
    } else if (byte === 0x28) {
      at = skipString(content, at + 1);
      operands.push(null);
    } else if (byte === 0x3c && content[at + 1] !== 0x3c) {
      const end = content.indexOf(0x3e, at);
      at = end < 0 ? content.length : end + 1;
      operands.push(null);
    } else if (byte === 0x2f) {
      const end = endOfWord(content, at + 1);
      operands.push(nameOf(word(content, at + 1, end)));
      at = end;
    } else if (DELIMITERS.has(byte)) {
      at += byte === content[at + 1] && (byte === 0x3c || byte === 0x3e) ? 2 : 1;
    } else {
      const end = endOfWord(content, at);
      const token = word(content, at, end);
      at = end;
      if (NUMBER.test(token)) {
        operands.push(Number(token));
        continue;
      }
      at = onOperator(token, operands, at) ?? (token === "ID" ? skipInlineImage(content, at) : at);
      operands = [];
    }
  }
}

export function placementsIn(content: Uint8Array, base: Matrix = IDENTITY): Placement[] {
  const placements: Placement[] = [];
  const saved: Matrix[] = [];
  let matrix = base;
  scanContent(content, (operator, operands) => {
    if (operator === "q" && saved.length < MAX_DEPTH) {
      saved.push(matrix);
    } else if (operator === "Q") {
      matrix = saved.pop() ?? matrix;
    } else if (operator === "cm") {
      const values = operands.slice(-6);
      if (values.length === 6 && values.every((value) => typeof value === "number")) {
        matrix = multiply(values as Matrix, matrix);
      }
    } else if (operator === "Do") {
      const name = operands.at(-1);
      if (typeof name === "string") {
        placements.push({ name, matrix });
      }
    }
  });
  return placements;
}

// Where an inline image ends is a guess, so everything after one counts, strings and image data included.
function namesAfterInlineImage(content: Uint8Array, start: number, names: Set<string>) {
  for (let slash = content.indexOf(0x2f, start); slash >= 0; slash = content.indexOf(0x2f, slash + 1)) {
    names.add(nameOf(word(content, slash + 1, endOfWord(content, slash + 1))));
  }
}

export function namesIn(content: Uint8Array): Set<string> {
  const names = new Set<string>();
  scanContent(content, (operator, operands, end) => {
    for (const operand of operands) {
      if (typeof operand === "string") {
        names.add(operand);
      }
    }
    if (operator === "ID") {
      namesAfterInlineImage(content, end, names);
      return content.length;
    }
  });
  return names;
}

const PAINTS = new Set(["f", "F", "f*", "S", "s", "B", "B*", "b", "b*", "sh", "Do", "ID"]);

export function paintsBeyondText(content: Uint8Array) {
  let paints = false;
  scanContent(content, (operator) => {
    if (PAINTS.has(operator)) {
      paints = true;
      return content.length;
    }
  });
  return paints;
}
