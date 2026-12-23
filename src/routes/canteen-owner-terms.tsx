import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { canteenOwnerTerms } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/canteen-owner-terms", `${canteenOwnerTerms.title} — HUNGRY Z, a FLAMESONE Product`, canteenOwnerTerms.description);

export const Route = createFileRoute("/canteen-owner-terms")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: () => <LegalPage {...canteenOwnerTerms} />,
});
