import "server-only";
import { redirect } from "next/navigation";

import { getViewer } from "@/server/auth/viewer";
import { isAdmin, type AdminViewer } from "@/server/types/viewer";

/**
 * requireAdminPage — the consistent guard for admin **page** server components.
 *
 * Resolves the request viewer (request-scoped memoized) and, when the caller is
 * not an admin, redirects to `/admin/login`. Otherwise it returns the narrowed
 * `AdminViewer` so the page can use `viewer.adminId` without re-checking.
 *
 * This centralises the `getViewer()` + `isAdmin()` + `redirect()` trio that was
 * copy-pasted across every admin page. Do NOT wire this into an
 * `admin/layout.tsx` — the `/admin/login` route lives under the same segment
 * and a layout guard would redirect-loop it.
 */
export async function requireAdminPage(): Promise<AdminViewer> {
  const viewer = await getViewer();
  if (!isAdmin(viewer)) {
    redirect("/admin/login");
  }
  return viewer;
}

/**
 * For store-wide admin pages (audit log, sessions, contact messages, trash,
 * roles, import, settings): an admin limited to some gateways (e.g. the
 * Faridabad team) is sent to their own Shop access list instead, because these
 * pages show every shop's data.
 */
export async function requireUnscopedAdminPage(): Promise<AdminViewer> {
  const viewer = await requireAdminPage();
  if ((viewer.gatewayIds ?? []).length > 0) redirect("/admin/access");
  return viewer;
}
