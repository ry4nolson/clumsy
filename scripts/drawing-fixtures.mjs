import { PDFDocument, PDFName, PDFString, StandardFonts } from "@cantoo/pdf-lib";

const WIDTH = 2592;
const HEIGHT = 1728;

function sheetContent(next, lines) {
  const at = (limit) => (next() * limit).toFixed(2);
  const parts = ["0.4 w 0 0 0 RG"];
  for (let line = 0; line < lines; line++) {
    const x = next() * (WIDTH - 200) + 60;
    const y = next() * (HEIGHT - 200) + 60;
    const point = () => `${(x + next() * 80).toFixed(2)} ${(y + next() * 80).toFixed(2)}`;
    if (line % 500 === 0) {
      parts.push(`${(0.2 + next()).toFixed(2)} w ${at(0.6)} ${at(0.6)} ${at(0.6)} RG`);
    }
    parts.push(line % 4 ? `${point()} m ${point()} l S` : `${point()} m ${point()} ${point()} ${point()} c S`);
    if (line % 60 === 0) {
      parts.push(`BT /F1 7 Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (ROOM ${line % 997}) Tj ET`);
    }
  }
  return parts.join("\n");
}

export async function drawingSet(pages, random, { lines = 60000, counts = 0 } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const { context } = doc;
  for (let index = 0; index < pages; index++) {
    const next = random(index + 21);
    const page = doc.addPage([WIDTH, HEIGHT]);
    page.node.set(PDFName.of("Resources"), context.obj({ Font: { F1: font.ref } }));
    page.node.set(PDFName.of("Contents"), context.register(context.flateStream(sheetContent(next, lines))));
    if (counts) {
      page.node.set(
        PDFName.of("Annots"),
        context.obj(
          Array.from({ length: counts }, (_, count) => {
            const x = 80 + next() * (WIDTH - 160);
            const y = 80 + next() * (HEIGHT - 160);
            const appearance = context.register(context.flateStream("1 0 0 rg 0 0 14 14 re f", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 14, 14] }));
            return context.register(
              context.obj({ Type: "Annot", Subtype: "Square", Rect: [x, y, x + 14, y + 14], C: [1, 0, 0], F: 4, Subj: PDFString.of(`Fixture ${count % 6}`), AP: { N: appearance } }),
            );
          }),
        ),
      );
    }
  }
  return doc;
}
