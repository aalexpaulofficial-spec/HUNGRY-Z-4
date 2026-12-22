import { FLAMESONE_URL } from "@/lib/seo";

/** "HUNGRY Z — A FLAMESONE Product", with FLAMESONE linking to the parent company. */
export function FlamesoneLine({ className, product = true }: { className?: string; product?: boolean }) {
  return <span className={className} data-no-translate>{product && "HUNGRY Z — "}A <a href={FLAMESONE_URL} target="_blank" rel="noopener" className="font-semibold text-primary-bright underline-offset-4 hover:underline">FLAMESONE</a> Product</span>;
}
