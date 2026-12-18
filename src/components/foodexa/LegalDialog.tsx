import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { LegalSection } from "@/content/legal";
import { useModalDismiss } from "@/lib/use-modal-dismiss";
import { ThemeToggle } from "@/components/ThemeToggle";

type LegalDocument = { title: string; intro: string; sections: LegalSection[] };

/** `design="user"` renders the Student/Faculty/Guest dashboard look (white cards, Poppins, green accents). */
export function LegalDialog({ legalDocument, onClose, themeScope = "site", design = "default" }: { legalDocument: LegalDocument; onClose: () => void; themeScope?: "site" | "canteen"; design?: "default" | "user" }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useModalDismiss(onClose);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [close]);

  if (design === "user") return createPortal((
    <div className="hz-rd-portal fixed inset-0 z-[110] flex items-end justify-center bg-black/45 backdrop-blur-[2px] sm:items-center sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="hungry-legal-dialog-title" className="rd-legal flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden">
        <header className="rd-legal-head">
          <button ref={closeButton} type="button" onClick={close} aria-label="Close legal information" className="rd-legal-round"><X className="h-4 w-4" /></button>
          <div className="min-w-0 flex-1 text-center">
            <h2 id="hungry-legal-dialog-title" className="truncate text-[1.05rem] font-semibold">{legalDocument.title}</h2>
            <p className="text-[11px] text-muted-foreground">Last updated: November 19, 2026</p>
          </div>
          <ThemeToggle scope={themeScope} className="rd-legal-round" />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-4">
          <p className="rd-legal-intro">{legalDocument.intro}</p>
          <div className="mt-4 space-y-3">
            {legalDocument.sections.map((section) => (
              <section key={section.title} className="rd-legal-card">
                <h3>{section.title}</h3>
                {section.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
              </section>
            ))}
          </div>
          <p className="mt-5 text-center text-xs text-muted-foreground">Questions or requests: <a className="font-semibold text-[var(--hz-rd-green-text)] underline" href="mailto:hungryofficialx@gmail.com">hungryofficialx@gmail.com</a></p>
          <button type="button" onClick={close} className="rd-legal-done">Close</button>
        </div>
      </section>
    </div>
  ), document.body);

  return createPortal((
    <div
      className="fixed inset-0 z-[110] grid place-items-center bg-background/80 px-3 py-3 backdrop-blur-md sm:px-6 sm:py-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="hungry-legal-dialog-title"
        className="glass-red relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-[1.5rem] shadow-[var(--shadow-cinema)] sm:max-h-[calc(100dvh-3rem)] sm:rounded-[2rem]"
      >
        <header className="relative shrink-0 border-b border-border px-5 pb-4 pr-24 pt-5 sm:px-8 sm:pb-5 sm:pr-28 sm:pt-7">
          <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-primary-bright">HUNGRY Z · Legal</p>
          <h2 id="hungry-legal-dialog-title" className="display mt-2 text-xl sm:text-3xl">{legalDocument.title}</h2>
          <p className="mt-2 text-xs text-muted-foreground">Last updated: November 19, 2026</p>
          <div className="absolute right-3 top-3 z-10 flex items-center gap-2 sm:right-6 sm:top-6">
            <ThemeToggle scope={themeScope} className="h-9 w-9 sm:h-10 sm:w-10" />
            <button
              ref={closeButton}
              type="button"
              onClick={close}
              aria-label="Close legal information"
              className="grid h-9 w-9 place-items-center rounded-full border border-border bg-card/70 text-muted-foreground transition hover:border-primary/50 hover:text-foreground sm:h-10 sm:w-10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-8 sm:py-7">
          <p className="max-w-3xl text-sm leading-relaxed text-foreground/80">{legalDocument.intro}</p>
          <div className="mt-5 divide-y divide-border border-y border-border">
            {legalDocument.sections.map((section) => (
              <section key={section.title} className="py-5 first:pt-5 last:pb-5">
                <h3 className="display text-lg text-primary-bright sm:text-xl">{section.title}</h3>
                {section.paragraphs.map((paragraph, index) => (
                  <p key={index} className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">{paragraph}</p>
                ))}
              </section>
            ))}
          </div>
          <p className="mt-6 text-sm text-muted-foreground">
            Questions or requests: <a className="font-semibold text-primary-bright underline" href="mailto:hungryofficialx@gmail.com">hungryofficialx@gmail.com</a>
          </p>
          <div className="mt-6 flex justify-end border-t border-border pt-4">
            <button type="button" onClick={close} className="min-h-10 rounded-full border border-border px-5 text-sm font-semibold text-foreground transition hover:border-primary/50">Cancel</button>
          </div>
        </div>
      </section>
    </div>
  ), document.body);
}
