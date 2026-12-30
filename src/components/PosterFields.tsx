import { useEffect, useState } from "react";
import { amountFrom, CUSTOM_PAPER, lengthText, pointsPer, posterPapers, type PosterOrientation, type PosterPlan, type PosterSetup, type PosterSizing, type PosterUnit } from "../lib/posterPlan";

type NumberFieldProps = { id?: string; label?: string; value: number; onChange: (value: number) => void; unit?: PosterUnit };

const parsed = (text: string, unit?: PosterUnit) => (text.trim() ? Number(text.trim().replace(",", ".")) * (unit ? pointsPer[unit] : 1) : NaN);

function NumberField({ id, label, value, onChange, unit }: NumberFieldProps) {
  const shown = Number.isNaN(value) ? "" : unit ? lengthText(value, unit) : String(value);
  const [text, setText] = useState(shown);

  useEffect(() => {
    if (!Number.isNaN(value) && !(Math.abs(parsed(text, unit) - value) <= 1e-6)) {
      setText(shown);
    }
  }, [value, unit]);

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      className="text-input"
      aria-label={label}
      aria-invalid={Number.isNaN(value)}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onChange(parsed(event.target.value, unit));
      }}
    />
  );
}

type PosterFieldsProps = { setup: PosterSetup; plan: PosterPlan | undefined; severalPages: boolean; onChange: (next: Partial<PosterSetup>) => void };

const sizings: Array<[PosterSizing, string]> = [
  ["across", "Sheets across"],
  ["down", "Sheets down"],
  ["width", "Finished width"],
  ["height", "Finished height"],
  ["percent", "Scale (%)"],
];

export function PosterFields({ setup, plan, severalPages, onChange }: PosterFieldsProps) {
  const { sizing, unit, customPaper } = setup;
  const measured = sizing === "width" || sizing === "height";
  const check = (name: "cutMarks" | "labels" | "guide" | "skipBlank" | "onlyLarge", label: string) => (
    <label className="checkbox">
      <input type="checkbox" checked={setup[name]} onChange={(event) => onChange({ [name]: event.target.checked })} />
      {label}
    </label>
  );

  return (
    <>
      <label className="label-form-name" htmlFor="poster-sizing">
        Size
      </label>
      <div className="poster-pair">
        <select
          id="poster-sizing"
          className="text-input"
          value={sizing}
          onChange={(event) => {
            const next = event.target.value as PosterSizing;
            onChange({ sizing: next, amounts: plan ? { ...setup.amounts, [next]: amountFrom(plan, next) } : setup.amounts });
          }}
        >
          {sizings.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
        <NumberField
          key={sizing}
          label={sizings.find(([value]) => value === sizing)?.[1]}
          value={setup.amounts[sizing]}
          unit={measured ? unit : undefined}
          onChange={(value) => onChange({ amounts: { ...setup.amounts, [sizing]: value } })}
        />
      </div>
      <label className="label-form-name" htmlFor="poster-paper">
        Paper
      </label>
      <div className="poster-pair wide">
        <select id="poster-paper" className="text-input" value={setup.paper} onChange={(event) => onChange({ paper: event.target.value })}>
          {posterPapers.map((paper) => (
            <option key={paper.id} value={paper.id}>
              {paper.name}
            </option>
          ))}
          <option value={CUSTOM_PAPER}>Custom</option>
        </select>
        <select
          className="text-input"
          aria-label="Orientation"
          value={setup.orientation}
          onChange={(event) => onChange({ orientation: event.target.value as PosterOrientation })}
        >
          <option value="auto">Auto</option>
          <option value="portrait">Portrait</option>
          <option value="landscape">Landscape</option>
        </select>
      </div>
      {setup.paper === CUSTOM_PAPER && (
        <>
          <span className="label-form-name">Custom size</span>
          <div className="label-form-range">
            <NumberField label="Paper width" value={customPaper.width} unit={unit} onChange={(width) => onChange({ customPaper: { ...customPaper, width } })} />
            ×
            <NumberField label="Paper height" value={customPaper.height} unit={unit} onChange={(height) => onChange({ customPaper: { ...customPaper, height } })} />
            {unit}
          </div>
        </>
      )}
      <label className="label-form-name" htmlFor="poster-overlap">
        Overlap
      </label>
      <div className="label-form-range">
        <NumberField id="poster-overlap" value={setup.overlap} unit={unit} onChange={(overlap) => onChange({ overlap })} />
        <label className="label-form-name" htmlFor="poster-margin">
          Margin
        </label>
        <NumberField id="poster-margin" value={setup.margin} unit={unit} onChange={(margin) => onChange({ margin })} />
        <select className="text-input poster-unit" aria-label="Units" value={unit} onChange={(event) => onChange({ unit: event.target.value as PosterUnit })}>
          <option value="in">in</option>
          <option value="cm">cm</option>
        </select>
      </div>
      <label className="label-form-name" htmlFor="poster-align">
        Position
      </label>
      <select id="poster-align" className="text-input" value={setup.align} onChange={(event) => onChange({ align: event.target.value === "corner" ? "corner" : "center" })}>
        <option value="center">Centered on the sheets</option>
        <option value="corner">Top left, spare paper at the right and bottom</option>
      </select>
      <span className="label-form-name poster-checks-name">Print</span>
      <div className="poster-checks">
        {check("cutMarks", "Cut marks")}
        {check("labels", "Sheet numbers")}
        {check("guide", "Assembly guide")}
        {check("skipBlank", "Skip blank sheets")}
        {severalPages && check("onlyLarge", "Only split pages bigger than the paper")}
      </div>
    </>
  );
}
