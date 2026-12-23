import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cookiePolicy, dataRetentionPolicy, isLegalPath, LEGAL_DOCUMENTS, LEGAL_EMAIL, paymentPolicy, privacyPolicy, refundPolicy, termsConditions, type LegalDocument } from "@/content/legal";

const allText = (document: LegalDocument) => [document.title, document.intro, ...document.sections.flatMap((section) => [section.title, ...section.paragraphs])].join(" ");
const lower = (document: LegalDocument) => allText(document).toLowerCase();
const PATHS = ["/privacy", "/terms", "/refund-policy", "/payment-policy", "/cookie-policy", "/canteen-owner-terms", "/data-retention", "/disclaimer", "/grievance"];

describe("published HUNGRY Z legal content", () => {
  it("publishes all nine policies, each with its own page, footer link and sitemap entry", () => {
    expect(LEGAL_DOCUMENTS.map((document) => document.path)).toEqual(PATHS);
    const sitemap = readFileSync("public/sitemap.xml", "utf8");
    for (const path of PATHS) {
      expect(isLegalPath(path)).toBe(true);
      expect(existsSync(`src/routes${path}.tsx`), path).toBe(true);
      expect(sitemap).toContain(`https://www.hungryz.in${path}<`);
    }
    expect(isLegalPath("/auth")).toBe(false);
    expect(readFileSync("src/components/foodexa/Footer.tsx", "utf8")).toContain("LEGAL_DOCUMENTS");
  });

  it.each(LEGAL_DOCUMENTS.map((document) => [document.title, document] as const))("%s names FLAMESONE and the contact email, and shows no revision date", (_, document) => {
    expect(allText(document)).toContain("a FLAMESONE Product");
    expect(allText(document)).toContain(LEGAL_EMAIL);
    expect(lower(document)).not.toMatch(/last updated|effective date|revised on|version \d|\btodo\b|lorem/);
  });

  it("does not offer the food scan, which is switched off", () => {
    for (const document of LEGAL_DOCUMENTS) if (/food[- ](photo )?scan/i.test(allText(document))) expect(lower(document)).toMatch(/not available/);
  });

  it("names the services and data HUNGRY Z really uses", () => {
    const privacy = allText(privacyPolicy);
    for (const word of ["Razorpay", "Supabase", "Vercel", "Resend", "location", "notifications", "seven-digit event access code", "not sent to HUNGRY Z's server"]) expect(privacy).toContain(word);
    expect(allText(paymentPolicy)).toContain("Razorpay");
    expect(lower(cookiePolicy)).toContain("sign");
    expect(lower(dataRetentionPolicy)).toContain("delete");
  });

  it("keeps event tokens separate from food orders", () => {
    expect(lower(termsConditions)).toContain("token");
    expect(lower(termsConditions)).toContain("approved");
  });

  it("states refund review, timing and Razorpay confirmation", () => {
    const refund = lower(refundPolicy);
    expect(refund).toContain("1–5 business days after approval");
    expect(refund).not.toMatch(/is refunded automatically|starts a full refund automatically|5–7/);
    expect(refund).toContain("invoice");
    expect(refund).toContain("razorpay");
    expect(refund).toMatch(/review/);
  });
});
