import { PDFDocument, type PDFFont, StandardFonts, rgb } from "pdf-lib";
import { type InvoiceDocument, formatInvoiceDate } from "@/domain/invoices";
import { formatCents } from "@/domain/money";

/** A4, in points. */
const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 50;
const RIGHT = PAGE.width - MARGIN;
const GREY = rgb(0.4, 0.4, 0.4);
const BLACK = rgb(0.1, 0.1, 0.1);

/** The tax invoice as a PDF: see ADR 0003 for why printables are PDFs. */
export async function renderInvoicePdf(doc: InvoiceDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Tax invoice ${doc.reference}`);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let page = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - MARGIN;

  /** Starts a new page when fewer than `height` points are left. */
  const need = (height: number) => {
    if (y - height >= MARGIN) return;
    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - MARGIN;
  };
  type Style = { x?: number; size?: number; font?: PDFFont; color?: typeof BLACK; right?: boolean; at?: number };
  const write = (text: string, { x = MARGIN, size = 10, font = regular, color = BLACK, right, at = y }: Style = {}) => {
    const safe = printable(text, font);
    page.drawText(safe, { x: right ? x - font.widthOfTextAtSize(safe, size) : x, y: at, size, font, color });
  };
  /** Wrapped text down from the current line. */
  const block = (lines: string[], width: number, style: Style = {}) => {
    const size = style.size ?? 10;
    for (const line of lines.flatMap((l) => wrap(printable(l, style.font ?? regular), style.font ?? regular, size, width))) {
      need(size + 4);
      write(line, style);
      y -= size + 4;
    }
  };

  const { from, to, paymentDetails } = doc.parties;
  y -= 14;
  write("Tax invoice", { size: 20, font: bold });
  write(doc.reference, { x: RIGHT, right: true, size: 14, font: bold });
  y -= 30;

  const top = y;
  block([from.name], 230, { font: bold });
  block(present([from.abn && `ABN ${from.abn}`, from.address, from.phone, from.email]), 230);
  const leftEnd = y;
  y = top;
  const dates = [
    ["Invoice date", doc.issuedOn ? formatInvoiceDate(doc.issuedOn) : "Draft, not sent"],
    ["Due by", doc.dueOn ? formatInvoiceDate(doc.dueOn) : "Set when sent"],
  ];
  for (const [label, value] of dates) {
    write(label, { x: 330, color: GREY });
    write(value, { x: RIGHT, right: true });
    y -= 14;
  }
  y = Math.min(leftEnd, y) - 14;

  write("Bill to", { color: GREY });
  y -= 14;
  block([to.businessName], 300, { font: bold });
  block(present([to.contactName, to.abn && `ABN ${to.abn}`, to.address]), 300);
  y -= 14;

  const rule = () => {
    page.drawLine({ start: { x: MARGIN, y: y + 10 }, end: { x: RIGHT, y: y + 10 }, thickness: 0.5, color: GREY });
    y -= 6;
  };
  write("Description", { color: GREY });
  write("Amount (inc GST)", { x: RIGHT, right: true, color: GREY });
  y -= 16;
  rule();
  for (const line of doc.lines) {
    const [title, ...detail] = line.description.split("\n");
    need(40);
    write(formatCents(line.amountCents), { x: RIGHT, right: true });
    block([title], 380);
    block(detail, 380, { size: 9, color: GREY });
    y -= 8;
  }

  need(80);
  rule();
  const totals: [string, number, boolean][] = [
    ["Subtotal (before GST)", doc.subtotalCents, false],
    ["GST", doc.gstCents, false],
    ["Total to pay (inc GST)", doc.totalCents, true],
  ];
  for (const [label, cents, strong] of totals) {
    const font = strong ? bold : regular;
    write(label, { x: 330, font });
    write(formatCents(cents), { x: RIGHT, right: true, font });
    y -= 16;
  }

  if (paymentDetails) {
    y -= 14;
    need(60);
    write("How to pay", { font: bold });
    y -= 14;
    block([...paymentDetails.split(/\r?\n/), `Please quote ${doc.reference} when you pay.`], RIGHT - MARGIN);
  }
  return pdf.save();
}

const present = (values: (string | null)[]) => values.filter((v): v is string => Boolean(v));

/** The built-in PDF fonts only hold Western letters; anything else prints as "?" rather than failing. */
function printable(text: string, font: PDFFont): string {
  const known = new Set(font.getCharacterSet());
  return [...text.normalize("NFC").replace(/\t/g, " ")].map((c) => (known.has(c.codePointAt(0)!) ? c : "?")).join("");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = "";
  const fits = (t: string) => font.widthOfTextAtSize(t, size) <= width;
  for (let word of text.split(" ")) {
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) {
      line = joined;
      continue;
    }
    if (line) out.push(line);
    while (!fits(word)) {
      let cut = word.length - 1;
      while (cut > 1 && !fits(word.slice(0, cut))) cut--;
      out.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    line = word;
  }
  out.push(line);
  return out;
}
