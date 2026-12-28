import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObject, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { namesIn } from "./contentPlacements";
import { acroForm } from "./pdfStructure";

type Content = { dict: PDFDict; streams: PDFStream[]; joined?: boolean };

type Scope = { dict: PDFDict; outer: Scope | null };

type Visit = { content: Content; scope: Scope | null };

const key = PDFName.of;
const RESOURCES = key("Resources");
const DEFAULT_RESOURCES = key("DR");
const DRAWN = [key("XObject"), key("Pattern")];
const CATEGORIES = [...DRAWN, key("Font"), key("Shading"), key("ExtGState"), key("Properties")];

const isPage = (dict: PDFDict) => dict.lookup(key("Type")) === key("Page");

const isImage = (object: PDFObject) => object instanceof PDFStream && object.dict.lookup(key("Subtype")) === key("Image");

const streamsIn = (values: PDFObject[], doc: PDFDocument) =>
  values.map((value) => doc.context.lookup(value)).filter((value): value is PDFStream => value instanceof PDFStream);

function explore(doc: PDFDocument, start: PDFObject[], follows: (dict: PDFDict, name: PDFName) => boolean) {
  const found: Array<PDFDict | PDFStream> = [];
  const seen = new Set<PDFObject>();
  const stack = [...start];
  while (stack.length) {
    const next = stack.pop()!;
    const object = next instanceof PDFRef ? doc.context.lookup(next) : next;
    if (!object || seen.has(object)) {
      continue;
    }
    seen.add(object);
    if (object instanceof PDFArray) {
      object.asArray().forEach((value) => stack.push(value));
    } else if (object instanceof PDFDict || object instanceof PDFStream) {
      found.push(object);
      const dict = object instanceof PDFStream ? object.dict : object;
      for (const [name, value] of dict.entries()) {
        if (follows(dict, name)) {
          stack.push(value);
        }
      }
    }
  }
  return found;
}

function contentOf(doc: PDFDocument, object: PDFDict | PDFStream): Content | null {
  if (object instanceof PDFStream) {
    const { dict } = object;
    const draws = [key("BBox"), key("PatternType"), RESOURCES].some((name) => dict.has(name)) || dict.lookup(key("Subtype")) === key("Form");
    return draws && !isImage(object) && !dict.has(key("ShadingType")) ? { dict, streams: [object] } : null;
  }
  const glyphs = object.lookup(key("Subtype")) === key("Type3") ? object.lookup(key("CharProcs")) : undefined;
  return glyphs instanceof PDFDict ? { dict: object, streams: streamsIn(glyphs.values(), doc) } : null;
}

function pageContent(doc: PDFDocument, dict: PDFDict): Content {
  const contents = dict.lookup(key("Contents"));
  return { dict, streams: streamsIn(contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [], doc), joined: true };
}

function hasPredictor(dict: PDFDict) {
  const listed = dict.lookup(key("DecodeParms"));
  const parms = listed instanceof PDFArray ? listed.asArray().map((_, index) => listed.lookup(index)) : [listed];
  return parms.some((entry) => entry instanceof PDFDict && entry.has(key("Predictor")) && String(entry.lookup(key("Predictor"))) !== "1");
}

// pdf-lib ignores predictors and the short /F and /DP keys, and would hand back scrambled bytes without an error.
function decoded(stream: PDFStream) {
  const { dict } = stream;
  if (!(stream instanceof PDFRawStream) || dict.has(key("F")) || dict.has(key("DP")) || hasPredictor(dict)) {
    throw new Error("This stream can't be read.");
  }
  return stream.contents.length ? decodePDFRawStream(stream).decode() : stream.contents;
}

function join(parts: Uint8Array[], gap: number) {
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length + gap, 0)).fill(10);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length + gap;
  }
  return joined;
}

function namesUsed({ streams, joined }: Content) {
  try {
    const parts = streams.map(decoded);
    // Readers disagree on whether a name can run from one content stream into the next.
    const texts = joined && parts.length > 1 ? [join(parts, 1), join(parts, 0)] : parts;
    return new Set(texts.flatMap((text) => [...namesIn(text)]).map(key));
  } catch {
    return null;
  }
}

function trimmed(doc: PDFDocument, resources: PDFDict, names: Set<PDFName>) {
  const copy = resources.clone(doc.context);
  let dropped = false;
  for (const name of CATEGORIES) {
    const category = resources.lookup(name);
    if (!(category instanceof PDFDict)) {
      continue;
    }
    const kept = PDFDict.withContext(doc.context);
    for (const used of names) {
      const value = category.get(used);
      if (value) {
        kept.set(used, value);
      }
    }
    if (kept.keys().length < category.keys().length) {
      dropped = true;
      copy.set(name, kept);
    }
  }
  return dropped ? copy : null;
}

export function trimResources(doc: PDFDocument, pageRefs: PDFRef[], removedRefs: PDFRef[]) {
  const form = acroForm(doc);
  const used = new Map<PDFDict, Set<PDFName>>();
  const unreadable = new Set<PDFDict>();
  const namesByContent = new Map<PDFDict, Set<PDFName> | null>();
  const nestedByValue = new Map<PDFObject, Content[]>();
  const categoriesOf = new Map<PDFDict, PDFDict[]>();

  const slotOf = (dict: PDFDict) => (dict === form ? DEFAULT_RESOURCES : RESOURCES);
  const resourcesOf = (dict: PDFDict) => {
    const resources = dict.lookup(slotOf(dict));
    return resources instanceof PDFDict ? resources : null;
  };

  const categories = (dict: PDFDict) => {
    let known = categoriesOf.get(dict);
    if (!known) {
      const resources = resourcesOf(dict);
      known = CATEGORIES.map((name) => resources?.lookup(name)).filter((category): category is PDFDict => category instanceof PDFDict);
      categoriesOf.set(dict, known);
    }
    return known;
  };

  const namesOf = (content: Content) => {
    let names = namesByContent.get(content.dict);
    if (names === undefined) {
      names = namesUsed(content);
      namesByContent.set(content.dict, names);
    }
    return names;
  };

  const nestedIn = (value: PDFObject) => {
    let nested = nestedByValue.get(value);
    if (!nested) {
      nested = explore(doc, [value], (dict, name) => name !== RESOURCES && !isPage(dict)).flatMap((object) => contentOf(doc, object) ?? []);
      nestedByValue.set(value, nested);
    }
    return nested;
  };

  const scopeOf = (content: Content, outer: Scope | null) => {
    if (!resourcesOf(content.dict)) {
      return outer;
    }
    if (!used.has(content.dict)) {
      used.set(content.dict, new Set());
    }
    return { dict: content.dict, outer };
  };

  const walk = (start: Visit[]) => {
    const visited = new Map<PDFDict, Set<PDFDict | null>>();
    const queue: Visit[] = [];
    const enter = ({ content, scope }: Visit) => {
      const from = visited.get(content.dict) ?? new Set();
      const drawnBy = scope?.dict ?? null;
      if (!from.has(drawnBy)) {
        visited.set(content.dict, from.add(drawnBy));
        queue.push({ content, scope: scopeOf(content, scope) });
      }
    };
    start.forEach(enter);
    while (queue.length) {
      const { content, scope } = queue.pop()!;
      const names = namesOf(content);
      const enterAll = (values: PDFObject[]) => values.forEach((value) => nestedIn(value).forEach((nested) => enter({ content: nested, scope })));
      if (!names) {
        if (scope) {
          unreadable.add(scope.dict);
          enterAll(categories(scope.dict).flatMap((category) => category.values()));
        }
        continue;
      }
      for (const name of names) {
        for (let at = scope; at; at = at.outer) {
          const values = categories(at.dict).flatMap((category) => category.get(name) ?? []);
          if (values.length) {
            used.get(at.dict)!.add(name);
            enterAll(values);
            break;
          }
        }
      }
    }
  };

  const pages = pageRefs.map((ref) => doc.context.lookup(ref, PDFDict));
  for (const page of pages) {
    const content = pageContent(doc, page);
    const scope = scopeOf(content, null);
    const annots = page.lookup(key("Annots"));
    const appearances = (annots instanceof PDFArray ? annots.asArray() : []).flatMap((entry) => {
      const annotation = doc.context.lookup(entry);
      return annotation instanceof PDFDict ? [annotation.get(key("AP")), annotation.get(key("MK"))].flatMap((value) => (value ? nestedIn(value) : [])) : [];
    });
    walk([{ content, scope: null }, ...appearances.map((appearance) => ({ content: appearance, scope }))]);
  }

  const reachable = explore(doc, [doc.catalog], (_, name) => name !== RESOURCES && name !== DEFAULT_RESOURCES);
  const others = reachable.flatMap((object) => contentOf(doc, object) ?? (object instanceof PDFDict && object.has(key("Contents")) && object.has(RESOURCES) ? pageContent(doc, object) : []));
  if (form && resourcesOf(form)) {
    const scope = scopeOf({ dict: form, streams: [] }, null);
    const defaults = resourcesOf(form)!;
    const kept = CATEGORIES.filter((name) => !DRAWN.includes(name)).flatMap((name) => {
      const category = defaults.lookup(name);
      return category instanceof PDFDict ? category.entries() : [];
    });
    kept.forEach(([name]) => used.get(form)!.add(name));
    const loose = others.filter((content) => !resourcesOf(content.dict));
    walk([...kept.flatMap(([, value]) => nestedIn(value)), ...loose].map((content) => ({ content, scope })));
  }
  others.filter((content) => !used.has(content.dict)).forEach((content) => walk([{ content, scope: null }]));

  for (const [dict, names] of used) {
    const copy = unreadable.has(dict) ? null : trimmed(doc, resourcesOf(dict)!, names);
    if (copy) {
      dict.set(slotOf(dict), copy);
    }
  }
  if (!unreadable.size) {
    return false;
  }

  const drawnFrom = (dicts: PDFDict[], through: (dict: PDFDict) => boolean = () => true) =>
    new Set(
      explore(doc, dicts.flatMap((dict) => resourcesOf(dict) ?? []), (dict, name) => !isPage(dict) && (name !== RESOURCES || through(dict))).filter(
        (object) => isImage(object) || contentOf(doc, object),
      ),
    );
  const readable = (dict: PDFDict) => !unreadable.has(dict);
  const removed = drawnFrom(removedRefs.map((ref) => doc.context.lookup(ref, PDFDict)));
  const needed = drawnFrom(pages.filter(readable), readable);
  return [...drawnFrom([...unreadable])].some((object) => removed.has(object) && !needed.has(object));
}
