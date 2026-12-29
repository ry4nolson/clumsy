import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObjectCopier, PDFRef, type PDFObject } from "@cantoo/pdf-lib";

const key = PDFName.of;

function refsIn(array: PDFObject | undefined) {
  return array instanceof PDFArray ? array.asArray().filter((entry): entry is PDFRef => entry instanceof PDFRef) : [];
}

export function copiedLayers(source: PDFDocument, copier: PDFObjectCopier) {
  const properties = source.catalog.lookup(key("OCProperties"));
  if (!(properties instanceof PDFDict)) {
    return { all: [], hidden: [] };
  }
  const groups = refsIn(properties.lookup(key("OCGs")));
  const config = properties.lookup(key("D"));
  const settings = config instanceof PDFDict ? config : null;
  const on = new Set(refsIn(settings?.lookup(key("ON"))));
  const off = new Set(refsIn(settings?.lookup(key("OFF"))));
  const baseOff = settings?.lookup(key("BaseState")) === key("OFF");
  const copied = (ref: PDFRef) => copier.copy(ref) as PDFRef;
  return { all: groups.map(copied), hidden: groups.filter((ref) => (baseOff ? !on.has(ref) : off.has(ref))).map(copied) };
}

export function mergeLayers(target: PDFDocument, source: PDFDocument, copier: PDFObjectCopier) {
  const { all, hidden } = copiedLayers(source, copier);
  if (!all.length) {
    return;
  }
  const { context } = target;
  const dictIn = (holder: PDFDict, name: string) => {
    const found = holder.lookup(key(name));
    if (found instanceof PDFDict) {
      return found;
    }
    const made = context.obj({});
    holder.set(key(name), made);
    return made;
  };
  const properties = dictIn(target.catalog, "OCProperties");
  const config = dictIn(properties, "D");
  const append = (holder: PDFDict, name: string, refs: PDFRef[]) => {
    const found = holder.lookup(key(name));
    holder.set(key(name), context.obj([...(found instanceof PDFArray ? found.asArray() : []), ...refs]));
  };
  append(properties, "OCGs", all);
  append(config, "OFF", hidden);
  append(config, "ON", all.filter((ref) => !hidden.includes(ref)));
  append(config, "Order", all);
}
