import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Several suites mount the full dashboards in jsdom; one worker per logical core
    // oversubscribes typical dev machines and causes spurious timeouts.
    maxWorkers: "50%",
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
