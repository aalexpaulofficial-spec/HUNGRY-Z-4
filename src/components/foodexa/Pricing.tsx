import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getSubscriptionPlans } from "@/lib/hungry.functions";
import { DEFAULT_PLANS, planPeriod, pricePerMonth, rupees } from "@/lib/subscription-plans";
import { useGsap } from "./use-gsap";
import { Phone } from "./Phone";
import { SCANNER_PRICE_INR, STUDENT_SCANNER_PLANS } from "@/lib/scanner";

export const GENERAL_ENQUIRY_HREF = "/register-canteen";

/** HUNGRY AI is hidden for now. Set to true to show its cards again under the plans. */
const HUNGRY_AI_PRICING_VISIBLE: boolean = false;

function SubscriptionPlans() {
  const load = useServerFn(getSubscriptionPlans);
  const [plans, setPlans] = useState(DEFAULT_PLANS);
  // Admins can change prices, so the page always asks for the current ones.
  useEffect(() => { load().then((r) => { if (r.plans.length) setPlans(r.plans); }).catch(() => {}); }, [load]);
  return (
    <div className="mt-16">
      <div className="flex flex-wrap items-center gap-3">
        <span className="scanner-pill scanner-pill-accent">SUBSCRIPTION PLANS</span>
        <p className="text-sm text-muted-foreground">For students, faculty and guests. Creating an account and browsing menus is free.</p>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((p) => {
          const monthly = pricePerMonth(p);
          return (
            <article key={p.id} className="scanner-card flex flex-col p-7">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.24em] text-muted-foreground">{p.name}</h3>
              <p className="display mt-5 text-5xl leading-none text-primary-bright">{rupees(p.price)}</p>
              <p className="mt-3 text-sm text-foreground/80">for {planPeriod(p)}</p>
              <p className="mt-1 min-h-5 text-xs text-muted-foreground">{monthly ? `About ${rupees(monthly)} a month` : ""}</p>
              <ul className="mt-6 flex flex-col gap-2.5 text-sm text-muted-foreground">
                {["Order online or at the counter", "₹0 platform fee on every order", "No automatic renewal"].map((f) => (
                  <li key={f} className="flex items-start gap-3"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />{f}</li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
      <p className="mt-5 text-sm leading-relaxed text-muted-foreground">An active plan is needed to place food orders. Food is paid for separately at the canteen&apos;s own price. You pay for a plan once, through Razorpay, and renew it only if you want to.</p>
    </div>
  );
}

export function Pricing() {
  const ref = useGsap(({ gsap, root }) => {
    const q = gsap.utils.selector(root);
    gsap.from(q("[data-headline] span span"), {
      yPercent: 115,
      duration: 1.2,
      stagger: 0.07,
      ease: "expo.out",
      scrollTrigger: { trigger: root, start: "top 72%" },
    });
    gsap.fromTo(
      q("[data-panel]"),
      { y: 80, opacity: 0, rotateX: 14 },
      {
        y: 0,
        opacity: 1,
        rotateX: 0,
        duration: 1.3,
        stagger: 0.12,
        ease: "expo.out",
        scrollTrigger: { trigger: (q("[data-panels]")[0] as Element), start: "top 85%" },
      },
    );
  });

  return (
    <section id="pricing" ref={ref} className="relative isolate overflow-hidden py-24 sm:py-36">
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[55vh] w-[80vw] -translate-x-1/2 -translate-y-1/2 ember opacity-45"
      />
      <div className="mx-auto max-w-7xl px-5">
        <p className="mb-8 text-[10px] tracking-[0.34em] text-muted-foreground">PRICING</p>
        <h2 data-headline className="display text-[clamp(2.4rem,7.4vw,6rem)]">
          {["SIMPLE.", "TRANSPARENT.", "SMART."].map((l, i) => (
            <span key={l} className="block overflow-hidden pb-[0.06em]">
              <span className={i === 2 ? "block text-primary-bright" : "block"}>{l}</span>
            </span>
          ))}
        </h2>

        <SubscriptionPlans />

        {HUNGRY_AI_PRICING_VISIBLE && <div className="mt-16">
          <div className="flex flex-wrap items-center gap-3">
            <span className="scanner-pill scanner-pill-accent">ORDER-BASED ACCESS</span>
            <p className="text-sm text-muted-foreground">₹0 — FREE. No card, no billing.</p>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {STUDENT_SCANNER_PLANS.map((p) => (
              <article key={p.version} className="scanner-card flex flex-col p-7">
                <div className="flex items-center justify-between gap-2">
                  <span className={p.status === "live" ? "scanner-pill scanner-pill-accent" : "scanner-pill"}>{p.status === "live" ? "AVAILABLE NOW" : "COMING SOON"}</span>
                </div>
                <h3 className="mt-5 text-xl font-semibold tracking-tight">{p.brand}</h3>
                <p className="mt-2 text-sm text-muted-foreground">Version {p.version}</p>
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{p.description}</p>
                <p className="mt-4 flex items-end gap-2">
                  <span className="display text-5xl leading-none text-primary-bright">{"\u20B9"}{SCANNER_PRICE_INR}</span>
                  <span className="pb-1 text-xs font-semibold tracking-[0.18em] text-muted-foreground">FREE</span>
                </p>
                <ul className="mt-6 flex flex-col gap-2.5 text-sm text-muted-foreground">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-3">
                      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                      {f}
                    </li>
                  ))}
                </ul>
                {p.status === "live" && <p className="mt-auto pt-6 text-[11px] text-muted-foreground">One eligible completed food order provides one AI usage.</p>}
              </article>
            ))}
          </div>
        </div>}

        <div
          data-panels
          className="mt-16 grid gap-4 [perspective:1400px] lg:grid-cols-[1.25fr_1fr]"
        >
          <div
            data-panel
            className="relative overflow-hidden rounded-[2rem] border border-primary/25 bg-ink/60 p-7 sm:p-12"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute -left-1/3 top-0 h-full w-1/3 anim-sweep bg-gradient-to-r from-transparent via-primary/20 to-transparent"
            />
            <p className="text-[10px] tracking-[0.3em] text-muted-foreground">ON EVERY FOOD ORDER</p>
            <div className="mt-6 flex flex-wrap items-end gap-5">
              <span className="display text-[clamp(5rem,20vw,12rem)] leading-none text-primary-bright text-glow">
                ₹0
              </span>
              <span className="display pb-4 text-[clamp(1rem,3vw,1.8rem)] tracking-[0.18em]">
                PLATFORM
                <br />
                FEE
              </span>
            </div>
            <p className="mt-4 text-lg text-foreground/80">Always.</p>
            <ul className="mt-9 flex flex-col gap-3 text-sm text-muted-foreground">
              {[
                "No limit on orders while your plan is active",
                "Live order status and pickup QR",
                "Digital receipts and order history",
                "You pay the canteen's price, nothing added",
              ].map((f) => (
                <li key={f} className="flex items-start gap-3">
                  <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  {f}
                </li>
              ))}
            </ul>
            <a
              href="/auth"
              className="group mt-10 inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3.5 text-sm font-semibold text-primary-foreground transition-all duration-300 hover:scale-[1.03] hover:shadow-[0_0_44px_-6px_var(--primary-bright)]"
            >
              Start Ordering
              <span className="transition-transform duration-300 group-hover:translate-x-1 group-hover:-translate-y-1">
                ↗
              </span>
            </a>
          </div>

          <div
            data-panel
            className="flex flex-col justify-between gap-8 rounded-[2rem] border border-border bg-ink-soft/50 p-7 sm:p-10"
          >
            <div>
              <p className="text-[10px] tracking-[0.3em] text-muted-foreground">
                FOR CANTEEN OWNERS
              </p>
              <p className="display mt-6 text-[clamp(1.8rem,5vw,3rem)]">Run daily service.</p>
              <div className="mt-6 flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-primary/20 bg-black/30 p-5">
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.22em] text-muted-foreground">SUBSCRIPTION</p>
                  <p className="display mt-2 text-4xl leading-none text-primary-bright">₹0</p>
                </div>
                <span className="rounded-full border border-primary/30 px-3 py-1.5 text-[10px] font-bold tracking-[0.18em] text-primary-bright">FREE</span>
                <p className="w-full text-xs text-muted-foreground">No subscription, no platform fee. Canteens keep 100% of their eligible food sales.</p>
              </div>
              <p className="mt-5 text-sm text-muted-foreground">
                Manage menu availability, incoming orders, fulfilment and sales reports from the
                canteen dashboard. Apply to register your canteen and our team will review it.
              </p>
              <div className="mt-8 flex justify-center lg:justify-start">
                <Phone screen="history" glow={false} className="w-[170px]" />
              </div>
            </div>
            <a
              href={GENERAL_ENQUIRY_HREF}
              aria-label="Talk to HUNGRY Z about canteen registration"
              className="inline-flex items-center justify-center gap-2 rounded-full border border-primary/40 px-6 py-3.5 text-sm font-semibold text-foreground transition-all duration-300 hover:bg-primary/12"
            >
              Register your canteen
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
