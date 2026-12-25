import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { backendConfigured } from "@/lib/backend-config";
import { inWrongLoginArea } from "@/lib/login-area";
import { clearSessionState } from "@/lib/session-state";
import { GlobalLoadingScreen } from "@/components/foodexa/GlobalLoadingScreen";
import { TapRipple } from "@/components/foodexa/UserKit";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { AdminLogin, ownAdminRole } from "@/components/admin/AdminLogin";
import { secondStepNeeded } from "@/components/admin/SecondStep";
import "@/components/admin/admin.css";

export const Route = createFileRoute("/admin")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "HUNGRY Z Admin" },
      { name: "description", content: "HUNGRY Z administration." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "HUNGRY Z Admin" },
      { property: "og:description", content: "HUNGRY Z administration." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPage,
});

function AdminPage() {
  const [state, setState] = useState<"loading" | "login" | "ok">("loading");
  const [gateError, setGateError] = useState("");
  const [stepNeeded, setStepNeeded] = useState<"code" | "setup" | null>(null);
  const [adminUserId, setAdminUserId] = useState("");
  const check = useCallback(async () => {
    setGateError("");
    setStepNeeded(null);
    try {
      const { data, error } = await supabase.auth.getUser();
      // Supabase reports AuthSessionMissingError for a normal signed-out visitor.
      // That is the expected state for the hidden Admin login screen, not a backend failure.
      if (error && error.name !== "AuthSessionMissingError") {
        throw new Error("Could not verify the current Supabase session. Please try signing in again.");
      }
      if (!data.user) { setAdminUserId(""); return setState("login"); }
      const next = await secondStepNeeded();
      // Without an authenticator app the dashboard stays closed until one is set up.
      if (next === "code" || (next === "setup" && (await ownAdminRole(data.user.id)).isAdmin)) { setAdminUserId(""); setStepNeeded(next); return setState("login"); }
      const { data: isAdmin, error: roleError } = await supabase.rpc("has_role", { _user_id: data.user.id, _role: "admin" });
      if (roleError) throw new Error("Could not verify your Admin role in Supabase. Please try again.");
      setAdminUserId(isAdmin ? data.user.id : "");
      setState(isAdmin ? "ok" : "login");
      if (!isAdmin) setGateError(`This device is signed in as ${data.user.email ?? "another account"}, which is not an admin. Log in below with the admin account.`);
    } catch (error) {
      setState("login");
      setGateError(error instanceof Error ? error.message : "Could not connect to the Admin backend. Please try again.");
    }
  }, []);
  // The login can change while this page is open: it ends, or another admin tab logs in or out. Check again at once, so
  // the dashboard never stays open for an account that the server refuses.
  useEffect(() => {
    if (state !== "ok") return;
    let timer: number | undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id === adminUserId) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void check().then(() => { if (!session) setGateError("Your admin login has ended. Please log in again."); }), 0);
    });
    return () => { window.clearTimeout(timer); data.subscription.unsubscribe(); };
  }, [state, adminUserId, check]);
  useEffect(() => {
    if (inWrongLoginArea()) return; // The page is about to load again with the admin login.
    if (backendConfigured) check();
    else {
      setState("login");
      setGateError("The Supabase browser configuration is missing. Admin sign-in is unavailable until the backend is configured.");
    }
  }, [check]);
  if (state === "loading") return <GlobalLoadingScreen tone="student" />;
  if (state === "login") return <div className="oz-page"><TapRipple /><AdminLogin key={stepNeeded ?? "login"} onDone={check} initialError={gateError} stepNeeded={stepNeeded} /></div>;
  return <AdminDashboard userId={adminUserId} onSignOut={async () => { clearSessionState("hungry-admin-dashboard-tab"); setGateError(""); setAdminUserId(""); setState("login"); await supabase.auth.signOut({ scope: "local" }); }} />;
}
