import { NextResponse } from "next/server";
import { getNow } from "@/lib/now";
import { can } from "@/lib/permissions";
import { createToken, secondsToNextStep } from "@/lib/qr";
import { getSettings } from "@/lib/settings";
import { qrLink } from "@/lib/qr-link";
import { userForAction } from "@/lib/session";

/** The current center QR (staff only). In ROTATING mode the display page polls this. */
export async function GET(req: Request) {
  const user = await userForAction(["ADMIN", "TEACHER"]);
  if (!user || !can(user, "qr:view")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const s = await getSettings();
  const now = getNow();
  const token = createToken({ mode: s.qrMode, version: s.centerQrVersion, rotationSeconds: s.qrRotationSeconds }, now.getTime());
  return NextResponse.json(
    {
      token, url: qrLink(req, token), mode: s.qrMode, version: s.centerQrVersion, rotationSeconds: s.qrRotationSeconds,
      secondsLeft: s.qrMode === "ROTATING" ? secondsToNextStep(now.getTime(), s.qrRotationSeconds) : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
