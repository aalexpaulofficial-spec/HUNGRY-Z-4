import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { dataRetentionPolicy } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/data-retention", `${dataRetentionPolicy.title} — HUNGRY Z, a FLAMESONE Product`, dataRetentionPolicy.description);

export const Route = createFileRoute("/data-retention")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: () => <LegalPage {...dataRetentionPolicy} />,
});
