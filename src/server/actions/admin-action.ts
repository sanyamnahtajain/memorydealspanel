import { z } from "zod";

import { resolveViewer } from "@/server/auth/viewer";
import { assertPermission } from "@/server/auth/require-permission";
import { assertAdmin, isForbiddenError } from "@/server/dal/guard";
import { UserFacingError } from "@/lib/user-facing-error";
import type { Permission } from "@/lib/permissions";

/**
 * The shared frame of an admin server action: check the staff member and the
 * permission, run the work, and turn any failure into `{ ok: false, error }`
 * with a sentence a person can read. Never throws to the client.
 */

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export async function adminAction<T>(
  name: string,
  permission: Permission,
  run: (admin: { adminId: string; name: string; gatewayIds: string[] }) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    const viewer = await resolveViewer();
    assertAdmin(viewer);
    await assertPermission(viewer, permission);
    return await run({ adminId: viewer.adminId, name: viewer.name, gatewayIds: viewer.gatewayIds ?? [] });
  } catch (error) {
    if (isForbiddenError(error)) return { ok: false, error: "You are not allowed to do that." };
    if (error instanceof UserFacingError) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Invalid input." };
    console.error(`[actions/${name}] unexpected error:`, error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
