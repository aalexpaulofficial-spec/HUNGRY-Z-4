// Draws a report from analytics-report.ts as A4 pages in the look of the Canteen Dashboard.
import { rupees, type Report, type ReportTable } from "@/lib/analytics-report";
import { downloadPdfBlob, fillRounded, imagesToPdf, jpegBytes, PAGE_HEIGHT, PAGE_WIDTH, wrapText } from "@/lib/order-bill-pdf";
import { RECEIPT_LOGO } from "@/lib/receipt-logo";

type Ctx = CanvasRenderingContext2D;
type Draw = (c: Ctx) => void;
export type ReportHead = { canteenName: string; generatedAt: Date };

const M = 72, W = PAGE_WIDTH - M * 2, BOTTOM = PAGE_HEIGHT - 104;
const RED = "#e60012", DEEP = "#d3000f", BAND = "#fdecee", TINT = "#fef6f6", TITLE = "#1a0f10", TEXT = "#3c3334", GREY = "#756f70", LINE = "#efe8e8", GREEN = "#35a64a", AMBER = "#f0a020";
const COLOURS: Record<string, string> = { Completed: GREEN, Paid: GREEN, "In progress": AMBER, "Refund in progress": AMBER, Uncollected: "#9b9596", "Not paid": "#9b9596", Cancelled: RED, Failed: RED, Refunded: "#4a3436", Cash: GREEN, UPI: RED, Card: "#4a3436" };
const face = (size: number, weight = 400) => `${weight} ${size}px Manrope, 'Noto Sans Devanagari', Arial, sans-serif`;

function text(c: Ctx, value: string, x: number, y: number, size: number, colour = TEXT, weight = 400, align: CanvasTextAlign = "left", max?: number) {
  c.font = face(size, weight);
  c.fillStyle = colour;
  c.textAlign = align;
  c.fillText(max ? clip(c, value, max) : value, x, y);
  c.textAlign = "left";
}
function box(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) { c.fillStyle = fill; fillRounded(c, x, y, w, h, r); }
function card(c: Ctx, x: number, y: number, w: number, h: number) { box(c, x, y, w, h, 22, LINE); box(c, x + 2, y + 2, w - 4, h - 4, 20, "#ffffff"); }
function clip(c: Ctx, value: string, max: number) {
  if (c.measureText(value).width <= max) return value;
  let cut = value;
  while (cut.length > 1 && c.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}
/** wrapText keeps a long unbroken word whole; in a table it must not run into the next column. */
const lines = (c: Ctx, value: string, max: number) => wrapText(c, value, max).map((line) => clip(c, line, max));
function niceTop(value: number) {
  if (value <= 0) return 4;
  const step = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 4, 5, 8, 10].find((n) => n * step >= value) ?? 10) * step;
}

function firstHeader(c: Ctx, report: Report, head: ReportHead, logo: CanvasImageSource | null) {
  if (logo) c.drawImage(logo, M, 44, 96, 96);
  const x = M + (logo ? 116 : 0);
  text(c, "HUNGRY Z", x, 92, 38, TITLE, 700);
  text(c, "Canteen Dashboard", x, 124, 20, GREY, 500);
  text(c, "A FLAMESONE Product", PAGE_WIDTH - M, 92, 20, DEEP, 700, "right");
  text(c, "hungryz.in", PAGE_WIDTH - M, 122, 18, GREY, 500, "right");
  box(c, M, 168, W, 192, 28, RED);
  text(c, `${report.channel} ANALYTICS REPORT`, M + 36, 216, 18, "#ffffff", 700);
  text(c, head.canteenName, M + 36, 270, 42, "#ffffff", 700, "left", W - 72);
  text(c, "Report period", M + 36, 312, 16, "#ffffff", 500);
  text(c, report.period, M + 36, 338, 21, "#ffffff", 700);
  text(c, "Generated on", PAGE_WIDTH - M - 36, 312, 16, "#ffffff", 500, "right");
  text(c, new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(head.generatedAt), PAGE_WIDTH - M - 36, 338, 21, "#ffffff", 700, "right");
}
function nextHeader(c: Ctx, report: Report, head: ReportHead, logo: CanvasImageSource | null) {
  if (logo) c.drawImage(logo, M, 36, 52, 52);
  text(c, head.canteenName, M + (logo ? 66 : 0), 60, 21, TITLE, 700, "left", 560);
  text(c, `${report.channel === "ONLINE" ? "Online" : "Offline"} analytics report`, M + (logo ? 66 : 0), 84, 16, GREY, 500);
  text(c, report.period, PAGE_WIDTH - M, 72, 18, TITLE, 600, "right");
  box(c, M, 104, W, 3, 1, RED);
}
function footer(c: Ctx, page: number, pages: number) {
  box(c, M, PAGE_HEIGHT - 78, W, 2, 1, LINE);
  text(c, "HUNGRY Z  ·  A FLAMESONE Product", M, PAGE_HEIGHT - 44, 16, GREY, 600);
  text(c, "hungryz.in", PAGE_WIDTH / 2, PAGE_HEIGHT - 44, 16, GREY, 500, "center");
  text(c, `Page ${page} of ${pages}`, PAGE_WIDTH - M, PAGE_HEIGHT - 44, 16, DEEP, 700, "right");
}

function cards(c: Ctx, y: number, items: Report["cards"]) {
  const gap = 16, w = (W - gap * 3) / 4;
  items.forEach((item, i) => {
    const x = M + (i % 4) * (w + gap), top = y + Math.floor(i / 4) * 138;
    if (item.main) box(c, x, top, w, 122, 22, BAND); else card(c, x, top, w, 122);
    text(c, item.label, x + 22, top + 36, 17, item.main ? DEEP : GREY, 600, "left", w - 44);
    text(c, item.value, x + 22, top + 75, item.value.length > 11 ? 24 : 31, item.main ? DEEP : TITLE, 700, "left", w - 44);
    if (item.hint) text(c, item.hint, x + 22, top + 102, 15, GREY, 500, "left", w - 44);
  });
}
const heading = (c: Ctx, value: string, x: number, y: number) => text(c, value, x, y, 23, TITLE, 700);

function trend(c: Ctx, y: number, { title, countLabel, points }: Report["trend"]) {
  card(c, M, y, W, 372);
  heading(c, title, M + 28, y + 46);
  const left = M + 116, right = M + W - 28, slot = (right - left) / Math.max(1, points.length), bar = Math.min(46, slot * 0.62);
  const panel = (top: number, height: number, label: string, values: number[], colour: string, name: (n: number) => string, steps: number) => {
    const max = niceTop(Math.max(0, ...values));
    text(c, label, M + 28, top - 14, 15, GREY, 600);
    for (let i = 0; i <= steps; i++) {
      const at = top + height - (height * i) / steps;
      box(c, left, at, right - left, i ? 1 : 2, 0, i ? LINE : "#d9d0d0");
      text(c, name((max * i) / steps), left - 12, at + 5, 14, GREY, 500, "right");
    }
    values.forEach((v, i) => { if (v > 0) { const h = Math.max(3, (height * v) / max); box(c, left + slot * i + (slot - bar) / 2, top + height - h, bar, h, Math.min(6, h / 2), colour); } });
  };
  panel(y + 88, 136, "Revenue", points.map((p) => p.amount), RED, (n) => rupees(n), 4);
  panel(y + 264, 50, countLabel, points.map((p) => p.count), "#4a3436", (n) => String(Math.round(n * 10) / 10), 1);
  const every = Math.max(1, Math.ceil(76 / slot));
  points.forEach((p, i) => { if (i % every === 0) text(c, p.label, left + slot * (i + 0.5), y + 344, 14, GREY, 500, "center"); });
}

function donut(c: Ctx, x: number, y: number, w: number, { title, parts }: Report["donuts"][number]) {
  card(c, x, y, w, 270);
  heading(c, title, x + 28, y + 46);
  const total = parts.reduce((n, [, count]) => n + count, 0), cx = x + 128, cy = y + 160;
  c.lineWidth = 30;
  let from = -Math.PI / 2;
  for (const [name, count] of total ? parts.filter((p) => p[1] > 0) : ([["", 1]] as [string, number][])) {
    const to = from + (Math.PI * 2 * count) / (total || 1);
    c.beginPath();
    c.strokeStyle = name ? COLOURS[name] ?? "#c9a3a6" : LINE;
    c.arc(cx, cy, 68, from, to);
    c.stroke();
    from = to;
  }
  c.lineWidth = 1;
  text(c, total.toLocaleString("en-IN"), cx, cy + 10, 28, TITLE, 700, "center");
  const shown = parts.slice(0, 5), top = cy - (shown.length - 1) * 19;
  shown.forEach(([name, count], i) => {
    const at = top + i * 38;
    box(c, x + 236, at - 7, 14, 14, 7, COLOURS[name] ?? "#c9a3a6");
    text(c, name, x + 260, at + 6, 16, TEXT, 500, "left", w - 384);
    text(c, `${count.toLocaleString("en-IN")}  (${total ? Math.round((count / total) * 100) : 0}%)`, x + w - 28, at + 6, 16, TITLE, 700, "right");
  });
}

function bars(c: Ctx, x: number, y: number, w: number, h: number, { title, rows, empty }: Report["bars"][number]) {
  card(c, x, y, w, h);
  heading(c, title, x + 28, y + 46);
  if (!rows.length) return text(c, empty, x + 28, y + 92, 17, GREY);
  const max = Math.max(1, ...rows.map((r) => r.amount));
  rows.forEach((r, i) => {
    const at = y + 84 + i * 54;
    text(c, r.name, x + 28, at, 17, TEXT, 600, "left", w - 280);
    text(c, `${r.detail}   `, x + w - 122, at, 15, GREY, 500, "right");
    text(c, rupees(Math.round(r.amount)), x + w - 28, at, 17, TITLE, 700, "right");
    box(c, x + 28, at + 11, w - 56, 9, 4, BAND);
    if (r.amount > 0) box(c, x + 28, at + 11, Math.max(9, ((w - 56) * r.amount) / max), 9, 4, RED);
  });
}

function hours(c: Ctx, y: number, { title, counts }: Report["hours"]) {
  card(c, M, y, W, 230);
  heading(c, title, M + 28, y + 46);
  const max = Math.max(1, ...counts), slot = (W - 56) / 24, busiest = counts.indexOf(max);
  if (counts[busiest]) text(c, `Busiest from ${hourName(busiest)} to ${hourName((busiest + 1) % 24)}`, M + W - 28, y + 44, 17, DEEP, 600, "right");
  counts.forEach((n, i) => {
    const x = M + 28 + slot * i, h = n ? Math.max(4, (84 * n) / max) : 2;
    box(c, x + 6, y + 184 - h, slot - 12, h, Math.min(6, h / 2), n ? (n === max ? RED : "#f3a3a9") : LINE);
    if (n) text(c, String(n), x + slot / 2, y + 176 - h, 14, TITLE, 600, "center");
    if (i % 2 === 0) text(c, hourName(i), x + slot / 2, y + 210, 13, GREY, 500, "center");
  });
}
const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;

/** Decides what goes on which page. Nothing is painted yet, so every page can say how many there are. */
export function layoutReport(c: Ctx, report: Report): Draw[][] {
  const pages: Draw[][] = [[]];
  let y = 384;
  const put = (draw: Draw) => { pages.at(-1)!.push(draw); };
  const newPage = () => { pages.push([]); y = 136; };
  const room = (height: number) => { if (y + height > BOTTOM) newPage(); };
  const block = (height: number, draw: (c: Ctx, y: number) => void, gap = 24) => { room(height); const at = y; put((ctx) => draw(ctx, at)); y += height + gap; };

  block(260, (ctx, at) => cards(ctx, at, report.cards));
  const { title, rows } = report.statement;
  block(68 + rows.length * 36, (ctx, at) => {
    card(ctx, M, at, W, 68 + rows.length * 36);
    heading(ctx, title, M + 28, at + 44);
    rows.forEach(([label, value, strong], i) => {
      const line = at + 58 + i * 36;
      if (strong) box(ctx, M + 14, line, W - 28, 34, 10, BAND);
      text(ctx, label, M + 28, line + 24, 18, strong ? TITLE : TEXT, strong ? 700 : 500);
      text(ctx, value, M + W - 28, line + 24, 18, strong ? DEEP : TITLE, strong ? 700 : 600, "right");
    });
  });
  block(372, (ctx, at) => trend(ctx, at, report.trend));
  const half = (W - 20) / 2;
  block(270, (ctx, at) => report.donuts.forEach((d, i) => donut(ctx, M + i * (half + 20), at, half, d)));
  const barHeight = 84 + Math.max(1, ...report.bars.map((b) => b.rows.length)) * 54;
  block(barHeight, (ctx, at) => report.bars.forEach((b, i) => bars(ctx, M + i * (half + 20), at, half, barHeight, b)));
  block(230, (ctx, at) => hours(ctx, at, report.hours), 40);
  for (const table of report.tables) y = tableRows(table);

  c.font = face(16);
  const notes = report.notes.flatMap((note) => lines(c, `•  ${note}`, W - 56));
  block(64 + notes.length * 26, (ctx, at) => {
    box(ctx, M, at, W, 64 + notes.length * 26, 22, TINT);
    text(ctx, "About this report", M + 28, at + 36, 18, DEEP, 700);
    notes.forEach((note, i) => text(ctx, note, M + 28, at + 66 + i * 26, 16));
  });
  return pages;

  function tableRows(table: ReportTable) {
    const unit = W / table.columns.reduce((n, col) => n + col.width, 0);
    let x = M;
    const columns = table.columns.map((col) => { const left = x; x += col.width * unit; return { ...col, left: left + 12, right: x - 12, size: col.width * unit - 24, end: Boolean(col.right) }; });
    const cells = (ctx: Ctx, values: string[][], at: number, colour: string, weight: number) => values.forEach((cell, i) => { const col = columns[i]!; cell.forEach((line, n) => text(ctx, line, col.end ? col.right : col.left, at + n * 22, 16, colour, weight, col.end ? "right" : "left")); });
    const head = (continued: boolean) => {
      const at = y;
      put((ctx) => {
        text(ctx, continued ? `${table.title}, continued` : table.title, M, at + 24, 23, TITLE, 700);
        if (table.note && !continued) text(ctx, table.note, M + W, at + 22, 15, GREY, 500, "right");
        box(ctx, M, at + 42, W, 42, 12, RED);
        columns.forEach((col) => text(ctx, col.label, col.end ? col.right : col.left, at + 69, 16, "#ffffff", 700, col.end ? "right" : "left"));
      });
      y += 90;
    };
    // A heading is never left alone at the foot of a page.
    room(90 + 38 * Math.min(4, table.rows.length + 1));
    head(false);
    if (!table.rows.length) { const at = y; put((ctx) => text(ctx, table.empty, M + 12, at + 26, 17, GREY)); return y + 76; }
    table.rows.forEach((row, index) => {
      c.font = face(16, 500);
      const values = row.map((cell, i) => lines(c, cell, columns[i]!.size)), height = 16 + Math.max(...values.map((v) => v.length)) * 22;
      const last = index === table.rows.length - 1 && table.total ? 44 : 0;
      if (y + height + last > BOTTOM) { newPage(); head(true); }
      const at = y;
      put((ctx) => { if (index % 2) box(ctx, M, at, W, height, 8, TINT); cells(ctx, values, at + 25, TEXT, 500); });
      y += height;
    });
    if (table.total) { const at = y + 4, total = table.total.map((cell) => [cell]); put((ctx) => { box(ctx, M, at, W, 40, 12, BAND); cells(ctx, total, at + 26, DEEP, 700); }); y += 44; }
    return y + 36;
  }
}

export async function renderReportPdf(report: Report, head: ReportHead, canvas: HTMLCanvasElement = document.createElement("canvas"), logo: CanvasImageSource | null = null) {
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas drawing is unavailable in this browser.");
  const pages = layoutReport(c, report);
  // A year of orders can be hundreds of pages: slightly smaller pictures keep that file easy to send.
  const scale = pages.length > 40 ? 1.25 : 1.6;
  canvas.width = Math.round(PAGE_WIDTH * scale);
  canvas.height = Math.round(PAGE_HEIGHT * scale);
  const images: { image: Uint8Array; width: number; height: number }[] = [];
  for (const [index, page] of pages.entries()) {
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    if (index) nextHeader(c, report, head, logo); else firstHeader(c, report, head, logo);
    for (const draw of page) draw(c);
    footer(c, index + 1, pages.length);
    images.push({ image: jpegBytes(canvas, 0.86), width: canvas.width, height: canvas.height });
    // Lets the dashboard stay usable while a long report is being made.
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  }
  return imagesToPdf(images);
}

const fileDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function reportFilename(channel: Report["channel"], canteenName: string, start: Date, end: Date) {
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  return `HUNGRYZ-${canteenName.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "Canteen"}-${channel}-${fileDate(start)}${last > start ? `_to_${fileDate(last)}` : ""}.pdf`;
}

export async function downloadReportPdf(report: Report, canteenName: string, period: { start: Date; end: Date }) {
  const logo = new Image();
  logo.src = RECEIPT_LOGO;
  // Without the font or the logo picture the report is still complete, so neither may stop or hold up the download.
  const fonts = Promise.all([400, 500, 600, 700].map((weight) => document.fonts?.load(`${weight} 16px Manrope`))).catch(() => undefined);
  const [ready] = await Promise.all([logo.decode().then(() => true, () => false), Promise.race([fonts, new Promise((resolve) => window.setTimeout(resolve, 4000))])]);
  const pdf = await renderReportPdf(report, { canteenName, generatedAt: new Date() }, undefined, ready ? logo : null);
  if (!downloadPdfBlob(pdf, reportFilename(report.channel, canteenName, period.start, period.end))) throw new Error("The report could not be saved.");
}
