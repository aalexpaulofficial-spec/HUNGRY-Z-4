import { useEffect, type ReactNode } from "react";
import { ChartNoAxesCombined, Receipt, ShoppingBag } from "lucide-react";
import { FlamesoneLine } from "@/components/foodexa/FlamesoneLine";
import burgerPhoto from "@/assets/oz-burger.webp";
import platePhoto from "@/assets/oz-plate.webp";
import "@/components/canteen/canteen.css";

const POINTS = [
  [ShoppingBag, "Live online orders", "With an automatic preparation countdown"],
  [Receipt, "Offline POS", "Print counter bills even without internet"],
  [ChartNoAxesCombined, "Sales reports", "Online and offline sales in one place"],
] as const;

function Brand({ home }: { home: boolean }) {
  return <div className="co-brand"><img src="/HUNGRY%20Z%20CANTEEN%20DAHSBOARD%20LOGO.png" alt="" /><span><strong>HUNGRY Z</strong><small>Canteen Dashboard</small></span>{home && <a href="/" aria-label="HUNGRY Z home" />}</div>;
}

/** Shared page frame for canteen registration, owner login and account-status messages. */
export function CanteenAuthShell({ children, wide = false, back, home = true }: { children: ReactNode; wide?: boolean; back?: ReactNode; home?: boolean }) {
  useEffect(() => {
    document.body.classList.add("hz-owner", "hz-owner-auth");
    return () => document.body.classList.remove("hz-owner", "hz-owner-auth");
  }, []);
  return (
    <div className={`hz-owner co-auth${wide ? " is-wide" : ""}`}>
      {back}
      <aside className="co-auth-side" aria-label="HUNGRY Z Canteen Dashboard">
        <Brand home={home} />
        <ul>{POINTS.map(([Icon, title, detail]) => <li key={title}><span className="co-metric-icon"><Icon aria-hidden="true" /></span><span><span>{title}</span><small>{detail}</small></span></li>)}</ul>
        <div className="co-auth-promo"><img src={platePhoto} alt="" /><img src={burgerPhoto} alt="" /><p>Run your canteen from one screen</p><small>Free for canteen owners</small></div>
        <FlamesoneLine className="co-flamesone" product={false} />
      </aside>
      <main className="co-auth-main">
        <div className="co-auth-top"><Brand home={home} /></div>
        <div className="co-auth-card">{children}</div>
        <p className="co-auth-foot"><FlamesoneLine /></p>
      </main>
    </div>
  );
}
