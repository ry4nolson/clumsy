export const foldedText = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
