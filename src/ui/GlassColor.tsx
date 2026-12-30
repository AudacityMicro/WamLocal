import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Job } from "../core/job";

const palette = [
  "#bf3644", "#ea7652", "#eda938", "#ffdf74", "#74ae65", "#218574",
  "#59cbd1", "#3089c9", "#2c4996", "#8058a1", "#d879a6", "#774431",
  "#ffffff", "#e9dcc0", "#a4b4b9", "#51616a", "#333840", "#101010",
];

export function jobColors(job: Job) {
  const colors = new Set<string>();
  for (const item of [...job.sheets, ...job.parts]) {
    if (item.glassColor) colors.add(item.glassColor.toLowerCase());
  }
  return [...colors];
}

export function GlassColor({ label, value, colors, onChange }: {
  label: string;
  value?: string;
  colors: string[];
  onChange: (value?: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect>();
  const [custom, setCustom] = useState("");
  const valid = /^#[\da-f]{6}$/i.test(custom);
  const dialog = useRef<HTMLDialogElement>(null);
  function choose(color?: string) {
    dialog.current?.close();
    onChange(color);
  }
  function swatches(options: string[]) {
    return <div className="glass-swatches">{options.map(color => (
      <button key={color} type="button" title={color} aria-label={color}
        aria-pressed={value?.toLowerCase() === color} style={{backgroundColor: color}}
        onClick={() => choose(color)} />
    ))}</div>;
  }
  return <>
    <button ref={trigger} type="button" className="glass-color" aria-label={label}
      title={label} aria-haspopup="dialog" onClick={() => {
        setCustom(value ?? "#3089c9");
        setAnchor(trigger.current!.getBoundingClientRect());
      }}>
      <span style={{ backgroundColor: value }} />
      {value?.toUpperCase() ?? "Set color"}
    </button>
    {anchor && createPortal(
      <dialog ref={node => {
        dialog.current = node;
        if (node && !node.open) node.showModal();
      }} className="glass-picker" aria-label={label}
        style={{left: Math.max(8, Math.min(anchor.left, window.innerWidth - 260)),
          top: Math.max(8, Math.min(anchor.bottom + 5, window.innerHeight - 395))}}
        onClose={() => setAnchor(undefined)}
        onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <div>
          <strong>{label}</strong>
          {colors.length > 0 && <><h4>Job colors</h4>{swatches(colors)}</>}
          <h4>Palette</h4>
          {swatches(palette)}
          <div className="glass-custom">
            <input aria-label="Custom color" type="color" value={valid ? custom : "#3089c9"} onChange={e => setCustom(e.target.value)} />
            <input aria-label="Hex color" value={custom} maxLength={7}
              onChange={e => setCustom("#" + e.target.value.replace(/^#/, ""))}
              onKeyDown={e => { if (e.key === "Enter" && valid) choose(custom); }} />
            <button disabled={!valid} onClick={() => choose(custom)}>Apply</button>
          </div>
          <div className="button-row">
            <button disabled={!value} onClick={() => choose()}>Clear color</button>
            <button onClick={() => dialog.current?.close()}>Cancel</button>
          </div>
        </div>
      </dialog>, document.body)}
  </>;
}
