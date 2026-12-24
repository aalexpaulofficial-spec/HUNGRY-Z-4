import { useEffect, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { ImagePlus, Minus, Move, Plus, RefreshCw, Trash2 } from "lucide-react";
import { cropArea, type EventLogoCrop } from "@/components/foodexa/FacultyEventLogo";
import { FACULTY_EVENT_LOGO_MAX_BYTES } from "@/lib/faculty-event-logos";

/** What the form will save: a new picture with its crop, the picture it already had, or none. */
export type EventImage = { file: File; url: string; crop: EventLogoCrop; size: { w: number; h: number } | null } | { saved: string } | null;

const TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX_ZOOM = 4;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const START: EventLogoCrop = { zoom: 1, x: 0.5, y: 0.5 };

/** Places the full picture so that the 16:10 frame shows exactly the part that will be saved. */
export function cropStyle(image: Exclude<EventImage, null | { saved: string }>) {
  if (!image.size) return { width: "100%", height: "100%", objectFit: "cover" as const };
  const { w, h } = image.size;
  const area = cropArea(w, h, image.crop);
  return { width: `${(w / area.w) * 100}%`, height: `${(h / area.h) * 100}%`, left: `${(-area.x / area.w) * 100}%`, top: `${(-area.y / area.h) * 100}%` };
}

export function EventImageField({ value, onChange }: { value: EventImage; onChange: (value: EventImage) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const latest = useRef(value);
  latest.current = value;

  function choose(file: File | undefined) {
    if (!file) return;
    if (!TYPES.includes(file.type)) return setError("Choose a JPG, PNG, WebP or AVIF picture.");
    if (file.size > FACULTY_EVENT_LOGO_MAX_BYTES) return setError("The picture must be 8 MB or smaller.");
    setError("");
    const url = URL.createObjectURL(file);
    onChange({ file, url, crop: START, size: null });
    const probe = new Image();
    probe.onload = () => {
      const now = latest.current;
      if (now && "file" in now && now.url === url) onChange({ ...now, size: { w: probe.naturalWidth, h: probe.naturalHeight } });
    };
    probe.onerror = () => { setError("This picture could not be opened. Choose another one."); onChange(null); };
    probe.src = url;
  }
  function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    choose(event.dataTransfer.files[0]);
  }

  return <div className="hzev-image">
    <input ref={input} type="file" accept={TYPES.join(",")} aria-label="Event picture" className="sr-only" tabIndex={-1} onChange={(event) => { choose(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
    {!value ? <button type="button" className={`hzev-drop${over ? " is-over" : ""}`} onClick={() => input.current?.click()} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <span><ImagePlus aria-hidden="true" /></span><b>Add an event picture</b><small>Tap to choose, or drop it here</small><small>Best size 1200 × 750 · up to 8 MB</small>
    </button> : <>
      {"file" in value ? <CropFrame image={value} onCrop={(crop) => onChange({ ...value, crop })} /> : <div className="hzev-picture"><img src={value.saved} alt="Your event" /></div>}
      <div className="hzev-image-actions">
        <button type="button" onClick={() => input.current?.click()}><RefreshCw aria-hidden="true" />Replace</button>
        <button type="button" onClick={() => { setError(""); onChange(null); }}><Trash2 aria-hidden="true" />Remove</button>
      </div>
    </>}
    {error && <p role="alert" className="hzev-field-error">{error}</p>}
  </div>;
}

function CropFrame({ image, onCrop }: { image: Exclude<EventImage, null | { saved: string }>; onCrop: (crop: EventLogoCrop) => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const crop = useRef(image.crop);
  crop.current = image.crop;
  const { size } = image;

  const set = (next: Partial<EventLogoCrop>) => {
    const merged = { ...crop.current, ...next };
    crop.current = { zoom: clamp(merged.zoom, 1, MAX_ZOOM), x: clamp(merged.x, 0, 1), y: clamp(merged.y, 0, 1) };
    onCrop(crop.current);
  };
  /** Moves the picture by screen pixels, so it stays under the finger at every zoom. */
  function pan(dx: number, dy: number) {
    const box = frame.current?.getBoundingClientRect();
    if (!size || !box?.width) return;
    const area = cropArea(size.w, size.h, crop.current);
    const spareX = size.w - area.w, spareY = size.h - area.h;
    set({ x: spareX > 0.5 ? crop.current.x - (dx / box.width) * area.w / spareX : 0.5, y: spareY > 0.5 ? crop.current.y - (dy / box.height) * area.h / spareY : 0.5 });
  }
  const spread = () => { const [a, b] = [...fingers.current.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  function move(event: PointerEvent) {
    const before = fingers.current.get(event.pointerId);
    if (!before) return;
    const gap = spread();
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size > 1) { if (gap > 0) set({ zoom: crop.current.zoom * (spread() / gap) }); }
    else pan(event.clientX - before.x, event.clientY - before.y);
  }
  const lift = (event: PointerEvent) => { fingers.current.delete(event.pointerId); };
  // The wheel zooms the picture instead of scrolling the page, which React's own wheel handler cannot prevent.
  const zoomBy = useRef((_: number) => {});
  zoomBy.current = (factor) => set({ zoom: crop.current.zoom * factor });
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => { event.preventDefault(); zoomBy.current(event.deltaY < 0 ? 1.08 : 1 / 1.08); };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  return <>
    <div ref={frame} className="hzev-picture hzev-crop" role="group" tabIndex={0} aria-label="Move the picture: drag it, or use the arrow keys"
      onPointerDown={(event) => { event.currentTarget.setPointerCapture?.(event.pointerId); fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); }}
      onPointerMove={move} onPointerUp={lift} onPointerCancel={lift}
      onKeyDown={(event) => {
        const step = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[event.key];
        if (step) { event.preventDefault(); pan(step[0]!, step[1]!); }
      }}>
      <img src={image.url} alt="" draggable={false} style={cropStyle(image)} />
      <span className="hzev-crop-hint"><Move aria-hidden="true" />Drag to move</span>
    </div>
    <div className="hzev-zoom">
      <button type="button" aria-label="Zoom out" disabled={image.crop.zoom <= 1} onClick={() => set({ zoom: image.crop.zoom - 0.25 })}><Minus aria-hidden="true" /></button>
      <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={image.crop.zoom} aria-label="Zoom" onChange={(event) => set({ zoom: Number(event.currentTarget.value) })} />
      <button type="button" aria-label="Zoom in" disabled={image.crop.zoom >= MAX_ZOOM} onClick={() => set({ zoom: image.crop.zoom + 0.25 })}><Plus aria-hidden="true" /></button>
    </div>
  </>;
}
