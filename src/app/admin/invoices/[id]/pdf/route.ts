import { z } from "zod";
import { getDb } from "@/db";
import { requireManager } from "@/lib/auth/session";
import { getInvoice } from "@/lib/invoices/core";
import { invoicePdfResponse, notFoundResponse } from "@/lib/invoices/pdf-response";

/** The Invoice's PDF, for staff to check, print or send themselves. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireManager();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getInvoice(getDb(), staff.cafeId, id.data) : null;
  // A void Invoice must not be handed out as if it were owed.
  if (!found || found.invoice.status === "void") return notFoundResponse();
  return invoicePdfResponse(found.document);
}
