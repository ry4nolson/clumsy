const MARK = "\u0000viewer-";

const scopes = new WeakMap<object, string>();
let created = 0;

export function scopeOf(owner: object) {
  const known = scopes.get(owner);
  if (known) {
    return known;
  }
  created += 1;
  const scope = `${MARK}${created}`;
  scopes.set(owner, scope);
  return scope;
}

const unscoped = (name: string) => name.split(MARK, 1)[0];

class ScopedFields extends Map<string, unknown> {
  get(name: string) {
    return super.get(unscoped(name));
  }
}

export const scopedFields = <T>(fields: T): T => (fields instanceof Map ? (new ScopedFields(fields) as T) : fields);

export const scopedRadio = <T extends { radioButton?: boolean; fieldName?: string }>(annotation: T, scope: string): T =>
  annotation.radioButton && annotation.fieldName ? { ...annotation, fieldName: `${annotation.fieldName}${scope}` } : annotation;

type Searchable = Pick<Document, "querySelector">;

export function scopeFieldLookups(page: Searchable, currentTarget: () => EventTarget | null | undefined) {
  const find = page.querySelector.bind(page);
  page.querySelector = ((selector: string) => {
    const target = selector.startsWith('[data-element-id="') ? (currentTarget() as Partial<Element> | null | undefined) : null;
    const viewer = target?.closest?.(".pdfViewer");
    return viewer ? viewer.querySelector(selector) : find(selector);
  }) as Document["querySelector"];
}
