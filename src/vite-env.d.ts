/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

declare module "pdfjs-dist/build/pdf.sandbox.mjs" {
  export function QuickJSSandbox(wasmUrl: string): Promise<{
    support: { win: unknown } | null;
    create(data: unknown): void;
    dispatchEvent(event: unknown): void;
    nukeSandbox(): void;
  }>;
}

declare module "pdfjs-dist/image_decoders/pdf.image_decoders.mjs" {
  type Decoder = { instance: { decode(...args: unknown[]): Promise<Uint8Array> }; setOptions(options: { useWasm: boolean; useWorkerFetch: boolean; wasmUrl: string; handler?: unknown }): void };
  export const Jbig2Image: Decoder;
  export const JpxImage: Decoder & { parseImageProperties(data: Uint8Array): { width: number; height: number; componentsCount: number } };
  export class JpegImage {
    constructor(options: { colorTransform?: number });
    width: number;
    height: number;
    numComponents: number;
    parse(data: Uint8Array): void;
    getData(options: { width: number; height: number; isSourcePDF: boolean }): Uint8Array;
  }
}
