"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { requireManager } from "@/lib/auth/session";
import { getMailer, testSiteCodeEnabled } from "@/lib/email";
import {
  createInvoice,
  emailInvoice,
  issueInvoice,
  setInvoicePaid,
  withdrawInvoice,
} from "@/lib/invoices/core";

/**
 * Staff actions on Invoices. Each checks for a Manager itself: a server action is a
 * public endpoint, whatever the layout says.
 */

export type InvoiceActionState = { error: string | null; message: string | null };

const no = (error: string): InvoiceActionState => ({ error, message: null });
const yes = (message: string): InvoiceActionState => ({ error: null, message });

export async function createInvoiceAction(
  _prev: InvoiceActionState,
  formData: FormData,
): Promise<InvoiceActionState> {
  const staff = await requireManager();
  const accountId = z.uuid().safeParse(formData.get("accountId"));
  const upTo = z.iso.date().safeParse(formData.get("upTo"));
  if (!accountId.success || !upTo.success) return no("Choose a day to bill up to.");

  const result = await createInvoice(getDb(), staff.cafeId, accountId.data, upTo.data);
  if (!result.ok) return no(result.error);
  revalidatePath("/admin/invoices");
  redirect(`/admin/invoices/${result.invoiceId}`);
}

const INTENTS = ["email", "issue", "paid", "unpaid", "withdraw"] as const;

/** Every button on one Invoice's page. */
export async function invoiceAction(
  _prev: InvoiceActionState,
  formData: FormData,
): Promise<InvoiceActionState> {
  const staff = await requireManager();
  const id = z.uuid().safeParse(formData.get("invoiceId"));
  const intent = z.enum(INTENTS).safeParse(formData.get("intent"));
  if (!id.success || !intent.success) return no("Missing which invoice or what to do.");
  const db = getDb();

  let state: InvoiceActionState;
  if (intent.data === "email") {
    const sent = await emailInvoice(db, getMailer(), staff.cafeId, id.data);
    if (!sent.ok) state = no(sent.error);
    else if (testSiteCodeEnabled()) state = yes(`This is a test site, so no email really went to ${sent.to}.`);
    else state = yes(`Sent to ${sent.to}.`);
  } else if (intent.data === "issue") {
    const issued = await issueInvoice(db, staff.cafeId, id.data);
    state = issued.ok ? yes("Ready. Download the PDF and send it to the business.") : no(issued.error);
  } else if (intent.data === "withdraw") {
    const withdrawn = await withdrawInvoice(db, staff.cafeId, id.data);
    if (withdrawn.ok && withdrawn.deleted) {
      revalidatePath("/admin/invoices");
      redirect("/admin/invoices");
    }
    state = withdrawn.ok ? yes("Voided. Its orders can go on a new invoice.") : no(withdrawn.error);
  } else {
    const changed = await setInvoicePaid(db, staff.cafeId, id.data, intent.data === "paid");
    state = changed.ok ? yes(intent.data === "paid" ? "Marked as paid." : "Back to waiting for payment.") : no(changed.error);
  }
  revalidatePath("/admin/invoices", "layout");
  return state;
}
