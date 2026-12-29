import { ImageResponse } from "next/og";

import { iconLabel } from "@/lib/app-identity";

/**
 * GET /api/app-icon/:size?label=FARIDABAD — the brand icon with a coloured
 * band and a label, so the Faridabad app and the admin app are told apart
 * from the main shop on a home screen. Public, no data, cached for a year.
 */
const SIZES = new Set([180, 192, 512]);

export async function GET(request: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size: raw } = await params;
  const size = Number(raw);
  const url = new URL(request.url);
  const label = iconLabel(url.searchParams.get("label"));
  if (!SIZES.has(size)) return new Response("Not found", { status: 404 });
  // The plain brand icon, served by this same deploy.
  const base = `${url.origin}/icons/icon-512.png`;
  const admin = label === "ADMIN";
  const band = Math.round(size * 0.3);
  const font = Math.round(size * (label && label.length > 8 ? 0.1 : 0.13));
  return new ImageResponse(
    (
      <div style={{ width: size, height: size, display: "flex", position: "relative", background: "#ffffff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={base} width={size} height={size} alt="" style={{ position: "absolute", top: 0, left: 0, width: size, height: size }} />
        {label ? (
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              height: band,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: admin ? "#111827" : "#e11d48",
              color: "#ffffff",
              fontSize: font,
              fontWeight: 800,
              letterSpacing: Math.round(size * 0.006),
            }}
          >
            {label}
          </div>
        ) : null}
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=31536000, immutable" } },
  );
}
