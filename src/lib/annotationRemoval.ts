import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFString, type PDFContext, type PDFObject } from "@cantoo/pdf-lib";
import { commentIn } from "./measureComment";
import { measureKindOf } from "./measurePdf";

type Entry = { entry: PDFObject; dict: PDFDict };

const name = (value: string) => PDFName.of(value);

const textOf = (value: PDFObject | undefined) => (value instanceof PDFString || value instanceof PDFHexString || value instanceof PDFName ? value.decodeText() : null);

export const isGroupMember = (dict: PDFDict) => dict.get(name("IRT")) instanceof PDFRef && dict.lookup(name("RT")) === name("Group");

const inheritedKeys = ["T", "Contents", "C", "M", "CreationDate"];

const isMissing = (dict: PDFDict, key: string) => {
  const value = dict.lookup(name(key));
  return !value || textOf(value) === "";
};

function inheritedValue(context: PDFContext, lead: PDFDict, key: string) {
  const value = lead.lookup(name(key));
  const kind = key === "Contents" ? measureKindOf(lead) : null;
  if (kind) {
    const comment = commentIn(textOf(value), kind);
    return comment ? PDFHexString.fromText(comment) : undefined;
  }
  return value?.clone(context);
}

function nestingWithout(context: PDFContext, nesting: PDFObject | undefined, removed: PDFDict) {
  if (!(nesting instanceof PDFArray)) {
    return null;
  }
  const id = textOf(removed.lookup(name("NM")));
  return context.obj(nesting.asArray().filter((_, index) => index === 0 || id === null || textOf(nesting.lookup(index)) !== id));
}

function setNesting(lead: PDFDict, nesting: PDFArray | null, hasMembers: boolean) {
  if (nesting && hasMembers) {
    lead.set(name("GroupNesting"), nesting);
  } else {
    lead.delete(name("GroupNesting"));
  }
}

function leaveGroup(context: PDFContext, remaining: Entry[], ref: PDFRef, removed: PDFDict) {
  const membersOf = (lead: PDFObject) => remaining.filter(({ dict }) => isGroupMember(dict) && dict.get(name("IRT")) === lead);
  const orphans = membersOf(ref);
  const outer = isGroupMember(removed) ? remaining.find(({ entry }) => entry === removed.get(name("IRT"))) : undefined;
  if (outer) {
    orphans.forEach(({ dict }) => dict.set(name("IRT"), outer.entry));
    setNesting(outer.dict, nestingWithout(context, outer.dict.lookup(name("GroupNesting")), removed), membersOf(outer.entry).length > 0);
    return;
  }
  const next = orphans.find(({ entry }) => entry instanceof PDFRef);
  for (const { entry, dict } of orphans) {
    if (!next || entry === next.entry) {
      dict.delete(name("IRT"));
      dict.delete(name("RT"));
    } else {
      dict.set(name("IRT"), next.entry);
    }
  }
  if (!next) {
    return;
  }
  setNesting(next.dict, nestingWithout(context, removed.lookup(name("GroupNesting")), removed), orphans.length > 1);
  const isCount = removed.lookup(name("IT")) === name("PolygonCount");
  for (const key of isCount ? [...inheritedKeys, "Subj"] : inheritedKeys) {
    const value = isMissing(next.dict, key) ? inheritedValue(context, removed, key) : undefined;
    if (value) {
      next.dict.set(name(key), value);
    }
  }
}

export function removeAnnotation(context: PDFContext, page: PDFDict, ref: PDFRef, dict: PDFDict) {
  const gone = new Set<PDFRef>([ref]);
  const annots = page.lookupMaybe(name("Annots"), PDFArray);
  const entries = (annots?.asArray() ?? []).flatMap((entry): Entry[] => {
    const found = context.lookup(entry);
    return found instanceof PDFDict ? [{ entry, dict: found }] : [];
  });
  let grew = true;
  while (grew) {
    grew = false;
    for (const { entry, dict: annotation } of entries) {
      const parent = annotation.get(name("IRT"));
      const follows = parent instanceof PDFRef && gone.has(parent) && !(parent === ref && isGroupMember(annotation));
      if (entry instanceof PDFRef && !gone.has(entry) && follows) {
        gone.add(entry);
        grew = true;
      }
    }
  }
  for (const doomed of [...gone]) {
    const annotation = doomed === ref ? dict : context.lookup(doomed);
    const popup = annotation instanceof PDFDict ? annotation.get(name("Popup")) : undefined;
    if (popup instanceof PDFRef) {
      gone.add(popup);
    }
  }
  leaveGroup(context, entries.filter(({ entry }) => !(entry instanceof PDFRef && gone.has(entry))), ref, dict);
  for (let index = (annots?.size() ?? 0) - 1; index >= 0; index--) {
    const entry = annots!.get(index);
    if (entry instanceof PDFRef && gone.has(entry)) {
      annots!.remove(index);
    }
  }
  gone.forEach((doomed) => context.delete(doomed));
}
