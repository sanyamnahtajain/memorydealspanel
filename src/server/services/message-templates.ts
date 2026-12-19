import { cache } from "react";

import { getEntryGate } from "@/server/auth/entry-gate";
import { prisma } from "@/server/db";
import {
  MESSAGE_USE_KEYS,
  TEMPLATES_PER_USE,
  isMessageUse,
  messageUse,
  type MessageKit,
  type MessageUse,
  type StoreFacts,
} from "@/lib/message-templates";
import { UserFacingError } from "@/lib/user-facing-error";
import { getMinOrderValuePaise } from "./store-settings";

/**
 * The team's own message texts. A use without one in use falls back to its
 * built-in text, so nothing has to be seeded and a message is never missing.
 */

export interface MessageTemplateInfo {
  id: string;
  use: MessageUse;
  name: string;
  body: string;
  inUse: boolean;
  updatedByName: string;
  /** ISO. */
  updatedAt: string;
}

export async function listMessageTemplates(): Promise<MessageTemplateInfo[]> {
  const rows = await prisma.messageTemplate.findMany({ orderBy: [{ use: "asc" }, { createdAt: "asc" }] });
  return rows.flatMap((r) =>
    // A use removed from the code leaves its texts behind, unused.
    isMessageUse(r.use)
      ? [{ id: r.id, use: r.use, name: r.name, body: r.body, inUse: r.inUse, updatedByName: r.updatedByName, updatedAt: r.updatedAt.toISOString() }]
      : [],
  );
}

/** What messages may quote from the store settings, read live. */
export async function getStoreFacts(): Promise<StoreFacts> {
  const [minOrderPaise, gate] = await Promise.all([getMinOrderValuePaise(), getEntryGate()]);
  return { minOrderPaise, shopCode: gate.enabled && gate.code ? gate.code : null };
}

/** Everything an admin screen needs to write its WhatsApp messages. */
export const getMessageKit = cache(async (): Promise<MessageKit> => {
  const [picked, facts] = await Promise.all([
    // Newest last, so it wins should two ever be marked at once.
    prisma.messageTemplate.findMany({ where: { inUse: true }, orderBy: { updatedAt: "asc" }, select: { use: true, body: true } }),
    getStoreFacts(),
  ]);
  const own = new Map(picked.map((t) => [t.use, t.body]));
  return {
    texts: Object.fromEntries(MESSAGE_USE_KEYS.map((use) => [use, own.get(use) ?? messageUse(use).text])) as MessageKit["texts"],
    facts,
  };
});

const gone = () => new UserFacingError("That message no longer exists. Refresh the page.");

/** Add a text, or change one. Either way it becomes the one in use. */
export async function saveMessageTemplate(
  admin: { name: string },
  input: { id?: string; use: MessageUse; name: string; body: string },
): Promise<{ id: string }> {
  const data = { name: input.name, body: input.body, inUse: true, updatedByName: admin.name.trim() || "Admin" };
  let id = input.id;
  if (id) {
    const done = await prisma.messageTemplate.updateMany({ where: { id, use: input.use }, data });
    if (done.count === 0) throw gone();
  } else {
    if ((await prisma.messageTemplate.count({ where: { use: input.use } })) >= TEMPLATES_PER_USE) {
      throw new UserFacingError(`You have ${TEMPLATES_PER_USE} messages here already. Delete one first.`);
    }
    id = (await prisma.messageTemplate.create({ data: { ...data, use: input.use }, select: { id: true } })).id;
  }
  await onlyInUse(input.use, id);
  return { id };
}

/** Pick which text is sent for a use; null = the built-in one. */
export async function pickMessageTemplate(use: MessageUse, id: string | null): Promise<void> {
  if (id) {
    const done = await prisma.messageTemplate.updateMany({ where: { id, use }, data: { inUse: true } });
    if (done.count === 0) throw gone();
  }
  await onlyInUse(use, id);
}

async function onlyInUse(use: MessageUse, id: string | null): Promise<void> {
  await prisma.messageTemplate.updateMany({
    where: { use, inUse: true, ...(id ? { id: { not: id } } : {}) },
    data: { inUse: false },
  });
}

export async function deleteMessageTemplate(id: string): Promise<{ use: string; name: string }> {
  const row = await prisma.messageTemplate.findUnique({ where: { id }, select: { use: true, name: true } });
  if (!row) throw gone();
  await prisma.messageTemplate.deleteMany({ where: { id } });
  return row;
}
