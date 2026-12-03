// Builds the pre-approval letter PDF. Wording lives in lib/letter-template.ts.
import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { LETTER } from "./letter-template";

export type LetterData = {
  borrower: string; property: string; price: number; loanAmount: number; downPct: number;
  program: string; purpose: string; expires: string | null; extraConditions: string;
};

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const longDate = (d: Date) => d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

// The built-in PDF fonts only cover basic Latin characters; swap or drop anything else.
const clean = (s: string) =>
  s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "");

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  for (const para of clean(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(next, size) > width && line) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

export async function buildLetter(d: LetterData): Promise<Uint8Array> {
  const vals: Record<string, string> = {
    borrower: d.borrower,
    date: longDate(new Date()),
    expires: d.expires ? longDate(new Date(d.expires + "T12:00:00Z")) : "90 days from the date of this letter",
    price: usd(d.price),
    loanAmount: usd(d.loanAmount),
    downPct: `${usd(d.price - d.loanAmount)} (${+d.downPct.toFixed(2)}%)`,
    program: d.program || "Conventional",
    purpose: d.purpose || "Purchase",
    property: d.property || "To be determined",
  };
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k) => vals[k] ?? "");

  const pdf = await PDFDocument.create();
  pdf.setTitle(`${LETTER.title} - ${clean(d.borrower)}`);
  pdf.setAuthor(LETTER.company);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 64, CW = W - 2 * M;
  const ink = rgb(0.1, 0.12, 0.18), mut = rgb(0.4, 0.43, 0.5), accent = rgb(0.03, 0.04, 0.09);

  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const ensure = (h: number) => { if (y - h < M + 16) { page = pdf.addPage([W, H]); y = H - M; } };
  const para = (text: string, opts: { size?: number; font?: PDFFont; color?: typeof ink; gap?: number; indent?: number } = {}) => {
    const size = opts.size ?? 11, font = opts.font ?? reg, indent = opts.indent ?? 0;
    for (const line of wrap(text, font, size, CW - indent)) {
      ensure(size * 1.45);
      page.drawText(line, { x: M + indent, y: y - size, size, font, color: opts.color ?? ink });
      y -= size * 1.45;
    }
    y -= opts.gap ?? 10;
  };

  // Letterhead
  page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: rgb(1, 0.48, 0.35) });
  page.drawText(clean(LETTER.company), { x: M, y: y - 18, size: 18, font: bold, color: accent });
  page.drawText(clean(LETTER.brand), { x: W - M - bold.widthOfTextAtSize(clean(LETTER.brand), 12), y: y - 16, size: 12, font: bold, color: mut });
  y -= 26;
  for (const l of LETTER.companyLines) { page.drawText(clean(l), { x: M, y: y - 9, size: 9, font: reg, color: mut }); y -= 12; }
  y -= 8;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.75, color: rgb(0.8, 0.82, 0.86) });
  y -= 26;

  para(vals.date, { color: mut });
  para(LETTER.title, { size: 20, font: bold, gap: 14 });
  para(fill(LETTER.greeting));
  para(fill(LETTER.intro), { gap: 12 });

  // Summary table
  for (const [k, v] of LETTER.rows) {
    const lines = wrap(fill(v), bold, 11, CW - 190);
    ensure(lines.length * 16 + 6);
    page.drawText(clean(k), { x: M + 12, y: y - 11, size: 10.5, font: reg, color: mut });
    lines.forEach((l, i) => page.drawText(l, { x: M + 190, y: y - 11 - i * 15, size: 11, font: bold, color: ink }));
    y -= lines.length * 15 + 8;
  }
  y -= 10;

  const conds = [...LETTER.conditions, ...d.extraConditions.split("\n").map((s) => s.trim()).filter(Boolean)];
  for (const c of conds) para("•  " + fill(c), { size: 10, gap: 6 });
  y -= 6;
  para(fill(LETTER.closing), { gap: 14 });

  // Signature
  const s = LETTER.signer;
  ensure(76);
  para("Sincerely,", { gap: 16 });
  para(s.name, { font: bold, gap: 0 });
  for (const l of [s.title, s.nmls, s.email, s.phone].filter(Boolean)) para(l, { size: 10, color: mut, gap: 0 });

  // Footer on every page
  for (const p of pdf.getPages()) {
    let fy = M - 10;
    for (const l of wrap(LETTER.footer, reg, 7.5, CW)) { p.drawText(l, { x: M, y: fy, size: 7.5, font: reg, color: mut }); fy -= 10; }
  }
  return pdf.save();
}
