import { FLAMESONE_URL } from "@/lib/seo";

/** "HUNGRY Z — A FLAMESONE Product", with FLAMESONE linking to the parent company. */
export function FlamesoneLine({ className, product = true }: { className?: string; product?: boolean }) {
  return <span className={className} data-no-translate>{product && "HUNGRY Z — "}A <a href={FLAMESONE_URL} target="_blank" rel="noopener" className="font-semibold text-primary-bright underline-offset-4 hover:underline">FLAMESONE</a> Product</span>;
}

/** Shown above the FLAMESONE line in the Canteen Dashboard. */
export function OwnerFreeLine({ className }: { className?: string }) {
  return <p className={className} data-no-translate><span><strong>FREE SUBSCRIPTION</strong> FOR CANTEEN OWNERS</span><small>COURTESY OF <b>A. ALEX PAUL</b> – HUNGRY TEAM</small></p>;
}
