import type { PDFDocumentProxy } from "pdfjs-dist";
import type { UndoableCommand } from "./commentManager";
import type { Markup, MarkupStyle } from "./markup";
import type { FileMarkup } from "./markupStore";
import type { VolumeSettings } from "./measure";
import type { PageScale } from "./measurePdf";

export type MarkupHooks = {
  addCommands(command: UndoableCommand): void;
  style(): MarkupStyle;
  volume(): VolumeSettings;
  readFile(doc: PDFDocumentProxy): Promise<FileMarkup>;
  readScales(doc: PDFDocumentProxy): Promise<Array<PageScale | null>>;
  stampDate(): string;
  askScale(): Promise<boolean>;
  notify(text: string): void;
  listed(): void;
  selected(markup: Markup | null, count: number): void;
  removed(): void;
};
