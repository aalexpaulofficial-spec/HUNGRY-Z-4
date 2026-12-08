import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { getScannedOrderReference } from "@/lib/order-qr";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // This is a client-side navigation guard. getUser() makes a network request
    // on every app open and can fail on a mobile resume before auth refresh has
    // completed; the server still validates every privileged operation.
    let user: User | null = null;
    try {
      const { data, error } = await supabase.auth.getSession();
      if (!error) user = data.session?.user ?? null;
    } catch {
      // Treat an unreadable/expired local session as signed out instead of
      // letting a transient mobile network failure render the root error page.
    }
    if (!user) {
      const scannedOrderId = getScannedOrderReference(location.pathname, location.searchStr);
      throw redirect({ to: "/auth", search: { mode: "login", ...(scannedOrderId ? { orderId: scannedOrderId } : {}) } });
    }
    return { user };
  },
  component: () => <Outlet />,
});
