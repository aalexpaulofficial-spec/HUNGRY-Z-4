import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { refundPolicy } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/refund-policy", `${refundPolicy.title} — HUNGRY Z, a FLAMESONE Product`, refundPolicy.description);

export const Route = createFileRoute("/refund-policy")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: () => <LegalPage {...refundPolicy} />,
});
