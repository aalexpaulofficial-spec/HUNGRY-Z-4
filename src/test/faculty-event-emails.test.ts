import { describe, expect, it } from "vitest";
import * as T from "@/lib/email-templates";

const data: T.EventEmailData = {
  facultyName: "Asha", canteenName: "FLAMES", eventId: "e1", serial: "EVENT #001", name: "Tea & <b>Talk</b>", category: "Seminars & Conferences", date: "10 Jan 2027", time: "4:30 PM", venue: "Main Hall", people: 100,
  request: "No onion", food: [{ name: "Dosa", qty: 100, price: 35 }], budget: 4000, total: 3500, code: "1234567", facultyNote: "Less oil", canteenNote: "Ready by 4", tokensServed: 90, tokensIssued: 100,
};
const all: [string, T.EmailContent, string][] = [
  ["request", T.eventRequestEmail(data), "canteen"], ["quotation", T.eventQuotationEmail(data), "app"], ["changes", T.eventChangesEmail(data), "canteen"], ["declined", T.eventDeclinedEmail(data), "app"], ["completed", T.eventCompletedEmail(data), "app"],
  ["confirmed for faculty", T.eventConfirmedEmail(data, "faculty"), "app"], ["confirmed for the canteen", T.eventConfirmedEmail(data, "canteen"), "canteen"], ["cancelled for faculty", T.eventCancelledEmail(data, "faculty"), "app"], ["cancelled for the canteen", T.eventCancelledEmail(data, "canteen"), "canteen"],
];

describe("faculty event emails", () => {
  it.each(all)("%s opens the event in the right dashboard and never runs a name as HTML", (_name, mail, page) => {
    expect(mail.subject).toContain("Talk");
    for (const body of [mail.text, mail.html]) expect(body).toContain(`/${page}?eventId=e1`);
    expect(mail.html).not.toContain("<b>Talk</b>");
    expect(mail.html).toContain("Main Hall");
    expect(mail.text).toContain("10 Jan 2027, 4:30 PM");
  });
  it("gives the access code to the faculty member only", () => {
    expect(T.eventConfirmedEmail(data, "faculty").text).toContain("1234567");
    expect(T.eventConfirmedEmail(data, "canteen").text + T.eventConfirmedEmail(data, "canteen").html).not.toContain("1234567");
  });
  it("carries the notes, totals and served tokens", () => {
    expect(T.eventRequestEmail(data).text).toContain("No onion");
    expect(T.eventQuotationEmail(data).text).toContain("Total: ₹3,500");
    expect(T.eventChangesEmail(data).text).toContain("Less oil");
    expect(T.eventDeclinedEmail(data).text).toContain("Ready by 4");
    expect(T.eventCompletedEmail(data).text).toContain("Tokens served: 90 of 100");
  });
});
