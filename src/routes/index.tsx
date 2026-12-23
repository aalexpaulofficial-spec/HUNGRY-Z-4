import { createFileRoute } from "@tanstack/react-router";
import { Navbar } from "@/components/foodexa/Navbar";
import { Cursor } from "@/components/foodexa/Cursor";
import { Hero } from "@/components/foodexa/Hero";
import { Marquee } from "@/components/foodexa/Marquee";
import { StudentsSection } from "@/components/foodexa/StudentsSection";
import { PhoneStory } from "@/components/foodexa/PhoneStory";
import { FacultySection } from "@/components/foodexa/FacultySection";
import { InstitutionsSection } from "@/components/foodexa/InstitutionsSection";
import { AnalyticsSection } from "@/components/foodexa/AnalyticsSection";
import { Campus3D } from "@/components/foodexa/Campus3D";
import { HowItWorks } from "@/components/foodexa/HowItWorks";
import { ZeroPlatformFee } from "@/components/foodexa/ZeroPlatformFee";
import { Pricing } from "@/components/foodexa/Pricing";
import { Faq } from "@/components/foodexa/Faq";
import { FinalCTA } from "@/components/foodexa/FinalCTA";
import { Footer } from "@/components/foodexa/Footer";
import { WebsiteHelpChat } from "@/components/foodexa/WebsiteHelpChat";

import { iosSplashLinks } from "@/lib/ios-splash";
import { brandStructuredData, pageSeo } from "@/lib/seo";

export const landingManifestHref = "/manifest-student.webmanifest";

const title = "HUNGRY Z by FLAMESONE — Smart Campus Food Ordering";
const description =
  "HUNGRY Z, a FLAMESONE product, is campus food ordering with ₹0 platform fee: browse canteen menus, order Dine In or Parcel and collect with a pickup code.";
const seo = pageSeo("/", title, description);

export const Route = createFileRoute("/")({
  head: () => ({
    meta: seo.meta,
    links: [{ rel: "manifest", href: landingManifestHref }, ...iosSplashLinks, seo.canonical],
    scripts: [{ type: "application/ld+json", children: brandStructuredData(description) }],
  }),
  component: Index,
});

function Index() {
  return (
    <>
      <Cursor />
      <Navbar />
      <main>
        <Hero />
        <Marquee />
        <StudentsSection />
        <PhoneStory />
        <FacultySection />
        <InstitutionsSection />
        <AnalyticsSection />
        <Campus3D />
        <HowItWorks />
        <ZeroPlatformFee />
        <Pricing />
        <Faq />
        <FinalCTA />
      </main>
      <Footer />
      <WebsiteHelpChat />
    </>
  );
}
