import { decorativeFoodImage } from "@/lib/foodexa-images";

/** The HUNGRY Z banner every customer sees while a canteen's menu is not published yet. */
export function CanteenDefaultBanner({ canteenName, universityName, onOrder }: { canteenName: string; universityName: string; onOrder: () => void }) {
  return (
    <div data-testid="canteen-default-banner" className="hz-template-banner-dashboard relative overflow-hidden rounded-[2rem] border border-primary/30">
      <img src={decorativeFoodImage} alt="" className="hz-template-dashboard-image block h-auto w-full object-contain" />
      <div className="hz-template-dashboard-copy">
        <p data-no-translate className="text-xs font-semibold uppercase tracking-widest text-primary-bright">{canteenName} · {universityName}</p>
        <h2 className="display mt-1 text-3xl">Browse campus food.</h2>
        <button type="button" onClick={onOrder} className="mt-3 rounded-full bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground">
          Order now ↗
        </button>
      </div>
    </div>
  );
}
