"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { resolveViewer } from "@/server/auth/viewer";
import { assertAdmin, isForbiddenError } from "@/server/dal/guard";
import { assertPermission } from "@/server/auth/require-permission";
import { PERMISSIONS } from "@/lib/permissions";
import { limit } from "@/server/security/ratelimit";
import { objectIdSchema } from "@/lib/schemas/shared";
import {
  ACCESS_VIEWS,
  CONTACT_FILTERS,
  COPY_LIST_MAX,
  copyableList,
  type FollowUpSummary,
} from "@/lib/access-board";
import { FollowUpInputError, followUpSchema, parseNextDate } from "@/lib/access-board-input";
import {
  FollowUpError,
  getAccessBoardPage,
  listFollowUps,
  logFollowUp,
} from "@/server/services/access-board";

/**
 * Admin → Shop access actions: log a follow-up (WhatsApp tap / call / note),
 * read a shop's follow-up history, and build the copyable list for a view.
 * Reads and follow-ups need CUSTOMERS_VIEW — the same staff who see the list
 * are the ones calling the shops.
 */

type ActionResult<T> = ({ ok: true } & T) | { ok: false; error: string };

async function guard<T>(run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await run();
  } catch (error) {
    if (isForbiddenError(error)) return { ok: false, error: "You are not allowed to do that." };
    if (error instanceof FollowUpError || error instanceof FollowUpInputError) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Invalid input." };
    console.error("[actions/access-board] unexpected error:", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export async function logFollowUpAction(
  input: z.input<typeof followUpSchema>,
): Promise<ActionResult<{ followUp: FollowUpSummary }>> {
  return guard<{ followUp: FollowUpSummary }>(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);
    const rl = await limit(viewer.adminId, { points: 120, window: 60 }, "follow-up");
    if (!rl.ok) return { ok: false, error: "Too many updates at once. Wait a moment." };

    const v = followUpSchema.parse(input);
    const now = new Date();
    const followUp = await logFollowUp(
      { adminId: viewer.adminId, name: viewer.name },
      {
        customerId: v.customerId,
        channel: v.channel,
        outcome: v.outcome,
        note: v.note ?? null,
        nextAt: v.nextDate ? parseNextDate(v.nextDate, now) : null,
      },
      now,
    );
    revalidatePath("/admin/access");
    return { ok: true, followUp };
  });
}

export async function followUpHistoryAction(input: {
  customerId: string;
}): Promise<ActionResult<{ history: FollowUpSummary[] }>> {
  return guard<{ history: FollowUpSummary[] }>(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);
    const customerId = objectIdSchema.parse(input.customerId);
    return { ok: true, history: await listFollowUps(customerId) };
  });
}

const copySchema = z.object({
  view: z.enum(ACCESS_VIEWS),
  contact: z.enum(CONTACT_FILTERS).optional(),
  search: z.string().max(80).optional(),
});

export async function copyAccessListAction(
  input: z.input<typeof copySchema>,
): Promise<ActionResult<{ text: string; count: number }>> {
  return guard<{ text: string; count: number }>(async () => {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, PERMISSIONS.CUSTOMERS_VIEW);
    const q = copySchema.parse(input);
    const now = new Date();
    const page = await getAccessBoardPage({ ...q, page: 1, pageSize: COPY_LIST_MAX }, now);
    return { ok: true, text: copyableList(q.view, page.rows, page.total, now), count: page.total };
  });
}
