import { readFileSync } from "node:fs";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { DASHBOARD_TRANSLATIONS } from "@/lib/dashboard-translations";
import { TAMIL_MALAYALAM } from "@/lib/dashboard-translations-ta-ml";
import { LEGAL_DOCUMENTS } from "@/content/legal";
import { loadDashboardLanguage, localizeDashboard, translateDashboardText } from "@/lib/dashboard-language";

const LANGUAGES = ["hi", "kn", "ta", "ml"] as const;
beforeAll(async () => { await Promise.all([loadDashboardLanguage("hi"), loadDashboardLanguage("ta")]); });

const SCREENS = [
  "src/routes/canteen.tsx",
  ...["BillReceipt", "CanteenAuthShell", "CanteenSearch", "OrderBoard", "StaffAuth", "StaffDashboard", "StaffEvents", "StaffPanel", "ParcelChargePanel", "CollectionModePanel"].map((name) => `src/components/canteen/${name}.tsx`),
  ...["CanteenAnalytics", "CanteenAvailabilityPanel", "CanteenLocationPanel", "CanteenOwnerLoginForm", "CanteenVisibilityPanel", "FeedbackDialog", "NotificationBell", "OfflinePOSAnalytics", "OrderStatusBadge"].map((name) => `src/components/foodexa/${name}.tsx`),
  ...["EventImageField", "EventParts", "EventWizard", "OwnerEvents"].map((name) => `src/components/events/${name}.tsx`),
  "src/lib/faculty-event-flow.ts",
  "src/components/maps/LocationPicker.tsx",
  "src/components/ThemeToggle.tsx",
  "src/lib/back-nav.tsx",
  "src/lib/canteen-search.ts",
  "src/lib/canteen-staff.ts",
  "src/lib/staff.functions.ts",
];
/** Names, codes and technical words that read the same in every language. */
const SAME_EVERYWHERE = new Set(["", "Asia/Kolkata", "HUNGRY Z", "x", "Rs", "- Rs", "UPI", "AM", "PM", "1234567", "official@flamesone.com", "www.flamesone.com", "Min", "10", "min", "Item", "Enter", "Escape", "ArrowDown", "ArrowUp", "AbortError", "Notification", "PushManager", "THANK YOU FOR USING HUNGRY Z", "A FLAMESONE Product"]);
/** Browser tab texts, and the headings inside downloaded Excel and PDF reports, stay in English. */
const NOT_ON_SCREEN = /^(Manage (your HUNGRY Z canteen menu and live orders|your canteen menu and orders on HUNGRY Z)\.|HUNGRY Z ONLINE Canteen Analytics|Metric|Value|Parcel Charge \(₹\)|UPI \(Razorpay\)|Period|Report Period|Month|Quantity Sold|Net Revenue \(₹\)|Sales Status|Sold|Zero sales|Ranking|(Best|Least) 7|Order Date|Order Total \(₹\)|Recognized Revenue \(₹\)|Month Growth %|(ONLINE|OFFLINE) (?!Top 5).+|#7 .+)$/;
const SKIPPED_ATTRIBUTES = /^(className|d|viewBox|id|href|src|type|name|key|value|htmlFor|role|target|rel|style|accept|list|mode|data-.*|inputMode|autoComplete|enterKeyHint|scope|points|fill|stroke|aria-(controls|labelledby|live|haspopup|describedby|current|autocomplete|hidden))$/;

/** Every readable text in a file: page text, labels, and sentences built in code. Values become 7. */
function textsIn(file: string): string[] {
  const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const texts = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isJsxAttribute(node) && SKIPPED_ATTRIBUTES.test(node.name.getText(sf))) return;
    if (ts.isJsxText(node)) {
      const value = node.getText(sf).replace(/\s+/g, " ").trim();
      if (/[A-Za-z]/.test(value)) texts.add(value);
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (/^[A-Z₹+(·. ]/.test(node.text) && /[a-z]{2}|[A-Z]{3}/.test(node.text) && !/^[A-Z][A-Z_0-9]+$|^M\d|[{}<>]|^\.|^ ?\w+-/.test(node.text)) texts.add(node.text.trim());
    } else if (ts.isTemplateExpression(node)) {
      const fixed = node.head.text + node.templateSpans.map((span) => span.literal.text).join(" ");
      if (/[A-Za-z]{3,} |[A-Z][a-z]{2,}/.test(fixed) && !/[<>;]|hungry|\.eq\.|^ · /.test(fixed)) texts.add((node.head.text + node.templateSpans.map((span) => `${/ : "s"$/.test(span.expression.getText(sf)) ? "s" : "7"}${span.literal.text}`).join("")).trim());
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...texts];
}

describe("Canteen Dashboard languages", () => {
  it.each(SCREENS)("has every language for every text in %s", (file) => {
    const missing = textsIn(file).filter((text) => !/[\u0900-\u0cff]/.test(text) && !SAME_EVERYWHERE.has(text) && !NOT_ON_SCREEN.test(text)
      && LANGUAGES.some((language) => {
        const translated = translateDashboardText(text, language);
        // A text that is only half translated is as wrong as one that is not translated at all.
        return translated === text || /[a-z]{3}/.test(translated.replace(/HUNGRY Z|Supabase|Vercel|VITE_VAPID_PUBLIC_KEY|Razorpay|Excel|official@flamesone\.com|[\w.]*flamesone\.com|\.(csv|xlsx|pdf)/g, ""));
      }));
    expect(missing, missing.join("\n")).toEqual([]);
  });

  it("has every language for every policy name and description", () => {
    for (const text of LEGAL_DOCUMENTS.flatMap(({ title, description }) => [title, description])) {
      for (const language of LANGUAGES) expect(translateDashboardText(text, language), `${language}: ${text}`).not.toBe(text);
    }
  });

  it("has all three languages, with the same values, in every row and no text twice", () => {
    const slots = (text: string) => text.match(/\{t?\}/g) ?? [];
    for (const [english, hindi, kannada] of DASHBOARD_TRANSLATIONS) {
      expect(hindi, english).toMatch(/[\u0900-\u097f]/);
      expect(kannada, english).toMatch(/[\u0c80-\u0cff]/);
      expect(kannada, english).not.toMatch(/[\u0900-\u0963]/);
      expect([slots(hindi), slots(kannada)], english).toEqual([slots(english), slots(english)]);
    }
    const english = DASHBOARD_TRANSLATIONS.map(([text]) => text);
    expect(english.filter((text, index) => english.indexOf(text) !== index)).toEqual([]);
  });

  it("has Tamil and Malayalam, in their own scripts and with the same values, for every row", () => {
    const slots = (text: string) => text.match(/\{t?\}/g) ?? [];
    const foreign = /[\u0900-\u0b7f\u0c00-\u0cff]/;
    for (const [english, tamil, malayalam] of TAMIL_MALAYALAM) {
      if (english !== "of") {
        expect(tamil, english).toMatch(/[\u0b80-\u0bff]/);
        expect(malayalam, english).toMatch(/[\u0d00-\u0d7f]/);
      }
      expect(tamil + malayalam, english).not.toMatch(foreign);
      expect([slots(tamil), slots(malayalam)], english).toEqual([slots(english), slots(english)]);
    }
    const listed = TAMIL_MALAYALAM.map(([english]) => english);
    expect(new Set(listed).size).toBe(listed.length);
    expect(DASHBOARD_TRANSLATIONS.map(([english]) => english).filter((english) => /[A-Za-z]/.test(english.replace(/\{t?\}/g, "")) && !listed.includes(english))).toEqual([]);
    expect(translateDashboardText("Monday all day", "ta")).toBe("திங்கள் நாள் முழுவதும்");
    expect(translateDashboardText("OFFLINE cash · paid", "ml")).toBe("ഓഫ്‌ലൈൻ പണം · പണമടച്ചു");
  });

  it("has every language for notifications and cards whose text is put together elsewhere", () => {
    for (const text of ["Order awaiting payment", "Order HG-7: ₹120 to be paid at Counter 1. Confirm the payment to start preparing.", "Give a refund at the counter",
      "HUNGRY Z approved a refund of ₹70 for order HG-7. Give the money to the customer, then confirm it in Online Orders.", "HUNGRY Z replied to your message",
      "ONLINE · Uncollected orders", "ONLINE · Refunded orders", "ONLINE · UPI revenue", "ONLINE · Pay at Counter revenue",
      "New faculty event request", "Event details changed", "Faculty changed the details of 7.", "Event quotation needs changes", "Faculty asked for changes to the quotation for 7.", "Event confirmed", "7 is confirmed for 7.", "Faculty event cancelled",
      "You cannot review this event.", "This event request was already handled.", "This request has already been handled or could not be updated.", "This event token has already been served or cancelled.", "Could not save served quantities.", "1 dish", "7 dishes", "7 people"]) {
      for (const language of LANGUAGES) expect(translateDashboardText(text, language).replace(/HUNGRY Z|HG-7|UPI|Counter 1/g, ""), `${language}: ${text}`).not.toMatch(/[a-z]{3}/);
    }
  });

  it("keeps names and amounts, and picks the most specific sentence", () => {
    expect(translateDashboardText("Mark HZ-100001 as uncollected? This cannot be undone. The customer will be told, and no refund is started.", "hi")).toBe("HZ-100001 को नहीं लिया गया चुनें? इसे वापस नहीं बदला जा सकता। ग्राहक को बताया जाएगा और कोई रिफंड शुरू नहीं होगा।");
    expect(translateDashboardText("Order HZ-1 has been paid. Its 10-minute countdown has started.", "kn")).toContain("HZ-1 ಪಾವತಿಯಾಗಿದೆ. 10 ನಿಮಿಷ");
    expect(translateDashboardText("Could not update Masala Dosa: Please try again.", "hi")).toBe("Masala Dosa अपडेट नहीं हो सका: फिर से कोशिश करें।");
  });

  it("changes text and labels at once, both ways, and never touches the owner's own words", async () => {
    document.body.innerHTML = `<button aria-label="Clear search">Reprint</button><p data-no-translate><b>Reprint</b></p>`;
    const button = document.querySelector("button")!;
    let stop = localizeDashboard(document.body, "hi");
    expect([button.textContent, button.getAttribute("aria-label")]).toEqual(["फिर प्रिंट करें", "खोज साफ़ करें"]);
    const added = document.createElement("i");
    added.textContent = "Reprint";
    added.title = "Reprint";
    document.querySelector("p")!.append(added);
    await new Promise((resolve) => setTimeout(resolve));
    expect([document.querySelector("b")!.textContent, added.textContent, added.title]).toEqual(["Reprint", "Reprint", "Reprint"]);
    stop();
    stop = localizeDashboard(document.body, "kn");
    expect(button.textContent).toBe("ಮರುಮುದ್ರಿಸಿ");
    stop();
    stop = localizeDashboard(document.body, "en");
    expect([button.textContent, button.getAttribute("aria-label")]).toEqual(["Reprint", "Clear search"]);
    stop();
  });
});
