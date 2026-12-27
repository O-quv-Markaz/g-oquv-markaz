"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminActor } from "@/lib/action-utils";
import { getNow } from "@/lib/now";
import { approveReceipt, rejectReceipt } from "@/lib/receipt-db";
import { issueLinkCode } from "@/lib/telegram-link";

const id = z.string().min(1).max(60);
const bad = { ok: false as const, code: "forbidden" as const };

export async function approveReceiptAction(receiptId: unknown, input: unknown) {
  const u = await adminActor(), i = id.safeParse(receiptId);
  const o = z.object({ amount: z.number().int().min(1).max(1_000_000_000).optional(), method: z.string().max(20).optional() }).safeParse(input ?? {});
  if (!u || !i.success || !o.success) return bad;
  const r = await approveReceipt(u, i.data, o.data, getNow());
  revalidatePath("/", "layout");
  return r;
}
export async function rejectReceiptAction(receiptId: unknown, reason: unknown) {
  const u = await adminActor(), i = id.safeParse(receiptId);
  if (!u || !i.success) return bad;
  const r = await rejectReceipt(u, i.data, reason, getNow());
  revalidatePath("/", "layout");
  return r;
}
/** The admin gets an 8-character, 24-hour, one-time code for a person to type into the bot. Shown once. */
export async function issueLinkCodeAction(userId: unknown) {
  const u = await adminActor(), i = id.safeParse(userId);
  return u && i.success ? issueLinkCode(u, i.data) : bad;
}
