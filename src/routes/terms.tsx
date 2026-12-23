import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { termsConditions } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/terms", `${termsConditions.title} — HUNGRY Z, a FLAMESONE Product`, termsConditions.description);

export const Route = createFileRoute("/terms")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: () => <LegalPage {...termsConditions} />,
});
