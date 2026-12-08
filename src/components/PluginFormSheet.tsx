import { useEffect, useRef, useState } from "react";
import { emptyRow, type FormValues, formProblem, initialValues, type RowsField, type RowValue, type SimpleField, type SimpleValue } from "../lib/plugins/form";
import type { FormRequest } from "../lib/plugins/uiStore";
import "./Plugins.css";

type FieldProps = { field: SimpleField; id: string; value: SimpleValue | undefined; onChange: (value: SimpleValue) => void; bare?: boolean };

function Field({ field, id, value, onChange, bare }: FieldProps) {
  if (field.type === "checkbox") {
    return (
      <label className="checkbox plugin-form-check">
        <input id={id} type="checkbox" checked={value === true} onChange={(event) => onChange(event.target.checked)} />
        {field.label}
      </label>
    );
  }
  const text = typeof value === "string" ? value : "";
  const shared = { id, className: "text-input", value: text, "aria-label": bare ? field.label : undefined };
  if (field.type === "select") {
    return (
      <select {...shared} onChange={(event) => onChange(event.target.value)}>
        {field.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }
  if (field.type === "multiline") {
    return <textarea {...shared} className="text-input plugin-form-area" rows={4} placeholder={field.placeholder || (bare ? field.label : "")} onChange={(event) => onChange(event.target.value)} />;
  }
  return (
    <input
      {...shared}
      type={field.type === "email" ? "email" : "text"}
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      placeholder={field.placeholder || (bare ? field.label : "")}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function Rows({ field, rows, onChange }: { field: RowsField; rows: RowValue[]; onChange: (rows: RowValue[]) => void }) {
  return (
    <fieldset className="plugin-form-rows">
      <legend>{field.label}</legend>
      {rows.map((row, index) => (
        <div key={index} className="plugin-form-row">
          {field.fields.map((inner) => (
            <Field
              key={inner.name}
              bare
              field={inner}
              id={`plugin-form-${field.name}-${index}-${inner.name}`}
              value={row[inner.name]}
              onChange={(value) => onChange(rows.map((other, at) => (at === index ? { ...other, [inner.name]: value } : other)))}
            />
          ))}
          <button type="button" className="button small" disabled={rows.length <= field.min} onClick={() => onChange(rows.filter((_, at) => at !== index))}>
            Remove
          </button>
        </div>
      ))}
      <button type="button" className="button small" disabled={rows.length >= field.max} onClick={() => onChange([...rows, emptyRow(field)])}>
        {field.addLabel}
      </button>
    </fieldset>
  );
}

export function PluginFormSheet({ request }: { request: FormRequest | null }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<FormValues>({});
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (request && dialog) {
      setValues(initialValues(request.spec));
      setProblem(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (!request && dialog?.open) {
      dialog.close();
    }
  }, [request]);

  const spec = request?.spec;
  const set = (name: string, value: FormValues[string]) => setValues((current) => ({ ...current, [name]: value }));

  return (
    <dialog
      ref={dialogRef}
      className="dialog sheet plugin-form"
      onCancel={(event) => {
        event.preventDefault();
        request?.answer(null);
      }}
    >
      {request && spec && (
        <form
          method="dialog"
          onSubmit={(event) => {
            event.preventDefault();
            const found = formProblem(spec, values);
            setProblem(found);
            if (!found) {
              request.answer(values);
            }
          }}
        >
          <h2>{spec.title || request.pluginName}</h2>
          <p className="dialog-hint">From the “{request.pluginName}” plugin.</p>
          {spec.text && <p className="dialog-hint">{spec.text}</p>}
          <div className="plugin-form-fields">
            {spec.fields.map((field) => {
              const value = values[field.name];
              if (field.type === "rows") {
                return <Rows key={field.name} field={field} rows={Array.isArray(value) ? value : []} onChange={(rows) => set(field.name, rows)} />;
              }
              const id = `plugin-form-${field.name}`;
              return (
                <div key={field.name} className="plugin-form-field">
                  {field.type !== "checkbox" && (
                    <label className="label-form-name" htmlFor={id}>
                      {field.label}
                    </label>
                  )}
                  <Field field={field} id={id} value={Array.isArray(value) ? undefined : value} onChange={(next) => set(field.name, next)} />
                </div>
              );
            })}
          </div>
          {problem && <p className="plugin-problem">{problem}</p>}
          <div className="dialog-actions">
            <span className="spacer" />
            <button type="button" className="button" onClick={() => request.answer(null)}>
              Cancel
            </button>
            <button type="submit" className="button primary">
              {spec.submit}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
