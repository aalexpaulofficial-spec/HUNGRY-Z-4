import { Link, useLocation } from "@tanstack/react-router";
import { FlamesoneLine } from "@/components/foodexa/FlamesoneLine";
import { BackButton, isStudentIntroLegalReturn } from "@/lib/back-nav";

export type LegalSection = { title: string; paragraphs: string[] };

export function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: LegalSection[] }) {
  const { pathname } = useLocation();
  const introCancel = isStudentIntroLegalReturn(pathname);
  return <main className="hz-rd oz-page oz-legal">
    <header className="oz-legal-top">
      <div className="oz-head is-red">
        <BackButton inline />
        <Link to="/" className="oz-legal-brand" aria-label="HUNGRY Z home">HUNGRY Z</Link>
        <span className="oz-head-right" />
      </div>
      <h1 className="oz-display">{title}</h1>
      <p>Last updated: November 19, 2026</p>
      {introCancel && <span className="sr-only">Back cancels and returns to Create Account</span>}
    </header>
    <div className="oz-legal-body">
      <p className="rd-legal-intro">{intro}</p>
      {sections.map((section) => <section key={section.title} className="rd-legal-card">
        <h2>{section.title}</h2>
        {section.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </section>)}
      <p className="rd-legal-intro">Questions, privacy requests, order or payment support: <a href="mailto:official@flamesone.com">official@flamesone.com</a></p>
      <nav aria-label="Legal pages"><Link to="/privacy" className="rd-btn-outline">Privacy Policy</Link><Link to="/terms" className="rd-btn-outline">Terms &amp; Conditions</Link></nav>
      <p className="mt-6 text-center text-xs text-muted-foreground"><FlamesoneLine /></p>
    </div>
  </main>;
}
