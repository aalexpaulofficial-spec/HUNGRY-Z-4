import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { privacyPolicy } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/privacy", `${privacyPolicy.title} — HUNGRY Z, a FLAMESONE Product`, privacyPolicy.description);

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: () => <LegalPage {...privacyPolicy} />,
});
