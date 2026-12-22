import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Original vector food art for the user dashboard (category tiles, banner, order screens).

type ArtKind = "burger" | "pizza" | "fries" | "drink" | "coffee" | "dosa" | "bowl" | "noodles" | "sweet" | "salad" | "roll" | "cloche";

const KEYWORDS: [RegExp, ArtKind][] = [
  [/burger|sandwich|fast\s*food/i, "burger"],
  [/pizza/i, "pizza"],
  [/fries|snack|chaat|starter|chips|fry|fried/i, "fries"],
  [/coffee|tea|chai|hot\s*bev/i, "coffee"],
  [/bever|drink|juice|shake|soda|lassi|cooler/i, "drink"],
  [/south|dosa|idli|breakfast|tiffin/i, "dosa"],
  [/noodle|chinese|pasta|maggi/i, "noodles"],
  [/dessert|sweet|ice|cake|bakery/i, "sweet"],
  [/salad|healthy|fruit/i, "salad"],
  [/roll|wrap|paratha|chapati|bread|north/i, "roll"],
  [/meal|rice|biryani|thali|lunch|dinner|curry|combo|main/i, "bowl"],
];

export function artKindFor(category: string): ArtKind {
  return KEYWORDS.find(([pattern]) => pattern.test(category))?.[1] ?? "cloche";
}

const ART: Record<ArtKind, ReactNode> = {
  burger: (
    <>
      <path d="M10 30C10 17 20 11 32 11s22 6 22 19z" fill="#F0A03C" />
      <path d="M14 26c1.500-8 8-12 17-12.500" stroke="#FFC873" strokeWidth="3" strokeLinecap="round" fill="none" />
      <g fill="#FFF1D6"><ellipse cx="24" cy="19" rx="1.700" ry="1" /><ellipse cx="33" cy="16.500" rx="1.700" ry="1" /><ellipse cx="41" cy="20" rx="1.700" ry="1" /><ellipse cx="31" cy="23" rx="1.700" ry="1" /><ellipse cx="47" cy="25" rx="1.500" ry=".9" /></g>
      <path d="M8 32c3-3 6 1 9.500 0s5-3 8.500-1 6 1.500 9 0 6-1.500 9 .5 7-2 12 .8c.8 3-1.500 4.200-4 4.200H12c-3 0-5-1.500-4-4.500z" fill="#6CB83F" />
      <rect x="10" y="35.500" width="44" height="4" rx="2" fill="#E5352B" />
      <path d="M10 38.500h44l-7 6-6-4-7 5-6-4.500-6 3.500z" fill="#FFC22E" />
      <rect x="9" y="41" width="46" height="7" rx="3.500" fill="#7A3B1D" />
      <path d="M10 49h44c.5 5-3 8-8 8H18c-5 0-8.500-3-8-8z" fill="#E8932F" />
    </>
  ),
  pizza: (
    <>
      <path d="M8 22C20 8 42 6 57 16l-4 6C40 14 24 15 13 26z" fill="#D9822B" />
      <path d="M13 26C24 15 40 14 53 22L25 57c-1.500 1.800-3.700 1-4-1.200z" fill="#FFC93C" />
      <path d="M36 43c1 3 .5 7-1 7s-2-3-1.500-5zM24 54c.8 3 0 6-1.300 6s-1.500-3-1-5z" fill="#FFC93C" />
      <circle cx="27" cy="29" r="4.600" fill="#D8322A" /><circle cx="41" cy="26" r="4.600" fill="#D8322A" /><circle cx="29" cy="43" r="4.200" fill="#D8322A" />
      <circle cx="26" cy="28" r="1.300" fill="#F2675C" /><circle cx="40" cy="25" r="1.300" fill="#F2675C" /><circle cx="28" cy="42" r="1.200" fill="#F2675C" />
      <path d="M34 34c2-1.500 4-1.200 5 .2-2 1.300-3.800 1.200-5-.2zM20 38c.5-2 2-3 3.600-2.700-.3 2-1.700 3-3.600 2.700z" fill="#4C9A34" />
    </>
  ),
  fries: (
    <>
      <g fill="#FFC93C"><rect x="17" y="13" width="5" height="26" rx="1.200" transform="rotate(-9 19 26)" /><rect x="23" y="8" width="5" height="30" rx="1.200" transform="rotate(-3 25 23)" /><rect x="35" y="7" width="5" height="30" rx="1.200" transform="rotate(4 37 22)" /><rect x="42" y="12" width="5" height="26" rx="1.200" transform="rotate(10 44 25)" /></g>
      <g fill="#F2A71B"><rect x="20" y="16" width="5" height="24" rx="1.200" transform="rotate(5 22 28)" /><rect x="29.500" y="11" width="5" height="28" rx="1.200" /><rect x="39" y="16" width="5" height="24" rx="1.200" transform="rotate(-6 41 28)" /></g>
      <path d="M14 30c5 5 31 5 36 0l-4 27c-.3 1.800-1.500 3-3.500 3h-21c-2 0-3.200-1.200-3.500-3z" fill="#E5203E" />
      <path d="M14 30c5 5 31 5 36 0l-.8 5.500c-6 4.500-28.400 4.500-34.400 0z" fill="#B90F2E" />
      <circle cx="32" cy="47" r="6" fill="#fff" /><path d="M29.500 44v6M34.500 44v6M29.500 47h5" stroke="#E5203E" strokeWidth="1.800" strokeLinecap="round" />
    </>
  ),
  drink: (
    <>
      <path d="M38 22 43 5l9-2" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" /><path d="M38 22 43 5l9-2" stroke="#E5203E" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 5" fill="none" />
      <path d="M17 24h30l-3.500 33c-.2 2-1.600 3-3.500 3H24c-1.900 0-3.300-1-3.500-3z" fill="#E5203E" />
      <path d="M18.600 38h26.800l-1.200 11H19.800z" fill="#fff" />
      <path d="M22 28h5l2 29h-4z" fill="#fff" opacity=".22" />
      <rect x="14" y="19" width="36" height="6.500" rx="3.200" fill="#B90F2E" />
    </>
  ),
  coffee: (
    <>
      <path d="M23 6c-3 4 3 6 0 10M32 4c-3 4 3 7 0 11M41 6c-3 4 3 6 0 10" stroke="#C9C6D2" strokeWidth="2.600" strokeLinecap="round" fill="none" />
      <path d="M46 28h4a7 7 0 0 1 0 14h-5" stroke="#E5203E" strokeWidth="4" fill="none" />
      <path d="M12 23h36v18c0 8-6 13-13 13H25c-7 0-13-5-13-13z" fill="#E5203E" />
      <ellipse cx="30" cy="23" rx="18" ry="5" fill="#8A4A22" /><ellipse cx="30" cy="22.500" rx="11" ry="2.600" fill="#C98A54" />
      <path d="M17 31c0 9 2 15 7 18" stroke="#fff" strokeWidth="2.600" strokeLinecap="round" opacity=".45" fill="none" />
      <rect x="8" y="55" width="44" height="4.500" rx="2.200" fill="#D9D7E0" />
    </>
  ),
  dosa: (
    <>
      <ellipse cx="32" cy="44" rx="26" ry="12" fill="#4C9A34" /><ellipse cx="32" cy="43" rx="22" ry="9" fill="#67B545" />
      <path d="M9 38 47 16c5-2.500 10 4 6 8L18 46c-6 3-13-3-9-8z" fill="#E8A33A" />
      <path d="M13 38 48 18M17 43 52 22" stroke="#C97A1E" strokeWidth="1.800" strokeLinecap="round" /><ellipse cx="50" cy="20" rx="3.200" ry="4.500" transform="rotate(35 50 20)" fill="#FFD083" />
      <circle cx="44" cy="43" r="7.500" fill="#E9E8EE" /><circle cx="44" cy="42.500" r="5.500" fill="#E2662B" /><circle cx="29" cy="50" r="6" fill="#E9E8EE" /><circle cx="29" cy="49.600" r="4.300" fill="#fff" /><path d="M27.500 49.500h3" stroke="#4C9A34" strokeWidth="1.400" strokeLinecap="round" />
    </>
  ),
  bowl: (
    <>
      <path d="M12 32c1-12 10-18 20-18s19 6 20 18z" fill="#FFF3D2" />
      <g fill="#F2A71B"><ellipse cx="22" cy="25" rx="3" ry="1.400" transform="rotate(-30 22 25)" /><ellipse cx="31" cy="19" rx="3" ry="1.400" /><ellipse cx="42" cy="26" rx="3" ry="1.400" transform="rotate(30 42 26)" /><ellipse cx="33" cy="27" rx="3" ry="1.400" transform="rotate(20 33 27)" /></g>
      <path d="M24 20c1-3 4-4 6-3-1 3-3 4-6 3zM37 21c0-3 2-5 5-5 0 3-2 5-5 5z" fill="#4C9A34" /><circle cx="26" cy="29" r="2.600" fill="#D8322A" /><circle cx="39" cy="31" r="2.600" fill="#D8322A" />
      <path d="M7 32h50c0 14-9 23-19 24H26C16 55 7 46 7 32z" fill="#E5203E" /><path d="M7 32h50c0 2-.2 3.500-.5 5h-49c-.3-1.500-.5-3-.5-5z" fill="#B90F2E" /><rect x="22" y="55" width="20" height="4" rx="2" fill="#B90F2E" />
    </>
  ),
  noodles: (
    <>
      <path d="m40 26 15-20M46 27 60 9" stroke="#A0622D" strokeWidth="2.800" strokeLinecap="round" />
      <path d="M11 33c0-9 9-14 20-14s21 5 21 14z" fill="#FFC93C" /><path d="M16 31c2-6 8-7 10-3s7 4 8 0 7-6 12 2M22 24c4-3 7-1 9 1s6 2 9-1" stroke="#E59A16" strokeWidth="2.200" strokeLinecap="round" fill="none" />
      <path d="M22 21c1-3 4-4 6-3-1 3-3 4-6 3z" fill="#4C9A34" /><circle cx="36" cy="22" r="2.500" fill="#D8322A" />
      <path d="M7 33h50c-1 12-7 20-15 24H22C14 53 8 45 7 33z" fill="#E5203E" /><path d="M7 33h50l-.8 5H7.800z" fill="#B90F2E" />
    </>
  ),
  sweet: (
    <>
      <path d="M20 31h24L33.500 59c-.6 1.500-2.400 1.500-3 0z" fill="#E8A33A" /><path d="m23 38 12 12M29 32l10 11M41 38 29 50M35 32 25 43" stroke="#C97A1E" strokeWidth="1.500" />
      <circle cx="24" cy="25" r="9" fill="#FF8FA8" /><circle cx="40" cy="25" r="9" fill="#FFF3D2" /><circle cx="32" cy="16" r="9.500" fill="#E5203E" />
      <path d="M15 29c3 4 6 0 9 2s5 3 8 0 6 1 9 0 5 1 8-2l-3 5H18z" fill="#fff" /><circle cx="33" cy="6" r="3" fill="#B90F2E" />
      <path d="M27 13c1-3 3-4 5-4" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".6" fill="none" />
    </>
  ),
  salad: (
    <>
      <path d="M12 33c-3-8 4-14 10-11 1-8 12-10 16-3 7-3 16 4 13 14z" fill="#67B545" /><path d="M20 32c-1-6 4-10 8-8M34 31c0-7 6-10 11-7" stroke="#3F8229" strokeWidth="2" strokeLinecap="round" fill="none" />
      <circle cx="31" cy="25" r="5" fill="#E5352B" /><circle cx="31" cy="25" r="2.500" fill="#FF8A7E" /><circle cx="43" cy="30" r="4" fill="#FFC93C" /><circle cx="20" cy="30" r="3.500" fill="#E5352B" />
      <path d="M7 33h50c0 13-9 22-19 23H26C16 55 7 46 7 33z" fill="#E9E8EE" /><path d="M7 33h50c0 2-.2 3.500-.5 5h-49c-.3-1.500-.5-3-.5-5z" fill="#D2D0DB" />
    </>
  ),
  roll: (
    <>
      <path d="M14 47 40 13c4-5 15 3 11 9L27 57c-4 5-17-3-13-10z" fill="#F0B457" /><path d="m22 45 21-28M29 50l19-27" stroke="#D98B2B" strokeWidth="2" strokeLinecap="round" strokeDasharray="5 5" />
      <ellipse cx="46" cy="17" rx="8" ry="5" transform="rotate(38 46 17)" fill="#FFE2AE" /><circle cx="44" cy="15.500" r="2.200" fill="#D8322A" /><circle cx="48" cy="19" r="2" fill="#4C9A34" />
      <path d="m12 45 6-8 16 12-6 9c-6 5-21-4-16-13z" fill="#E5203E" />
    </>
  ),
  cloche: (
    <>
      <circle cx="32" cy="14" r="3.600" fill="#B90F2E" /><path d="M9 45c0-15 10-27 23-27s23 12 23 27z" fill="#E5203E" /><path d="M16 41c1-9 6-15 13-17" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".55" fill="none" /><rect x="5" y="46" width="54" height="6" rx="3" fill="#D9D7E0" />
    </>
  ),
};

export function CategoryArt({ category, className }: { category: string; className?: string }) {
  return <svg viewBox="0 0 64 64" className={className} aria-hidden="true">{ART[artKindFor(category)]}</svg>;
}

/** Burger, fries and a cold drink for the Home banner. */
export function BannerArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 132 112" className={className} aria-hidden="true">
      <ellipse cx="70" cy="104" rx="54" ry="6" fill="#8E0A28" opacity=".45" />
      <g transform="translate(66 8) scale(1.120)">{ART.fries}</g>
      <g transform="translate(-4 -2) scale(1.200)">{ART.drink}</g>
      <g transform="translate(26 32) scale(1.180)">{ART.burger}</g>
    </svg>
  );
}

/** Shopping bag with a tick, for a confirmed order. */
export function OrderBagArt({ className, done = false }: { className?: string; done?: boolean }) {
  return (
    <svg viewBox="0 0 96 104" className={className} aria-hidden="true">
      <path d="M31 42V26c0-10 7-18 17-18s17 8 17 18v16" stroke="currentColor" strokeWidth="7" strokeLinecap="round" fill="none" />
      <path d="M17 34h62c4 0 6.500 2.500 7 6l6 48c.8 7-3.500 12-10 12H14C7.500 100 3.200 95 4 88l6-48c.5-3.500 3-6 7-6z" fill="currentColor" />
      <circle cx="48" cy="67" r="19" fill="#fff" />
      {done
        ? <path d="M40 57v8c0 3 2 5 4 5v8M44 57v8M52 78V57c5 2 6 8 5 13h-5" stroke="currentColor" strokeWidth="3.600" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        : <path d="m39 67 7 7 12-13" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none" />}
    </svg>
  );
}

// Real food photograph (Unsplash License), shown as a crimson duotone behind the sign-in screens.
const BACKDROP = "https://images.unsplash.com/photo-1742281258189-3b933879867a";

export function CrimsonBackdrop({ className }: { className?: string }) {
  return (
    <div className={cn("fx-backdrop", className)} aria-hidden="true">
      <img src={`${BACKDROP}?w=1000&h=1600&fit=crop&fm=webp&q=70`} srcSet={`${BACKDROP}?w=1000&h=1600&fit=crop&fm=webp&q=70 1000w, ${BACKDROP}?w=1800&h=1200&fit=crop&fm=webp&q=70 1800w`} sizes="100vw" alt="" />
    </div>
  );
}
