import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { termsConditions } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/terms", "Terms & Conditions — HUNGRY Z, a FLAMESONE Product", "Terms for HUNGRY Z campus ordering, payments, faculty events, participation tokens, refunds and AI nutrition estimates.");

export const Route = createFileRoute("/terms")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: TermsPage,
});

function TermsPage() {
  return <LegalPage {...termsConditions} />;
}
