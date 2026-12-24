import type { ReactNode } from "react";
import { eventCategory, type EventCategory } from "@/lib/faculty-event-flow";

/** Our own drawings, one for each kind of event. An event without a picture shows its drawing, never a photo of unrelated food. */
const R = "#d92400", D = "#8f1500", W = "#fff", N = "#2b1a16", S = "#f4c9a4", S2 = "#a8694a", Y = "#ffb545", P = "#ffd9cf";

const person = (x: number, y: number, coat: string, skin = S, hair = N) => <g key={`${x}-${y}`}>
  <path d={`M${x - 19} ${y + 44}v-9a19 17 0 0 1 38 0v9z`} fill={coat} /><circle cx={x} cy={y} r="12" fill={skin} /><path d={`M${x - 12.500} ${y}a12.500 12.500 0 0 1 25 0q-6-7-13-7t-12 7z`} fill={hair} />
</g>;

const ART: Record<EventCategory, { back: string; art: ReactNode }> = {
  seminar: { back: "#ffe3d8", art: <>
    <rect x="58" y="24" width="150" height="88" rx="8" fill={W} /><rect x="58" y="24" width="150" height="14" rx="7" fill={R} />
    <path d="M78 98V78h16v20zm26 0V62h16v36zm26 0V70h16v28z" fill="#f3a08b" /><path d="M160 56h34M160 68h34M160 80h22" stroke="#e8cfc6" strokeWidth="5" strokeLinecap="round" />
    <path d="M248 112h44l-6 62h-32z" fill={D} /><rect x="242" y="104" width="56" height="11" rx="5.500" fill={R} />
    {person(270, 66, N)}<path d="M252 104q0-16-8-22" stroke={N} strokeWidth="3" fill="none" strokeLinecap="round" /><circle cx="243" cy="80" r="4.500" fill={N} />
    {[44, 98, 152, 206].map((x, i) => person(x, 152, [R, N, "#f08a72", D][i]!, i % 2 ? S2 : S))}
  </> },
  workshop: { back: "#ffeccd", art: <>
    <circle cx="66" cy="54" r="27" fill="none" stroke={R} strokeWidth="13" strokeDasharray="13.200 8" /><circle cx="66" cy="54" r="20" fill={R} /><circle cx="66" cy="54" r="8" fill="#ffeccd" />
    <circle cx="106" cy="84" r="14" fill="none" stroke={Y} strokeWidth="8" strokeDasharray="8 6.700" /><circle cx="106" cy="84" r="9" fill={Y} />
    <rect x="22" y="146" width="276" height="13" rx="6.500" fill={D} /><path d="M46 159h11v41H46zm217 0h11v41h-11z" fill={D} />
    <rect x="124" y="92" width="86" height="50" rx="6" fill={N} /><rect x="130" y="98" width="74" height="38" rx="3" fill={W} /><path d="m152 108-9 9 9 9m30-18 9 9-9 9m-11-21-7 24" stroke={R} strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" /><rect x="112" y="140" width="110" height="7" rx="3.500" fill="#6d4a40" />
    <path d="m240 36 16-9 38 66-16 9z" fill={Y} /><path d="m240 36 16-9-4-8q-2-4-6-2l-8 5q-4 2-2 6z" fill={R} /><path d="m278 102 16-9 3 23z" fill={S} /><path d="m290 104 4-2 3 14z" fill={N} />
    <path d="M52 146v-22h24v22z" fill={W} /><path d="M76 129h7q5 0 5 5t-5 5h-7" stroke={W} strokeWidth="4" fill="none" />
  </> },
  meeting: { back: "#f6e2da", art: <>
    {person(160, 62, R)}{person(88, 78, N, S2)}{person(232, 78, "#f08a72", S, "#6b3a22")}
    <ellipse cx="160" cy="142" rx="118" ry="36" fill={D} /><ellipse cx="160" cy="134" rx="118" ry="36" fill="#c98a6c" />
    <path d="m104 124 26-4 5 16-27 5zm87-5 27 4-4 17-28-5z" fill={W} /><path d="m111 128 14-2m-12 7 15-3m70-4 14 2m-15 5 14 2" stroke="#e0b9a9" strokeWidth="3" strokeLinecap="round" /><circle cx="160" cy="146" r="8" fill={W} /><circle cx="160" cy="146" r="4.500" fill="#7a4026" />
    <path d="M186 16h50a9 9 0 0 1 9 9v16a9 9 0 0 1-9 9h-34l-10 10v-10h-6a9 9 0 0 1-9-9V25a9 9 0 0 1 9-9z" fill={W} /><circle cx="197" cy="33" r="4" fill={R} /><circle cx="211" cy="33" r="4" fill={R} /><circle cx="225" cy="33" r="4" fill={R} />
    {person(52, 142, "#f0a58f", S, "#6b3a22")}{person(268, 142, N, S2)}
  </> },
  cultural: { back: "#5c0f05", art: <>
    <path d="M0 158h320v42H0z" fill="#d98b4a" /><path d="M0 158h320v8H0z" fill="#b96c30" /><ellipse cx="160" cy="172" rx="84" ry="14" fill="#ffd98f" /><path d="M118 0h84l42 172H76z" fill="#ffe6ab" opacity=".22" />
    <path d="M0 0h84q0 88-40 158H0zm320 0h-84q0 88 40 158h44z" fill={R} /><path d="M26 0q0 88-12 158M54 0q0 88-26 158M294 0q0 88 12 158M266 0q0 88 26 158" stroke={D} strokeWidth="5" fill="none" />
    <path d="M0 0h320v18q-20 18-40 0-20 18-40 0-20 18-40 0-20 18-40 0-20 18-40 0-20 18-40 0-20 18-40 0-20 18-40 0z" fill="#f04e2a" />
    <circle cx="160" cy="70" r="13" fill={S2} /><path d="M146 70a14 14 0 0 1 28 0l-4-6h-20z" fill={N} /><circle cx="172" cy="56" r="6" fill={N} />
    <path d="M150 84h20l8 36 24 46h-84l24-46z" fill={Y} /><path d="M118 166h84l-4-9h-76z" fill={R} /><path d="M152 92q-26-2-30-32m46 32q28 0 32-30" stroke={S2} strokeWidth="8" fill="none" strokeLinecap="round" />
    <path d="M98 66V44l18-5v22M222 70V48l18-5v22" stroke={W} strokeWidth="4" fill="none" /><g fill={W}><ellipse cx="93" cy="67" rx="6" ry="5" /><ellipse cx="111" cy="62" rx="6" ry="5" /><ellipse cx="217" cy="71" rx="6" ry="5" /><ellipse cx="235" cy="66" rx="6" ry="5" /></g>
  </> },
  festival: { back: "#ffd0b0", art: <>
    <path d="M-6 20q84 34 166 10t166 0" stroke={N} strokeWidth="3" fill="none" />{[[18, 29], [58, 40], [100, 42], [142, 35], [186, 25], [230, 21], [274, 25]].map(([x, y], i) => <path key={x} d={`M${x} ${y}h22l-11 24z`} fill={[R, W, Y][i % 3]} />)}
    <path d="M96 150V88l64-30 64 30v62z" fill={R} /><path d="M96 88l64-30 64 30-14 10-16-10-18 10-16-10-16 10-18-10-16 10z" fill={W} /><path d="M128 104h64v46h-64z" fill={D} /><path d="M160 58V38" stroke={N} strokeWidth="3" /><path d="M160 38h22l-6 7 6 7h-22z" fill={Y} />
    <path d="M44 100v50M276 100v50" stroke={N} strokeWidth="5" /><path d="M22 74h44v30H22zm232 0h44v30h-44z" fill={N} /><circle cx="44" cy="89" r="9" fill={Y} /><circle cx="276" cy="89" r="9" fill={Y} />
    {[24, 68, 112, 160, 208, 252, 296].map((x, i) => <g key={x}><path d={`M${x - 10} 174v-22m20 22v-26`} stroke={i % 2 ? S : S2} strokeWidth="6" strokeLinecap="round" />{person(x, 176, [N, "#f08a72", D][i % 3]!, i % 2 ? S : S2)}</g>)}
  </> },
  department: { back: "#ffe9dc", art: <>
    <circle cx="262" cy="42" r="19" fill={Y} /><path d="M20 46q0-11 12-11 5-11 17-9 12 2 12 13 11 0 11 9H20z" fill={W} />
    <path d="M160 32 268 82H52z" fill={R} /><circle cx="160" cy="64" r="9" fill={W} /><path d="M160 60v5h5" stroke={R} strokeWidth="2.500" fill="none" /><path d="M62 82h196v84H62z" fill={W} /><path d="M50 82h220v10H50z" fill={D} />
    {[78, 112, 196, 230].map((x) => <path key={x} d={`M${x} 94h14v72h-14z`} fill="#f7cbbc" />)}<path d="M140 166v-42a20 20 0 0 1 40 0v42z" fill={N} /><path d="M160 166v-60" stroke="#6d4a40" strokeWidth="2.500" />
    <path d="M44 166h232v9H44zM32 175h256v10H32z" fill="#e6a98f" /><path d="M0 185h320v15H0z" fill="#cd8a6f" /><path d="M160 32V10" stroke={N} strokeWidth="3" /><path d="M160 10h26l-7 7 7 7h-26z" fill={Y} />
    <circle cx="28" cy="146" r="20" fill="#7d9a55" /><path d="M28 146v38" stroke="#6b3a22" strokeWidth="5" /><circle cx="294" cy="150" r="17" fill="#7d9a55" /><path d="M294 150v34" stroke="#6b3a22" strokeWidth="5" />
  </> },
  celebration: { back: "#ffd9cf", art: <>
    <path d="M58 96q-8 30 6 62M262 96q10 34-8 62M92 74q4 40-12 84" stroke={N} strokeWidth="2" fill="none" /><ellipse cx="58" cy="66" rx="22" ry="28" fill={R} /><ellipse cx="94" cy="48" rx="20" ry="26" fill={Y} /><ellipse cx="262" cy="64" rx="23" ry="30" fill="#f04e2a" /><path d="M50 52q4-8 11-8m190 6q4-8 11-8" stroke={W} strokeWidth="4" strokeLinecap="round" fill="none" />
    <path d="M124 104h72v30h-72z" fill={W} /><path d="M124 104h72v10q-9 11-18 0-9 11-18 0-9 11-18 0-9 11-18 0z" fill={R} /><path d="M104 134h112v36H104z" fill="#fff4ee" /><path d="M104 134h112v11q-9 12-18.700 0-9 12-18.700 0-9 12-18.600 0-9 12-18.700 0-9 12-18.600 0-9 12-18.700 0z" fill="#f08a72" /><path d="M88 170h144v9H88z" fill={D} />
    <path d="M140 104V86m20 18V82m20 22V86" stroke={Y} strokeWidth="6" strokeLinecap="round" />{[[140, 76], [160, 72], [180, 76]].map(([x, y]) => <path key={x} d={`M${x} ${y! - 9}q8 9 0 15-8-6 0-15z`} fill="#f04e2a" />)}
    <g fill={R}><path d="m20 24 8 3-5 7zM220 22l9-2-2 9zM300 118l8 4-7 6z" /></g><g fill={Y}><circle cx="130" cy="26" r="4.500" /><circle cx="302" cy="34" r="5" /><circle cx="24" cy="126" r="5" /></g><g fill={W}><circle cx="186" cy="40" r="5" /><circle cx="206" cy="60" r="4" /><circle cx="124" cy="60" r="4" /></g>
  </> },
  other: { back: "#fbe5d2", art: <>
    <rect x="92" y="42" width="136" height="122" rx="16" fill={W} /><path d="M92 58a16 16 0 0 1 16-16h104a16 16 0 0 1 16 16v18H92z" fill={R} /><path d="M124 32v22m72-22v22" stroke={N} strokeWidth="8" strokeLinecap="round" />
    {[0, 1, 2, 3].flatMap((c) => [0, 1, 2].map((r) => <rect key={`${c}${r}`} x={106 + c * 29} y={88 + r * 24} width="20" height="16" rx="5" fill={c === 2 && r === 1 ? R : P} />))}<path d="m169.500 120 4 4 7-8" stroke={W} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M48 62q3 17 20 20-17 3-20 20-3-17-20-20 17-3 20-20zM274 96q3 15 18 18-15 3-18 18-3-15-18-18 15-3 18-18zM262 34q2 10 12 12-10 2-12 12-2-10-12-12 10-2 12-12z" fill={Y} /><circle cx="60" cy="142" r="7" fill={R} /><circle cx="292" cy="68" r="5" fill={R} />
  </> },
};

export function EventArt({ category, className }: { category: string | null | undefined; className?: string }) {
  const { back, art } = ART[eventCategory(category).id];
  return <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className={className}><rect width="320" height="200" fill={back} />{art}</svg>;
}

/** The picture of an event, always 16:10: what the organizer uploaded, or the drawing for its category. */
export function EventPicture({ src, category, alt }: { src: string | null | undefined; category: string | null | undefined; alt: string }) {
  return <div className="hzev-picture">{src ? <img src={src} alt={alt} loading="lazy" /> : <EventArt category={category} />}</div>;
}
