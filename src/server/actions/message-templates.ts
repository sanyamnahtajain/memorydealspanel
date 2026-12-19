"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { writeAudit } from "@/server/security/audit";
import { PERMISSIONS } from "@/lib/permissions";
import { objectIdSchema } from "@/lib/schemas/shared";
import { MESSAGE_USE_KEYS, TEMPLATE_NAME_MAX, messageProblem, messageUse, type MessageUse } from "@/lib/message-templates";
import { deleteMessageTemplate, pickMessageTemplate, saveMessageTemplate } from "@/server/services/message-templates";
import { adminAction, type ActionResult } from "./admin-action";

/** Create, change, pick and delete message templates (SETTINGS_MANAGE). */

const useSchema = z.enum(MESSAGE_USE_KEYS);

const saveSchema = z
  .object({
    id: objectIdSchema.optional(),
    use: useSchema,
    name: z
      .string()
      .trim()
      .min(2, "Give the message a name.")
      .max(TEMPLATE_NAME_MAX, `Keep the name under ${TEMPLATE_NAME_MAX} characters.`),
    body: z.string().trim(),
  })
  .superRefine((v, ctx) => {
    const problem = messageProblem(v.body, v.use);
    if (problem) ctx.addIssue({ code: "custom", path: ["body"], message: problem });
  });

async function done(adminId: string, action: string, use: MessageUse | string, id: string, what: string): Promise<void> {
  await writeAudit({ actorType: "admin", actorId: adminId, action, entity: "MessageTemplate", entityId: id, diff: { message: what } });
  // Every screen that writes messages reads the texts.
  revalidatePath("/admin", "layout");
}

export async function saveMessageTemplateAction(input: z.input<typeof saveSchema>): Promise<ActionResult<{ id: string }>> {
  return adminAction<{ id: string }>("message-templates", PERMISSIONS.SETTINGS_MANAGE, async (admin) => {
    const v = saveSchema.parse(input);
    const { id } = await saveMessageTemplate(admin, v);
    await done(admin.adminId, v.id ? "message.update" : "message.create", v.use, id, `${messageUse(v.use).label} · ${v.name}`);
    return { ok: true, id };
  });
}

export async function pickMessageTemplateAction(input: { use: MessageUse; id: string | null }): Promise<ActionResult> {
  return adminAction("message-templates", PERMISSIONS.SETTINGS_MANAGE, async (admin) => {
    const v = z.object({ use: useSchema, id: objectIdSchema.nullable() }).parse(input);
    await pickMessageTemplate(v.use, v.id);
    await done(admin.adminId, "message.status", v.use, v.id ?? v.use, `${messageUse(v.use).label} · ${v.id ? "own text" : "Standard"} in use`);
    return { ok: true };
  });
}

export async function deleteMessageTemplateAction(input: { id: string }): Promise<ActionResult> {
  return adminAction("message-templates", PERMISSIONS.SETTINGS_MANAGE, async (admin) => {
    const id = objectIdSchema.parse(input.id);
    const row = await deleteMessageTemplate(id);
    await done(admin.adminId, "message.delete", row.use, id, row.name);
    return { ok: true };
  });
}
