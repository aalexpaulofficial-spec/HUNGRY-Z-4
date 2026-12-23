import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/foodexa/LegalPage";
import { cookiePolicy } from "@/content/legal";
import { pageSeo } from "@/lib/seo";

const seo = pageSeo("/cookie-policy", `${cookiePolicy.title} — HUNGRY Z, a FLAMESONE Product`, cookiePolicy.description);

export const Route = createFileRoute("/cookie-policy")({
  head: () => ({ meta: seo.meta, links: [seo.canonical] }),
  component: () => <LegalPage {...cookiePolicy} />,
});
