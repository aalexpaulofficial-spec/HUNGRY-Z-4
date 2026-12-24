import { createFileRoute } from "@tanstack/react-router";
import { InstallAppPage } from "@/components/canteen/InstallAppPage";

export const Route = createFileRoute("/install/staff")({
  head: () => ({
    links: [
      { rel: "manifest", href: "/manifest-staff.webmanifest" },
      { rel: "icon", href: "/icons/staff-192.png", type: "image/png", sizes: "192x192" },
    ],
    meta: [
      { name: "robots", content: "noindex" },
      { title: "Install HUNGRY Z Staff App" },
      { name: "description", content: "Install the HUNGRY Z Staff App to hand over paid orders at your canteen counter." },
      { name: "theme-color", content: "#050505" },
    ],
  }),
  component: () => <InstallAppPage app="staff" />,
});
