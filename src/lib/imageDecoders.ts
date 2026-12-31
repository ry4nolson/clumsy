import { canvasCodec } from "./imageCodec";
import type { ImageTools } from "./redactImages";

export const imageTools = (wasmUrl: string): ImageTools => ({
  decoders: async () => {
    await import("./polyfills");
    const decoders = await import("pdfjs-dist/image_decoders/pdf.image_decoders.mjs");
    const options = { useWasm: true, useWorkerFetch: true, wasmUrl };
    decoders.JpxImage.setOptions(options);
    decoders.Jbig2Image.setOptions(options);
    return decoders;
  },
  encode: canvasCodec,
});
