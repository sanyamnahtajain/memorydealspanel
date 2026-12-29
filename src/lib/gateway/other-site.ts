import { entryCodeMatches, type EntryGate } from "@/lib/entry-gate";
import { matchEntryCode, type GatewayEntryCode } from "@/lib/gateway/config";

/**
 * A shop code typed on the wrong site (Raj, 29 Dec: Faridabad codes on www).
 * When the code opens ANOTHER active site, the wall names that site and links
 * there instead of a bare "not right". Built from the Gateway records and the
 * main site's gate, nothing per site is hard-coded. A code that matches
 * nothing reveals nothing.
 */
export interface OtherSite {
  name: string;
  url: string;
}

export interface SiteForCodes {
  id: string;
  name: string;
  host: string;
  isActive: boolean;
  entryCodes: GatewayEntryCode[];
}

export function otherSiteForCode(
  attempt: string,
  opts: {
    /** The site of THIS host, or null on the main site. */
    currentGatewayId: string | null;
    gateways: SiteForCodes[];
    mainGate: EntryGate;
    mainUrl: string;
    mainName?: string;
  },
): OtherSite | null {
  if (!attempt.trim()) return null;
  for (const g of opts.gateways) {
    if (!g.isActive || g.id === opts.currentGatewayId) continue;
    if (matchEntryCode(g.entryCodes, attempt)) return { name: g.name, url: `https://${g.host}/` };
  }
  // On a site of its own, the main site's code belongs to the main site.
  if (opts.currentGatewayId && opts.mainGate.enabled && opts.mainGate.code && entryCodeMatches(opts.mainGate, attempt)) {
    return { name: opts.mainName ?? "The Memory Deals main site", url: `${opts.mainUrl.replace(/\/+$/, "")}/` };
  }
  return null;
}
