import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

vi.mock("@/components/foodexa/use-gsap", () => ({ useGsap: () => ({ current: null }) }));
vi.mock("@/components/foodexa/Phone", () => ({ Phone: () => null }));
vi.mock("@/components/foodexa/HeroInstallButton", () => ({ HeroInstallButton: () => null }));
import { Hero } from "@/components/foodexa/Hero";

it("says A PRODUCT OF FLAMESONE once, linked to flamesone.com, then HUNGRY Z and its tagline", () => {
  const { container } = render(<Hero />);
  const text = container.textContent!;
  expect(text.trim()).toMatch(/^A PRODUCT OF\s*FLAMESONE\s*HUNGRY Z\s*SMART CAMPUS FOOD ORDERING/);
  expect(text.match(/FLAMESONE/g)).toHaveLength(1);
  expect(screen.getByRole("link", { name: "FLAMESONE" })).toHaveAttribute("href", "https://www.flamesone.com/");
});
