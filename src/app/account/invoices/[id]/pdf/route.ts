import { z } from "zod";
import { getDb } from "@/db";
import { requireOrderer } from "@/lib/auth/session";
import { getInvoice } from "@/lib/invoices/core";
import { invoicePdfResponse, notFoundResponse } from "@/lib/invoices/pdf-response";

/** A business's own Invoice. Only its Account Admins, and only one that was sent. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireOrderer();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !me.isAccountAdmin) return notFoundResponse();
  const found = await getInvoice(getDb(), me.cafeId, id.data);
  if (!found || found.invoice.accountId !== me.accountId) return notFoundResponse();
  if (found.invoice.status !== "issued" && found.invoice.status !== "paid") return notFoundResponse();
  return invoicePdfResponse(found.document);
}
