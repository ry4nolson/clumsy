import { keyList } from "../lib/slideshow";

export function SlideshowKeys() {
  return (
    <div className="slideshow-keys">
      <h2>Slideshow keys</h2>
      <dl>
        {keyList.map(([keys, action]) => (
          <div key={keys}>
            <dt>{keys}</dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
