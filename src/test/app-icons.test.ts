// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Manifest = { id: string; name: string; short_name: string; start_url: string; icons: { src: string; sizes: string; purpose: string }[] };
const APPS = [
  { file: "student", icon: "order", name: "HUNGRY Z", id: "/?hungry_app=student", start: "/auth?hungry_app=student" },
  { file: "canteen", icon: "canteen", name: "HUNGRY Z Canteen", id: "/canteen?hungry_app=canteen", start: "/canteen?hungry_app=canteen" },
  { file: "staff", icon: "staff", name: "HUNGRY Z Staff", id: "/canteen?hungry_app=staff", start: "/canteen?login=staff&hungry_app=staff" },
];
/** Width and height as written in the PNG file itself. */
const pngSize = (file: string) => { const png = readFileSync(`public${file}`); return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`; };

describe.each(APPS)("the $name app", ({ file, icon, name, id, start }) => {
  const manifest = JSON.parse(readFileSync(`public/manifest-${file}.webmanifest`, "utf8")) as Manifest;
  it("has its own name, and still opens the same place as the app people already installed", () => {
    expect([manifest.name, manifest.short_name, manifest.id, manifest.start_url]).toEqual([name, name, id, start]);
  });
  it("uses only its own icons, each in the size it says", () => {
    for (const item of manifest.icons) {
      expect(item.src).toContain(`/icons/app-${icon}-`);
      expect(pngSize(item.src), item.src).toBe(item.sizes);
    }
    for (const purpose of ["any", "maskable"]) expect(manifest.icons.filter((item) => item.purpose === purpose).map((item) => item.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(pngSize(`/icons/app-${icon}-apple-180.png`)).toBe("180x180");
  });
});
