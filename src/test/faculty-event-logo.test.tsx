import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EventLogoCropAdjust, EventLogoImage, createCroppedEventLogoFile } from "@/components/foodexa/FacultyEventLogo";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// Faculty event images use one fixed 16:10 landscape frame everywhere
// (upload preview, Faculty and Canteen cards), and uploads are cropped to it.
describe("responsive faculty event logos", () => {
  it.each([
    ["wide logo", "wide-logo.png"],
    ["portrait logo", "portrait-logo.jpg"],
    ["square logo", "square-logo.png"],
  ])("shows a %s in the same fixed 16:10 responsive frame", (_name, filename) => {
    const { container } = render(<EventLogoImage src="/logo" alt={filename} />);
    expect(screen.getByAltText(filename)).toHaveClass("object-cover", "h-full", "w-full");
    expect(container.firstElementChild).toHaveClass("aspect-[16/10]", "w-full", "overflow-hidden", "rounded-2xl");
  });

  it("offers an adjust preview with zoom, position and drag controls in the 16:10 frame", async () => {
    const onCropChange = vi.fn();
    render(<EventLogoCropAdjust src="blob:logo" onCropChange={onCropChange} />);
    const toggle = screen.getByRole("checkbox", { name: "Adjust event image" });
    expect(toggle).toBeChecked();
    await waitFor(() => expect(onCropChange).toHaveBeenLastCalledWith({ zoom: 1.2, x: 0.5, y: 0.5 }));

    const preview = screen.getByRole("img", { name: "Draggable event logo crop preview" });
    expect(preview).toHaveClass("aspect-[16/10]", "touch-none", "overflow-hidden");
    expect(preview.querySelector("img")).toHaveClass("object-cover");

    fireEvent.change(screen.getByRole("slider", { name: "Event image zoom" }), { target: { value: "2" } });
    await waitFor(() => expect(onCropChange).toHaveBeenLastCalledWith(expect.objectContaining({ zoom: 2 })));
    fireEvent.click(screen.getByRole("button", { name: "Move event image left" }));
    await waitFor(() => expect(onCropChange).toHaveBeenLastCalledWith(expect.objectContaining({ x: 0.58 })));

    fireEvent.click(toggle);
    await waitFor(() => expect(onCropChange).toHaveBeenLastCalledWith(null));
    expect(screen.queryByRole("slider", { name: "Event image zoom" })).not.toBeInTheDocument();
  });

  it("creates an adjusted 16:10 derivative while retaining the original file object", async () => {
    const file = new File(["original-image-bytes"], "wide-event.jpg", { type: "image/jpeg", lastModified: 100 });
    const drawImage = vi.fn();
    const bitmap = { width: 4000, height: 1000, close: vi.fn() };
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(new Blob(["adjusted-image-bytes"], { type: "image/jpeg" })));

    const adjusted = await createCroppedEventLogoFile(file, { zoom: 2, x: 0.25, y: 0.5 });
    expect(adjusted).not.toBe(file);
    expect(adjusted.name).toBe(file.name);
    expect(adjusted.type).toBe("image/jpeg");
    // 4000×1000 → widest 16:10 window is 1600×1000; zoom 2 → 800×500.
    expect(drawImage.mock.calls[0]).toEqual([bitmap, 800, 250, 800, 500, 0, 0, 800, 500]);
    expect(bitmap.close).toHaveBeenCalledOnce();
    expect(file.size).toBe("original-image-bytes".length);
  });

  it.each([
    ["portrait", 900, 1800, 900, 563],
    ["square", 1200, 1200, 1200, 750],
    ["small landscape", 800, 450, 720, 450],
  ] as const)("crops a %s image to the 16:10 frame", async (name, width, height, expectedWidth, expectedHeight) => {
    const bitmap = { width, height, close: vi.fn() };
    const drawImage = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(new Blob(["adjusted"], { type: "image/png" })));

    await createCroppedEventLogoFile(new File(["source"], `${name}.png`, { type: "image/png" }), { zoom: 1, x: 0.5, y: 0.5 });
    const args = drawImage.mock.calls[0]!;
    expect(args.slice(5)).toEqual([0, 0, expectedWidth, expectedHeight]);
    expect(Math.abs(expectedWidth / expectedHeight - 1.6)).toBeLessThan(0.01);
    expect(bitmap.close).toHaveBeenCalledOnce();
  });
});
