// A PDF of event tokens to print and cut out: ten on each A4 page, each with its own QR code.
import { drawPageHeading, createCanvas, downloadPdfBlob, fillRounded, FONT, imagesToPdf, jpegBytes, LINE, MARGIN, PAGE_HEIGHT, PAGE_WIDTH, RED } from "@/lib/order-bill-pdf";

export type SheetToken = { id: string; number: string };
export type SheetEvent = { name: string; when: string; venue: string; canteen: string };
const PER_PAGE = 10;
const TOP = 268, GAP = 24;
const WIDTH = (PAGE_WIDTH - MARGIN * 2 - GAP) / 2;
const HEIGHT = (PAGE_HEIGHT - TOP - 60 - GAP * 4) / 5;

function clip(context: CanvasRenderingContext2D, text: string, width: number) {
  if (context.measureText(text).width <= width) return text;
  let short = text;
  while (short && context.measureText(`${short}…`).width > width) short = short.slice(0, -1);
  return `${short.trimEnd()}…`;
}

/** `qr` gives the drawn QR code of a token. */
export function tokenSheetPages(event: SheetEvent, tokens: SheetToken[], qr: (id: string) => HTMLCanvasElement | null, factory: () => HTMLCanvasElement = () => document.createElement("canvas")) {
  const pages = [];
  for (let start = 0; start < tokens.length; start += PER_PAGE) {
    const { canvas, context } = createCanvas(factory);
    drawPageHeading(context, "EVENT TOKENS");
    tokens.slice(start, start + PER_PAGE).forEach((token, index) => {
      const x = MARGIN + (index % 2) * (WIDTH + GAP), y = TOP + Math.floor(index / 2) * (HEIGHT + GAP);
      context.strokeStyle = LINE;
      context.lineWidth = 3;
      context.strokeRect(x, y, WIDTH, HEIGHT);
      context.fillStyle = RED;
      fillRounded(context, x, y, 14, HEIGHT, 0);
      const side = 168, text = WIDTH - side - 74;
      const code = qr(token.id);
      if (code) context.drawImage(code, x + WIDTH - side - 20, y + (HEIGHT - side) / 2, side, side);
      context.textAlign = "left";
      context.fillStyle = "#101012";
      context.font = `700 26px ${FONT}`;
      context.fillText(clip(context, event.name, text), x + 36, y + 48);
      context.fillStyle = RED;
      context.font = `700 78px ${FONT}`;
      context.fillText(token.number, x + 34, y + 132);
      context.fillStyle = "#55555c";
      context.font = `500 21px ${FONT}`;
      [event.when, event.venue, event.canteen].filter(Boolean).forEach((line, row) => context.fillText(clip(context, line, text), x + 36, y + 170 + row * 28));
    });
    pages.push({ image: jpegBytes(canvas), width: PAGE_WIDTH, height: PAGE_HEIGHT });
  }
  return pages;
}

export async function downloadTokenSheet(event: SheetEvent, tokens: SheetToken[], qr: (id: string) => HTMLCanvasElement | null) {
  await document.fonts?.ready;
  return downloadPdfBlob(imagesToPdf(tokenSheetPages(event, tokens, qr)), `${event.name.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "") || "Event"}-tokens.pdf`);
}
