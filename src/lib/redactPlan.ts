import type { Box } from "./redactGeometry";

export type RedactLook = "black" | "blur";

export type RedactMark = { page: number; box: Box };

export type PagePicture = { page: number; jpeg: Uint8Array };

export type RedactCover = RedactMark & { look: RedactLook; tints?: Array<[number, number, number]> };

export type LeftoverPlace = "bookmark" | "comment" | "form" | "script" | "link" | "other";

export type RedactReport = {
  glyphs: number;
  pictures: number;
  shapes: number;
  annotations: number;
  fields: number;
  unreadable: Array<{ page: number; reason: string }>;
  leftovers: Array<{ place: LeftoverPlace; text: string }>;
  attachments: number;
  shared: boolean;
};
