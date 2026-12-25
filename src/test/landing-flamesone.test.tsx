import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

vi.mock("@/components/foodexa/use-gsap", () => ({ useGsap: () => ({ current: null }) }));
vi.mock("@/components/foodexa/Phone", () => ({ Phone: () => null }));
vi.mock("@/components/foodexa/HeroInstallButton", () => ({ HeroInstallButton: () => null }));
import { Hero } from "@/components/foodexa/Hero";

it("shows FLAMESONE first, before HUNGRY Z, and links it to flamesone.com", () => {
  const { container } = render(<Hero />);
  const text = container.textContent!;
  expect(text.trim().startsWith("FLAMESONE")).toBe(true);
  expect(text.indexOf("FLAMESONE")).toBeLessThan(text.indexOf("HUNGRY Z"));
  expect(text).toContain("A FLAMESONE Product");
  for (const link of screen.getAllByRole("link", { name: "FLAMESONE" })) expect(link).toHaveAttribute("href", "https://www.flamesone.com/");
});
