export type Operand =
  | { type: "number"; value: number }
  | { type: "name"; value: string }
  | { type: "string"; bytes: Uint8Array }
  | { type: "array"; items: Operand[] }
  | { type: "dict"; entries: Array<{ key: string; value: Operand; start: number; end: number }> }
  | { type: "word"; value: string };

export type InlineImage = { entries: Map<string, Operand>; data: Uint8Array };

export type Operation = { operator: string; args: Operand[]; start: number; end: number; image?: InlineImage };

const isSpace = (byte: number) => byte === 32 || byte === 10 || byte === 13 || byte === 9 || byte === 12 || byte === 0;
const isDelimiter = (byte: number) => byte === 0x28 || byte === 0x29 || byte === 0x3c || byte === 0x3e || byte === 0x5b || byte === 0x5d || byte === 0x7b || byte === 0x7d || byte === 0x2f || byte === 0x25;
const isRegular = (byte: number) => !isSpace(byte) && !isDelimiter(byte);

const ESCAPES: Record<number, number> = { 0x6e: 10, 0x72: 13, 0x74: 9, 0x62: 8, 0x66: 12 };
const NUMERIC = /^[+-]*(\d|\.\d)/;
const MAX_NESTING = 100;

const textOf = (bytes: Uint8Array, start: number, end: number) => {
  let text = "";
  for (let at = start; at < end; at += 1) {
    text += String.fromCharCode(bytes[at]);
  }
  return text;
};

const numberFrom = (word: string) => {
  const value = parseFloat(word.replace(/^([+-])[+-]+/, "$1"));
  return Number.isFinite(value) ? value : 0;
};

const componentsOf: Record<string, number> = { G: 1, DeviceGray: 1, CalGray: 1, RGB: 3, DeviceRGB: 3, CMYK: 4, DeviceCMYK: 4, I: 1, Indexed: 1 };

function rawLength(entries: Map<string, Operand>) {
  const get = (short: string, long: string) => entries.get(short) ?? entries.get(long);
  const number = (value: Operand | undefined) => (value?.type === "number" ? value.value : null);
  if (get("F", "Filter")) {
    return null;
  }
  const mask = get("IM", "ImageMask");
  const space = get("CS", "ColorSpace");
  const family = space?.type === "array" ? space.items[0] : space;
  const isMask = mask?.type === "word" && mask.value === "true";
  const components = isMask ? 1 : family?.type === "name" ? componentsOf[family.value] : undefined;
  const bits = isMask ? 1 : number(get("BPC", "BitsPerComponent"));
  const width = number(get("W", "Width"));
  const height = number(get("H", "Height"));
  return components && bits && width && height ? Math.ceil((width * components * bits) / 8) * height : null;
}

export class ContentReader {
  private at = 0;

  constructor(private readonly bytes: Uint8Array) {}

  private skipSpace() {
    const { bytes } = this;
    while (this.at < bytes.length) {
      if (isSpace(bytes[this.at])) {
        this.at += 1;
      } else if (bytes[this.at] === 0x25) {
        while (this.at < bytes.length && bytes[this.at] !== 10 && bytes[this.at] !== 13) {
          this.at += 1;
        }
      } else {
        return;
      }
    }
  }

  private word() {
    const start = this.at;
    while (this.at < this.bytes.length && isRegular(this.bytes[this.at])) {
      this.at += 1;
    }
    return textOf(this.bytes, start, this.at);
  }

  private name() {
    this.at += 1;
    return this.word().replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }

  private literal() {
    const { bytes } = this;
    const out: number[] = [];
    let depth = 1;
    this.at += 1;
    while (this.at < bytes.length) {
      const byte = bytes[this.at++];
      if (byte === 0x28) {
        depth += 1;
      } else if (byte === 0x29) {
        depth -= 1;
        if (!depth) {
          break;
        }
      } else if (byte === 0x5c) {
        const next = bytes[this.at++];
        if (next >= 0x30 && next <= 0x37) {
          let value = next - 0x30;
          for (let digits = 1; digits < 3 && bytes[this.at] >= 0x30 && bytes[this.at] <= 0x37; digits += 1) {
            value = value * 8 + bytes[this.at++] - 0x30;
          }
          out.push(value & 0xff);
        } else if (next === 13) {
          this.at += bytes[this.at] === 10 ? 1 : 0;
        } else if (next !== 10 && next !== undefined) {
          out.push(ESCAPES[next] ?? next);
        }
        continue;
      } else if (byte === 13) {
        this.at += bytes[this.at] === 10 ? 1 : 0;
        out.push(10);
        continue;
      }
      out.push(byte);
    }
    return Uint8Array.from(out);
  }

  private hex() {
    this.at += 1;
    let digits = "";
    while (this.at < this.bytes.length && this.bytes[this.at] !== 0x3e) {
      const char = String.fromCharCode(this.bytes[this.at++]);
      digits += /[0-9a-fA-F]/.test(char) ? char : "";
    }
    this.at += 1;
    digits += digits.length % 2 ? "0" : "";
    return Uint8Array.from({ length: digits.length / 2 }, (_, index) => parseInt(digits.slice(index * 2, index * 2 + 2), 16));
  }

  private entries(until: () => boolean, depth: number) {
    const entries: Array<{ key: string; value: Operand; start: number; end: number }> = [];
    for (this.skipSpace(); this.at < this.bytes.length && !until(); this.skipSpace()) {
      const start = this.at;
      const key = this.operand(depth + 1);
      this.skipSpace();
      if (until()) {
        break;
      }
      const value = this.operand(depth + 1);
      if (key.type === "name") {
        entries.push({ key: key.value, value, start, end: this.at });
      }
    }
    return entries;
  }

  private startsWith(first: number, second: number) {
    return this.bytes[this.at] === first && this.bytes[this.at + 1] === second;
  }

  private operand(depth = 0): Operand {
    if (depth > MAX_NESTING) {
      throw new Error("This page's content is nested too deeply.");
    }
    const byte = this.bytes[this.at];
    if (byte === 0x2f) {
      return { type: "name", value: this.name() };
    }
    if (byte === 0x28) {
      return { type: "string", bytes: this.literal() };
    }
    if (this.startsWith(0x3c, 0x3c)) {
      this.at += 2;
      const entries = this.entries(() => this.startsWith(0x3e, 0x3e), depth);
      this.at += 2;
      return { type: "dict", entries };
    }
    if (byte === 0x3c) {
      return { type: "string", bytes: this.hex() };
    }
    if (byte === 0x5b) {
      this.at += 1;
      const items: Operand[] = [];
      for (this.skipSpace(); this.at < this.bytes.length && this.bytes[this.at] !== 0x5d; this.skipSpace()) {
        items.push(this.operand(depth + 1));
      }
      this.at += 1;
      return { type: "array", items };
    }
    if (!isRegular(byte)) {
      this.at += 1;
      return { type: "word", value: "" };
    }
    const word = this.word();
    return NUMERIC.test(word) ? { type: "number", value: numberFrom(word) } : { type: "word", value: word };
  }

  private inlineImage(): InlineImage {
    const { bytes } = this;
    const atData = () => this.startsWith(0x49, 0x44) && !isRegular(bytes[this.at + 2] ?? 32);
    const entries = new Map(this.entries(atData, 0).map(({ key, value }) => [key, value]));
    this.at += 3;
    const start = this.at;
    const length = rawLength(entries);
    const endsAt = (at: number) => {
      const ends = bytes[at] === 0x45 && bytes[at + 1] === 0x49 && (at + 2 >= bytes.length || isSpace(bytes[at + 2]));
      return ends && bytes.subarray(at + 2, at + 12).every((byte) => byte < 0x7f && (byte > 31 || isSpace(byte)));
    };
    let at = start + (length ?? 0);
    while (at < bytes.length && !(endsAt(at) && (at === start || length !== null || isSpace(bytes[at - 1])))) {
      at += 1;
    }
    this.at = Math.min(at + 2, bytes.length);
    return { entries, data: bytes.slice(start, length === null ? at : start + length) };
  }

  *operations(): Generator<Operation> {
    let args: Operand[] = [];
    let start = -1;
    for (this.skipSpace(); this.at < this.bytes.length; this.skipSpace()) {
      start = start < 0 ? this.at : start;
      const operand = this.operand();
      if (operand.type !== "word" || operand.value === "true" || operand.value === "false" || operand.value === "null") {
        args.push(operand);
        continue;
      }
      const operation: Operation = { operator: operand.value, args, start, end: this.at };
      if (operand.value === "BI") {
        operation.image = this.inlineImage();
        operation.end = this.at;
      }
      yield operation;
      args = [];
      start = -1;
    }
  }
}

export const operationsIn = (content: Uint8Array) => new ContentReader(content).operations();
