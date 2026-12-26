import type { InvoiceDocument } from "@/domain/invoices";
import { renderInvoicePdf } from "./pdf";

/** An Invoice's PDF as a page to open. Never cached: it is private, and a draft changes. */
export async function invoicePdfResponse(document: InvoiceDocument): Promise<Response> {
  const pdf = await renderInvoicePdf(document);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${document.reference}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export const notFoundResponse = () => new Response("We can't find that invoice.", { status: 404 });
