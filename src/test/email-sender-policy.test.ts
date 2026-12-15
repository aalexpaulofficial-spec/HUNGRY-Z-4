import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const appRoot = path.join(root, "src");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "test" ? [] : sourceFiles(fullPath);
    return /\.[cm]?[jt]sx?$/.test(entry.name) ? [fullPath] : [];
  });
}

describe("HUNGRY Z email sender policy", () => {
  it("allows direct SMTP transport only in the shared mailer", () => {
    const transportFiles = sourceFiles(appRoot)
      .filter((file) => /\b(?:sendMail|createTransport)\s*\(|\bWorkerMailer\.send\s*\(/.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(root, file).replaceAll("\\", "/"));

    expect(transportFiles).toEqual(["src/lib/mailer.server.ts"]);
  });

  it("restricts application mail to Resend and the official sender", () => {
    const mailer = readFileSync(path.join(appRoot, "lib/mailer.server.ts"), "utf8");
    const exampleEnv = readFileSync(path.join(root, ".env.example"), "utf8");

    expect(mailer).toContain('if (host !== "smtp.resend.com")');
    expect(mailer).toContain('if (fromEmail !== "no-reply@hungryz.in")');
    expect(mailer).toContain('process.env["SMTP_HOSTRESEND"]');
    expect(mailer).toContain('process.env["SMTP_PASSRESEND"]');
    expect(mailer).toContain('process.env["SMTP_FROMRESEND"]');
    expect(mailer).not.toContain("smtp.gmail.com");
    expect(exampleEnv).toContain("SMTP_FROM=HUNGRY Z <no-reply@hungryz.in>");
    expect(exampleEnv).not.toContain("GMAIL_APP_PASSWORD");
    expect(exampleEnv).not.toContain("GMAIL_USER=");
  });

  it("documents Resend as the separate Supabase Auth SMTP sender", () => {
    const authGuide = readFileSync(path.join(root, "supabase/templates/README.md"), "utf8");

    expect(authGuide).toContain("Sender email: `no-reply@hungryz.in`");
    expect(authGuide).toContain("Host: `smtp.resend.com`");
    expect(authGuide).toContain("Do not configure Gmail SMTP");
    expect(authGuide).not.toContain("Gmail SMTP settings unchanged");
  });
});
