import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { grievancePolicy } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/grievance", `${grievancePolicy.title} — HUNGRY Z, a FLAMESONE Product`, grievancePolicy.description);

export const Route = createFileRoute("/grievance")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: () => <LegalPage {...grievancePolicy} />,
});
