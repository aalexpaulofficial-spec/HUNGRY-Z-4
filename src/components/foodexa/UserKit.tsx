import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, type PanInfo } from "motion/react";
import { ChevronLeft } from "lucide-react";
import burger from "@/assets/oz-burger.webp";
import bowl from "@/assets/oz-bowl.webp";
import plate from "@/assets/oz-plate.webp";
import { cn } from "@/lib/utils";

// Shared pieces of the Student / Faculty / Guest design: page headers, onboarding, hero art and illustrations.

export const USER_ART = { burger, bowl, plate };

/** Centred page title with a round back button, used by every inner page. */
export function PageHead({ title, onBack, right, tone = "light", as: Title = "h2", noTranslate }: { title: string; onBack: () => void; right?: ReactNode; tone?: "light" | "red"; as?: "h1" | "h2"; noTranslate?: boolean }) {
  return (
    <header className={cn("oz-head", tone === "red" && "is-red")}>
      <button type="button" onClick={onBack} aria-label="Back" className="oz-round rd-sheet-close"><ChevronLeft aria-hidden="true" /></button>
      <Title data-no-translate={noTranslate || undefined}>{title}</Title>
      <span className="oz-head-right">{right}</span>
    </header>
  );
}

/** Sauce splash drawn behind the food. */
export function SauceSplash({ className, tone = "#ffb02e" }: { className?: string; tone?: string }) {
  return (
    <svg viewBox="0 0 400 400" className={className} aria-hidden="true" fill={tone}>
      <path d="M52 250C18 196 40 118 96 86c40-23 74-6 118-28 38-19 60-52 104-50 20 1 30 12 24 22-7 12-28 8-38 22-9 13 6 22 24 24 26 3 44 22 50 48 9 40-16 74-10 116 4 26 14 40 4 52-12 14-30-2-44 10-58 50-214 40-276-52z" />
      <path d="M96 86c40-23 74-6 118-28 38-19 60-52 104-50-34 10-46 44-88 66-40 20-78 8-112 34-40 30-56 84-44 130C44 190 56 110 96 86z" fill="#fff" opacity=".28" />
      <circle cx="362" cy="56" r="7" /><circle cx="384" cy="92" r="4" /><circle cx="352" cy="22" r="4" /><circle cx="24" cy="112" r="6" /><circle cx="44" cy="74" r="3.500" /><circle cx="16" cy="286" r="5" /><circle cx="376" cy="300" r="6" /><circle cx="392" cy="268" r="3" />
    </svg>
  );
}

const SLIDES = [
  { title: ["Step Into", "Flavor World"], art: burger, kind: "burger" },
  { title: ["Good Flavor", "Finds You"], art: bowl, kind: "bowl" },
  { title: ["Skip The", "Long Queue"], art: plate, kind: "plate" },
] as const;

/** First screen: three story-style slides. Tap the sides or swipe to move; it also advances by itself. */
export function Onboarding({ onStart, onLogin, onPrivacy, onTerms, corner, labels = { start: "Get Started", login: "I already have an account" } }: { onStart: () => void; onLogin: () => void; onPrivacy: () => void; onTerms: () => void; corner?: ReactNode; labels?: { start: string; login: string } }) {
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const slide = SLIDES[index]!;
  const move = (step: number) => setIndex((i) => (i + step + SLIDES.length) % SLIDES.length);
  useEffect(() => {
    if (held || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => move(1), 5200);
    return () => window.clearTimeout(timer);
  }, [index, held]);
  return (
    <main className="oz-onboard" data-kind={slide.kind}>
      <div className="oz-bars" role="group" aria-label="Introduction">
        {SLIDES.map((s, i) => (
          <button key={s.kind} type="button" aria-label={`Slide ${i + 1} of ${SLIDES.length}`} aria-current={i === index ? "step" : undefined} onClick={() => setIndex(i)}>
            <i key={i === index ? `on-${index}` : "off"} data-state={i < index ? "done" : i === index ? "now" : "next"} className={cn(held && "is-held")} />
          </button>
        ))}
      </div>
      {corner && <div className="oz-corner">{corner}</div>}
      <motion.div
        className="oz-stage"
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        onPointerDown={() => setHeld(true)}
        onPointerUp={() => setHeld(false)}
        onPointerCancel={() => setHeld(false)}
        onDragEnd={(_event, info: PanInfo) => { setHeld(false); if (Math.abs(info.offset.x) > 50) move(info.offset.x < 0 ? 1 : -1); }}
      >
        <AnimatePresence mode="wait">
          <motion.div key={slide.kind} className="oz-slide" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
            <motion.h1 className="oz-display" initial={{ y: 26, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}>{slide.title[0]}<br />{slide.title[1]}</motion.h1>
            <motion.div className="oz-stage-art" initial={{ y: 60, scale: 0.86, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} transition={{ duration: 0.7, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}>
              <span className="oz-drops" aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>
              <img src={slide.art} alt="" draggable={false} />
            </motion.div>
          </motion.div>
        </AnimatePresence>
      </motion.div>
      <div className="oz-onboard-actions">
        <button type="button" className="oz-btn-blush" onClick={onStart}>{labels.start}</button>
        <button type="button" className="oz-btn-ghost" onClick={onLogin}>{labels.login}</button>
        <p>By continuing with Email or Google, you confirm that you accept our <button type="button" onClick={onTerms}>Terms of Service</button> and <button type="button" onClick={onPrivacy}>Privacy Policy</button>.</p>
      </div>
    </main>
  );
}

/** Red header with the display headline above the white form sheet (Login, Create Account, Campus Code, Reset Password). */
export function AuthFrame({ headline, back, children, foot }: { headline: [string, string]; back: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="oz-auth">
      <div className="oz-auth-top">
        <div className="oz-auth-bar">{back}<img src="/hungryz-logo-h.webp" alt="HUNGRY Z" /></div>
        <p className="oz-display" aria-hidden="true">{headline[0]}<br />{headline[1]}</p>
        <img className="oz-auth-art" src={burger} alt="" />
      </div>
      <main className="oz-auth-sheet"><div>{children}{foot}</div></main>
    </div>
  );
}

/** Open gift-box illustration with confetti for a confirmed order. */
export function ConfirmedBoxArt({ className }: { className?: string }) {
  const line = { stroke: "#2b1a16", strokeWidth: 2.400, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
  return (
    <svg viewBox="0 0 260 230" className={className} aria-hidden="true" fill="none">
      <g className="oz-box-confetti">
        <path d="M66 34c14-10 20 6 8 8s-6 14 6 8 10 10 0 10" stroke="#7a5cf0" strokeWidth="2.600" strokeLinecap="round" />
        <path d="m176 22 3 9 9 3-9 3-3 9-3-9-9-3 9-3z" stroke="#f0a020" strokeWidth="2.200" strokeLinejoin="round" />
        <path d="M206 60l8-6M212 72l10-1M196 46l3-9" {...line} />
        <path d="M46 76l-9-5M42 90l-11 1" {...line} />
        <path d="m216 176 2.600 8 8 2.600-8 2.600-2.600 8-2.600-8-8-2.600 8-2.600z" {...line} />
        <path d="M40 170l-6 6M50 178l-3 8" {...line} />
        <circle cx="100" cy="28" r="3" fill="#2fb36d" /><circle cx="150" cy="44" r="2.600" fill="#e8411c" /><circle cx="222" cy="112" r="3" fill="#f0a020" />
      </g>
      <path d="M68 108v78c0 5 3 8 7 9l55 15 55-15c4-1 7-4 7-9v-78z" fill="#e8411c" {...line} />
      <path d="M130 128v82l55-15c4-1 7-4 7-9v-78z" fill="#d22f0c" {...line} />
      <path d="m68 108 62-20 62 20-62 20z" fill="#7a1a06" {...line} />
      <path d="M130 142v26M130 182v3" stroke="#fff" strokeWidth="2.600" strokeLinecap="round" />
      <path d="m68 108-26-22 56-24 32 26zM192 108l26-22-56-24-32 26z" fill="#fff" {...line} />
      <path d="m68 108-22 28 62 20 22-28zM192 108l22 28-62 20-22-28z" fill="#fff" {...line} />
    </svg>
  );
}

/** Stylised campus map (decoration only, not a real map). */
export function CampusMapArt({ className, label }: { className?: string; label?: string }) {
  return (
    <div className={cn("oz-map", className)} aria-hidden={label ? undefined : true}>
      <svg viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="400" height="260" fill="#eef0ec" />
        <path d="M-10 200c60-30 90 10 150 40v40H-10zM290-10h130v90c-50 14-110-20-130-90z" fill="#cfe8c8" />
        <path d="M250 270c10-50 70-60 160-50v60H250z" fill="#bfe0f2" />
        <g fill="#e1e3de"><rect x="40" y="34" width="62" height="42" rx="5" /><rect x="122" y="30" width="44" height="58" rx="5" /><rect x="36" y="112" width="50" height="46" rx="5" /><rect x="218" y="44" width="54" height="34" rx="5" /><rect x="306" y="112" width="58" height="42" rx="5" /><rect x="126" y="160" width="60" height="40" rx="5" /><rect x="222" y="164" width="52" height="34" rx="5" /></g>
        <g stroke="#fff" strokeWidth="11" strokeLinecap="round" fill="none"><path d="M-10 96h420M194-10v280M-10 216l214-30 206 34M108-10l-8 106 14 90-10 90M296-10l-10 106 16 100 8 80" /></g>
        <g stroke="#f7d98b" strokeWidth="5" fill="none"><path d="M-10 96h420" /></g>
        <path className="oz-map-route" d="M58 214l46-8 2-20-6-90h94v44" stroke="#0d0d0d" strokeWidth="4.500" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <circle cx="58" cy="214" r="9" fill="#0d0d0d" /><circle cx="58" cy="214" r="3.500" fill="#fff" />
        <g className="oz-map-pin"><ellipse cx="194" cy="146" rx="10" ry="3.500" fill="#000" opacity=".22" /><path d="M194 144c-15-19-22-28-22-39a22 22 0 0 1 44 0c0 11-7 20-22 39z" fill="#d92400" /><circle cx="194" cy="105" r="8" fill="#fff" /></g>
      </svg>
      {label && <span className="sr-only">{label}</span>}
    </div>
  );
}

/** The soft grey circle that follows every tap. */
export function TapRipple() {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const show = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!layer.current || !target?.closest?.(".hz-customer-app, .oz-page, .hz-rd-portal") || !target.closest("button, a, [role='button'], label, select")) return;
      const dot = document.createElement("i");
      dot.style.left = `${event.clientX}px`;
      dot.style.top = `${event.clientY}px`;
      dot.addEventListener("animationend", () => dot.remove());
      window.setTimeout(() => dot.remove(), 900);
      layer.current.append(dot);
    };
    window.addEventListener("pointerdown", show, { passive: true });
    return () => window.removeEventListener("pointerdown", show);
  }, []);
  return <div ref={layer} className="oz-taps" aria-hidden="true" />;
}
