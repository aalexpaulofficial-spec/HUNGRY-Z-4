// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { sentryVitePlugin } from "@sentry/vite-plugin";

// Sentry source maps: uploaded only when SENTRY_AUTH_TOKEN/ORG/PROJECT exist in the build
// environment (Vercel). Maps are generated "hidden" and deleted after upload, so they are
// never served publicly. Local and Lovable builds without the token are unchanged.
const sentryUpload = Boolean(process.env["SENTRY_AUTH_TOKEN"] && process.env["SENTRY_ORG"] && process.env["SENTRY_PROJECT"]);

export default defineConfig({
  // worker-mailer targets Cloudflare and imports cloudflare:sockets. Vercel uses
  // the nodemailer path, so leave worker-mailer external to its Node bundle.
  vite: {
    plugins: sentryUpload
      ? [sentryVitePlugin({
          org: process.env["SENTRY_ORG"],
          project: process.env["SENTRY_PROJECT"],
          authToken: process.env["SENTRY_AUTH_TOKEN"],
          release: { name: process.env["VERCEL_GIT_COMMIT_SHA"] },
          sourcemaps: { filesToDeleteAfterUpload: [".vercel/output/**/*.map", ".output/**/*.map", "dist/**/*.map"] },
          telemetry: false,
        })]
      : [],
    build: {
      sourcemap: sentryUpload ? "hidden" : undefined,
      rolldownOptions: {
        external: ["worker-mailer"],
      },
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
