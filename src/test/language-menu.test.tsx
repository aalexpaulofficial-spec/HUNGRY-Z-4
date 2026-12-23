import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { LanguageMenu, type DashboardLanguage } from "@/lib/dashboard-language";

function Page() {
  const [language, setLanguage] = useState<DashboardLanguage>("en");
  return <LanguageMenu language={language} onChange={setLanguage} />;
}

it("shows the chosen language beside the globe and changes it with every choice", () => {
  render(<Page />);
  let shown = "English";
  for (const [english, label] of [["Hindi", "हिंदी"], ["Kannada", "ಕನ್ನಡ"], ["Tamil", "தமிழ்"], ["Malayalam", "മലയാളം"], ["", "English"]] as const) {
    fireEvent.click(screen.getByRole("button", { name: `Language ${shown}` }));
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(5);
    fireEvent.click(screen.getByRole("menuitemradio", { name: `${label} ${english}`.trim() }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    shown = label;
    expect(screen.getByRole("button", { name: `Language ${shown}` })).toHaveFocus();
  }
});
