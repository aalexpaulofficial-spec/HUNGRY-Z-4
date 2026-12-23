import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { disclaimer } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/disclaimer", `${disclaimer.title} — HUNGRY Z, a FLAMESONE Product`, disclaimer.description);

export const Route = createFileRoute("/disclaimer")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: () => <LegalPage {...disclaimer} />,
});
