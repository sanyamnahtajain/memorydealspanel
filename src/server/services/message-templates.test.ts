import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { MESSAGE_USES } from "@/lib/message-templates";
import { deleteMessageTemplate, getMessageKit, listMessageTemplates, pickMessageTemplate, saveMessageTemplate } from "./message-templates";

/** Message templates against the local MongoDB, on one use; dev texts are put back. */

const USE = "NEW_STOCK" as const;
const RAJ = { name: "Raj" };
let kept: Awaited<ReturnType<typeof prisma.messageTemplate.findMany>> = [];

beforeAll(async () => {
  kept = await prisma.messageTemplate.findMany({ where: { use: USE } });
  await prisma.messageTemplate.deleteMany({ where: { use: USE } });
});
afterAll(async () => {
  await prisma.messageTemplate.deleteMany({ where: { use: USE } });
  if (kept.length) await prisma.messageTemplate.createMany({ data: kept });
});

const sent = async () => (await getMessageKit()).texts[USE];
const inUse = async () => (await listMessageTemplates()).filter((t) => t.use === USE && t.inUse).map((t) => t.name);

describe("message templates", () => {
  it("built-in text until the team writes its own; saving puts a text in use", async () => {
    expect(await sent()).toBe(MESSAGE_USES[USE].text);
    const a = await saveMessageTemplate(RAJ, { use: USE, name: "First", body: "Namaste {name}, naya stock aaya hai" });
    expect(await sent()).toContain("naya stock");
    await saveMessageTemplate(RAJ, { use: USE, name: "Second", body: "Hello {name}, second text" });
    expect(await inUse()).toEqual(["Second"]);
    await saveMessageTemplate(RAJ, { id: a.id, use: USE, name: "First", body: "Edited text for {name}" });
    expect(await inUse()).toEqual(["First"]);
    expect(await sent()).toBe("Edited text for {name}");
  });

  it("pick another, go back to the built-in one, and fall back when the one in use is deleted", async () => {
    const list = (await listMessageTemplates()).filter((t) => t.use === USE);
    const [first, second] = ["First", "Second"].map((n) => list.find((t) => t.name === n)!);
    await pickMessageTemplate(USE, second.id);
    expect(await inUse()).toEqual(["Second"]);
    await pickMessageTemplate(USE, null);
    expect(await sent()).toBe(MESSAGE_USES[USE].text);
    await pickMessageTemplate(USE, first.id);
    await deleteMessageTemplate(first.id);
    expect(await sent()).toBe(MESSAGE_USES[USE].text);
    await expect(deleteMessageTemplate(first.id)).rejects.toThrow("no longer exists");
    await expect(pickMessageTemplate("ACCESS_ENDED", second.id)).rejects.toThrow("no longer exists"); // another use's text
  });
});
