import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { paymentPolicy } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/payment-policy", `${paymentPolicy.title} — HUNGRY Z, a FLAMESONE Product`, paymentPolicy.description);

export const Route = createFileRoute("/payment-policy")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: () => <LegalPage {...paymentPolicy} />,
});
