import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

// Real food photography from Unsplash (Unsplash License, free for commercial use), served as
// cropped, compressed WebP from Unsplash's image CDN.
const photo = (id: string, w: number, h: number) => `https://images.unsplash.com/${id}?w=${w}&h=${h}&fit=crop&fm=webp&q=78`;
const P = {
  thali: "photo-1742281258189-3b933879867a",
  dosa: "photo-1668236543090-82eba5ee5976",
  burger: "photo-1520072959219-c595dc870360",
  pizza: "photo-1574071318508-1cdbab80d002",
  paneer: "photo-1742599361539-f096753d1100",
  biryani: "photo-1697155406055-2db32d47ca07",
  coldCoffee: "photo-1761673930163-8d3d6d73cd7a",
};

export const WELCOME_SLIDES = [
  { src: photo(P.thali, 800, 980), title: "The Campus Thali" },
  { src: photo(P.dosa, 800, 980), title: "Crispy Masala Dosa" },
  { src: photo(P.burger, 800, 980), title: "Loaded Veg Burger" },
  { src: photo(P.pizza, 800, 980), title: "Margherita Pizza" },
  { src: photo(P.paneer, 800, 980), title: "Paneer Butter Masala" },
  { src: photo(P.coldCoffee, 800, 980), title: "Cold Coffee" },
];

const TICKER = [
  { src: photo(P.dosa, 96, 96), label: "South Indian" },
  { src: photo(P.burger, 96, 96), label: "Burgers" },
  { src: photo(P.pizza, 96, 96), label: "Pizza" },
  { src: photo(P.biryani, 96, 96), label: "Biryani" },
  { src: photo(P.coldCoffee, 96, 96), label: "Coffee" },
  { src: photo(P.thali, 96, 96), label: "Meals" },
];

/** Diagonal category band with a slow marquee. Decorative. */
export function FoodTicker({ className }: { className?: string }) {
  const items = [...TICKER, ...TICKER];
  return (
    <div className={cn("hz-a5-ticker", className)} aria-hidden="true">
      <div className="hz-a5-ticker-track">
        {items.map((item, index) => (
          <span key={index} className="hz-a5-ticker-item">
            <img src={item.src} alt="" />
            {item.label}
            <i />
          </span>
        ))}
      </div>
    </div>
  );
}

/** Swipeable food carousel: rounded centre card with partially visible neighbours. */
export function FoodCarousel({ compact = false, label = "Featured food" }: { compact?: boolean; label?: string }) {
  const count = WELCOME_SLIDES.length;
  const [index, setIndex] = useState(0);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);
  const paused = useRef(false);
  const width = useRef(1);

  const go = useCallback((step: number) => setIndex((value) => (value + step + count) % count), [count]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => { if (!paused.current) go(1); }, 3800);
    return () => window.clearInterval(timer);
  }, [go]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    start.current = event.clientX;
    width.current = event.currentTarget.clientWidth || 1;
    paused.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (start.current == null) return;
    setDrag(event.clientX - start.current);
  };
  const finish = () => {
    if (start.current == null) return;
    if (Math.abs(drag) > 40) go(drag < 0 ? 1 : -1);
    start.current = null;
    setDrag(0);
    window.setTimeout(() => { paused.current = false; }, 2500);
  };

  return (
    <div
      className={cn("hz-a5-carousel", compact && "is-compact", drag !== 0 && "is-dragging")}
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(event) => { if (event.key === "ArrowRight") go(1); if (event.key === "ArrowLeft") go(-1); }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onPointerLeave={finish}
    >
      {WELCOME_SLIDES.map((slide, i) => {
        let offset = i - index;
        if (offset > count / 2) offset -= count;
        if (offset < -count / 2) offset += count;
        const shift = (drag / width.current) * 1.6;
        const position = offset + shift;
        const hidden = Math.abs(offset) > 1;
        return (
          <figure
            key={slide.title}
            className={cn("hz-a5-slide", offset === 0 && "is-active")}
            aria-hidden={offset !== 0}
            style={{
              "--p": position,
              "--abs": Math.min(Math.abs(position), 1.6),
              opacity: hidden ? 0 : 1,
              zIndex: 10 - Math.abs(offset),
            } as React.CSSProperties}
          >
            <img src={slide.src} alt={offset === 0 ? slide.title : ""} draggable={false} loading={i < 3 ? "eager" : "lazy"} />
            {!compact && <figcaption>{slide.title}</figcaption>}
          </figure>
        );
      })}
      <div className="hz-a5-carousel-dots" aria-hidden="true">
        {WELCOME_SLIDES.map((slide, i) => <i key={slide.title} className={i === index ? "is-on" : undefined} />)}
      </div>
    </div>
  );
}

/** "Start — Swipe To Explore" slider. Drag the orange knob to the end, or press it. */
export function SwipeToStart({ onComplete, label, startLabel }: { onComplete: () => void; label: string; startLabel: string }) {
  const track = useRef<HTMLDivElement>(null);
  const start = useRef<number | null>(null);
  const [x, setX] = useState(0);
  const [done, setDone] = useState(false);

  const max = () => {
    const el = track.current;
    if (!el) return 1;
    const knob = el.querySelector<HTMLElement>(".hz-a5-swipe-knob");
    return Math.max(1, el.clientWidth - (knob?.offsetWidth ?? 56) - 12);
  };
  const complete = () => {
    setDone(true);
    setX(max());
    window.setTimeout(onComplete, 260);
  };

  return (
    <div ref={track} className={cn("hz-a5-swipe", start.current != null && "is-dragging", done && "is-done")} style={{ "--x": `${x}px`, "--progress": x / max() } as React.CSSProperties}>
      <span className="hz-a5-swipe-fill" aria-hidden="true" />
      <span className="hz-a5-swipe-label" aria-hidden="true">{label}</span>
      <span className="hz-a5-swipe-arrows" aria-hidden="true"><ChevronRight /><ChevronRight /><ChevronRight /></span>
      <button
        type="button"
        className="hz-a5-swipe-knob"
        aria-label={`${startLabel} — ${label}`}
        onClick={() => { if (!done && x < 8) complete(); }}
        onPointerDown={(event) => { if (done) return; start.current = event.clientX - x; event.currentTarget.setPointerCapture?.(event.pointerId); }}
        onPointerMove={(event) => { if (start.current == null) return; setX(Math.min(max(), Math.max(0, event.clientX - start.current))); }}
        onPointerUp={() => {
          if (start.current == null) return;
          start.current = null;
          if (x > max() * 0.7) complete(); else setX(0);
        }}
        onPointerCancel={() => { start.current = null; setX(0); }}
      >
        {startLabel}
      </button>
    </div>
  );
}
