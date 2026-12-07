import { useEffect, useRef, useState } from "react";
import { parseDepth } from "../lib/measure";

export function DepthField({ id, text, onChange }: { id?: string; text: string; onChange: (text: string, inches: number) => void }) {
  const [typed, setTyped] = useState(text);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) {
      setTyped(text);
    }
  }, [text]);

  const valid = parseDepth(typed) !== null;
  return (
    <input
      id={id}
      type="text"
      className="text-input depth-input"
      aria-label="Depth"
      aria-invalid={!valid || undefined}
      title={`A length such as 4", 1' 6", or 150 mm. A plain number is inches.`}
      autoComplete="off"
      spellCheck={false}
      value={typed}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        if (!valid) {
          setTyped(text);
        }
      }}
      onChange={(event) => {
        const next = event.target.value;
        setTyped(next);
        const inches = parseDepth(next);
        if (inches !== null) {
          onChange(next.trim(), inches);
        }
      }}
    />
  );
}
