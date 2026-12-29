/**
 * Home-screen identity of each installable app (owner + Raghav, 29 Dec): a
 * phone holds three apps side by side — the main shop, each site of its own
 * (e.g. Faridabad) and the admin panel — and each must look different on the
 * home screen. Nothing is hard-coded per site: the name and the label on the
 * icon come from the site's record (admin › Settings › Sites).
 */
export interface AppIdentity {
  /** Manifest id: distinct per app so installs never replace each other. */
  id: string;
  name: string;
  shortName: string;
  /** Text on the icon's band, or null for the plain brand icon. */
  label: string | null;
}

export const ICON_LABEL_MAX = 12;

/** Label text safe for the icon: letters, digits and spaces, upper-cased, short. */
export function iconLabel(raw: string | null | undefined): string | null {
  const s = (raw ?? "").toUpperCase().replace(/[^A-Z0-9 ]+/g, "").replace(/\s+/g, " ").trim().slice(0, ICON_LABEL_MAX).trim();
  return s.length > 0 ? s : null;
}

export function storeIdentity(site: { name: string; slug: string } | null): AppIdentity {
  if (!site) return { id: "/", name: "The Memory Deals", shortName: "TMD", label: null };
  return {
    id: `/?site=${encodeURIComponent(site.slug)}`,
    name: `The Memory Deals ${site.name}`,
    shortName: `TMD ${site.name}`.slice(0, 15),
    label: iconLabel(site.name),
  };
}

export const ADMIN_IDENTITY: AppIdentity = { id: "/?app=admin", name: "The Memory Deals — Admin", shortName: "TMD Admin", label: "ADMIN" };

/** Icon URL for a size; the plain brand PNGs when there is no label. */
export function appIconUrl(size: 180 | 192 | 512, label: string | null): string {
  if (!label) return size === 180 ? "/icons/apple-touch-icon.png" : `/icons/icon-${size}.png`;
  return `/api/app-icon/${size}?label=${encodeURIComponent(label)}`;
}
