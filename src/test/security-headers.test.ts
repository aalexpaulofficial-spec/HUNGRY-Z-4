// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("@/lib/error-capture", () => ({ consumeLastCapturedError: () => undefined }));
vi.mock("@/lib/server-error-alert", () => ({ alertServerError: async () => undefined }));
import { withSecurityHeaders } from "@/server";

it("protects the live site and keeps cookies, camera and location working", async () => {
  const from = new Response("hi", { status: 201 });
  from.headers.append("set-cookie", "a=1"); from.headers.append("set-cookie", "b=2");
  const to = withSecurityHeaders(new Request("https://www.hungryz.in/app"), from);
  expect([to.status, await to.text(), to.headers.getSetCookie()]).toEqual([201, "hi", ["a=1", "b=2"]]);
  expect(to.headers.get("x-content-type-options")).toBe("nosniff");
  expect(to.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
  expect(to.headers.get("permissions-policy")).toBe("camera=(self), geolocation=(self), microphone=()");
});
it("changes nothing on other hosts", () => {
  const answer = new Response("hi");
  for (const url of ["http://localhost:5180/", "https://nothungryz.in/", "https://hungryz.in.evil.com/"]) expect(withSecurityHeaders(new Request(url), answer)).toBe(answer);
});
