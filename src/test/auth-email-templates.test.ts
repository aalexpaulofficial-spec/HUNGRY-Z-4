import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const templateRoot = path.resolve(__dirname, "../../supabase/templates");
const authTemplates = [
  "confirmation.html",
  "recovery.html",
  "invite.html",
  "magic_link.html",
  "email_change.html",
  "reauthentication.html",
  "password_changed_notification.html",
  "email_changed_notification.html",
];

describe("branded Supabase Auth email templates", () => {
  it.each(authTemplates)("includes the full HUNGRY Z identity in %s", (file) => {
    const html = readFileSync(path.join(templateRoot, file), "utf8");
    expect(html).toContain("https://www.hungryz.in/hungryz-email-logo.png");
    expect(html).toContain("HUNGRY Z</p>");
    expect(html).toContain("— Team HUNGRY Z");
    expect(html).toContain("https://www.hungryz.in/social-youtube-email.png");
    expect(html).not.toMatch(/instagram|whatsapp|linkedin/i);
    expect(html).toContain('href="https://www.hungryz.in/privacy" style="color:#555;text-decoration:underline">Privacy Policy</a>');
    expect(html).toContain('href="https://www.hungryz.in/terms" style="color:#555;text-decoration:underline">Terms &amp; Conditions</a>');
    expect(html).toContain('href="https://www.youtube.com/@FLAMESONEOFFICIAL" aria-label="FLAMESONE on YouTube"');
    expect(html).not.toMatch(/hungryofficial\.vercel\.app|hungryzq\.vercel\.app/i);
  });

  it("keeps Supabase verification and recovery token URLs intact", () => {
    expect(readFileSync(path.join(templateRoot, "confirmation.html"), "utf8")).toContain("{{ .ConfirmationURL }}");
    expect(readFileSync(path.join(templateRoot, "recovery.html"), "utf8")).toContain("{{ .ConfirmationURL }}");
  });
});
