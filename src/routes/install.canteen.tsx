import { createFileRoute } from "@tanstack/react-router";
import { InstallAppPage } from "@/components/canteen/InstallAppPage";

export const Route = createFileRoute("/install/canteen")({
  head: () => ({
    links: [
      { rel: "manifest", href: "/manifest-canteen.webmanifest" },
      { rel: "icon", href: "/icons/canteen-192.png", type: "image/png", sizes: "192x192" },
    ],
    meta: [
      { title: "Install HUNGRY Z Canteen Dashboard" },
      { name: "description", content: "Install HUNGRY Z Canteen Dashboard to manage your canteen." },
      { name: "theme-color", content: "#050505" },
    ],
  }),
  component: () => <InstallAppPage app="canteen" />,
});
