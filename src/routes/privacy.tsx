import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { privacyPolicy } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/privacy", "Privacy Policy — HUNGRY Z, a FLAMESONE Product", "How HUNGRY Z handles account, order, payment, event, token, support and AI food-scan information.");

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return <LegalPage {...privacyPolicy} />;
}
