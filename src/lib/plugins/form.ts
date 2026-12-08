import { plainText } from "./runScope";

export type InputField = { type: "text" | "email" | "multiline"; name: string; label: string; value: string; placeholder: string; required: boolean };
export type SelectField = { type: "select"; name: string; label: string; value: string; options: Array<{ value: string; label: string }> };
export type CheckboxField = { type: "checkbox"; name: string; label: string; value: boolean };
export type SimpleField = InputField | SelectField | CheckboxField;
export type RowsField = { type: "rows"; name: string; label: string; fields: SimpleField[]; min: number; max: number; addLabel: string };
export type FormField = SimpleField | RowsField;
export type FormSpec = { title: string; text: string; submit: string; fields: FormField[] };

export type SimpleValue = string | boolean;
export type RowValue = Record<string, SimpleValue>;
export type FormValues = Record<string, SimpleValue | RowValue[]>;

export type FormResult = { ok: true; spec: FormSpec } | { ok: false; reason: string };

export const MAX_FIELDS = 40;
export const MAX_ROWS = 50;
const MAX_TEXT = 2000;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, limit = 200) => (typeof value === "string" ? plainText(value, limit) : "");
const fieldName = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

function simpleField(value: unknown): SimpleField | string {
  if (!isRecord(value)) {
    return "A form field must be an object.";
  }
  const name = value.name;
  if (typeof name !== "string" || !fieldName.test(name)) {
    return "A form field needs a name made of letters, digits, and underscores.";
  }
  const label = text(value.label) || name;
  if (value.type === "text" || value.type === "email" || value.type === "multiline") {
    return { type: value.type, name, label, value: text(value.value, MAX_TEXT), placeholder: text(value.placeholder), required: value.required === true };
  }
  if (value.type === "checkbox") {
    return { type: "checkbox", name, label, value: value.value === true };
  }
  if (value.type === "select") {
    const options = (Array.isArray(value.options) ? value.options : [])
      .filter(isRecord)
      .filter((option) => typeof option.value === "string")
      .slice(0, 200)
      .map((option) => ({ value: text(option.value), label: text(option.label) || text(option.value) }));
    if (!options.length) {
      return `The “${name}” field needs at least one option.`;
    }
    const chosen = text(value.value);
    return { type: "select", name, label, options, value: options.some((option) => option.value === chosen) ? chosen : options[0].value };
  }
  return `The “${name}” field has a type Clumsy doesn't know.`;
}

function formField(value: unknown): FormField | string {
  if (!isRecord(value) || value.type !== "rows") {
    return simpleField(value);
  }
  const name = value.name;
  if (typeof name !== "string" || !fieldName.test(name)) {
    return "A form field needs a name made of letters, digits, and underscores.";
  }
  const fields = (Array.isArray(value.fields) ? value.fields : []).slice(0, 6).map(simpleField);
  const problem = fields.find((field): field is string => typeof field === "string");
  if (problem) {
    return problem;
  }
  if (!fields.length || new Set((fields as SimpleField[]).map((field) => field.name)).size !== fields.length) {
    return `The “${name}” rows need fields with different names.`;
  }
  const count = (candidate: unknown, fallback: number) => (typeof candidate === "number" && Number.isInteger(candidate) ? Math.min(Math.max(candidate, 0), MAX_ROWS) : fallback);
  const min = count(value.min, 0);
  return { type: "rows", name, label: text(value.label) || name, fields: fields as SimpleField[], min, max: Math.max(count(value.max, MAX_ROWS), min, 1), addLabel: text(value.addLabel, 40) || "Add" };
}

export function cleanFormSpec(value: unknown): FormResult {
  if (!isRecord(value) || !Array.isArray(value.fields) || !value.fields.length) {
    return { ok: false, reason: "clumsy.ui.form needs a list of fields." };
  }
  if (value.fields.length > MAX_FIELDS) {
    return { ok: false, reason: `A form can have at most ${MAX_FIELDS} fields.` };
  }
  const fields = value.fields.map(formField);
  const problem = fields.find((field): field is string => typeof field === "string");
  if (problem) {
    return { ok: false, reason: problem };
  }
  if (new Set((fields as FormField[]).map((field) => field.name)).size !== fields.length) {
    return { ok: false, reason: "Form fields need different names." };
  }
  return { ok: true, spec: { title: text(value.title, 80), text: text(value.text, 500), submit: text(value.submit, 30) || "OK", fields: fields as FormField[] } };
}

export const emptyRow = (field: RowsField): RowValue => Object.fromEntries(field.fields.map((inner) => [inner.name, inner.value]));

export const initialValues = (spec: FormSpec): FormValues =>
  Object.fromEntries(spec.fields.map((field) => [field.name, field.type === "rows" ? Array.from({ length: Math.max(field.min, 1) }, () => emptyRow(field)) : field.value]));

const emailLike = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function simpleProblem(field: SimpleField, value: SimpleValue | undefined) {
  if (field.type !== "text" && field.type !== "email" && field.type !== "multiline") {
    return null;
  }
  const typed = typeof value === "string" ? value.trim() : "";
  if (field.required && !typed) {
    return `${field.label} is needed.`;
  }
  return field.type === "email" && typed && !emailLike.test(typed) ? `${field.label} doesn't look like an email address.` : null;
}

export function formProblem(spec: FormSpec, values: FormValues): string | null {
  for (const field of spec.fields) {
    const value = values[field.name];
    if (field.type !== "rows") {
      const problem = simpleProblem(field, Array.isArray(value) ? undefined : value);
      if (problem) {
        return problem;
      }
      continue;
    }
    const rows = Array.isArray(value) ? value : [];
    if (rows.length < field.min) {
      return `${field.label} needs at least ${field.min}.`;
    }
    for (const row of rows) {
      const problem = field.fields.map((inner) => simpleProblem(inner, row[inner.name])).find(Boolean);
      if (problem) {
        return problem;
      }
    }
  }
  return null;
}
