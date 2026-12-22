import { createFileRoute } from "@tanstack/react-router";
import { Navbar } from "@/components/foodexa/Navbar";
import { Footer } from "@/components/foodexa/Footer";
import { CanteenSection } from "@/components/foodexa/CanteenSection";
import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { getCanteenOwnerAccess } from "@/lib/hungry.functions";
import { isStandaloneApp } from "@/lib/pwa-install";
import { useBackNavigationEnabled } from "@/lib/back-nav";

import { pageSeo } from "@/lib/seo";

const title = "Register Your Canteen — HUNGRY Z";
const description =
  "Apply to bring your campus canteen onto HUNGRY Z, a FLAMESONE product, or log in to your approved canteen dashboard with your 7-character code.";

const seo = pageSeo("/register-canteen", title, description);

export const Route = createFileRoute("/register-canteen")({
  head: () => ({
    links: [{ rel: "manifest", href: "/manifest-canteen.webmanifest" }, { rel: "icon", href: "/HUNGRY%20Z%20CANTEEN%20DAHSBOARD%20LOGO.png", type: "image/png" }, seo.canonical],
    meta: seo.meta,
  }),
  component: RegisterCanteenPage,
});

function RegisterCanteenPage() {
  const navigate = useNavigate();
  const getOwnerAccess = useServerFn(getCanteenOwnerAccess);
  const siteNavigationEnabled = useBackNavigationEnabled();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!isStandaloneApp() || params.get("hungry_app") !== "canteen") return;

    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (error || !data.user) return;
        const access = await getOwnerAccess({ data: {} });
        if (active && access.linked && access.status === "approved") {
          navigate({ to: "/canteen", replace: true });
        }
      } catch {
        // Keep the register/login page available if an existing owner session can't be restored.
      }
    })();

    return () => { active = false; };
  }, [getOwnerAccess, navigate]);

  return (
    <>
      <Navbar />
      <main>
        <CanteenSection />
      </main>
      {siteNavigationEnabled && <Footer />}
    </>
  );
}
