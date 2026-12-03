/**
 * 会員限定物件の特別URL（/m/〈合言葉〉。2026-12-03）。
 * 合言葉が今のものと一致すれば、端末に署名入りのクッキーを置いて物件一覧へ移す。
 * 一致しなくても同じ移動先へ同じ形で返す（URLが当たりかどうかを外から見分けさせない）。
 */

import { NextResponse, type NextRequest } from "next/server";
import { MEMBER_ACCESS, RATE_LIMITS } from "@/config/security";
import { getCurrentMemberToken, memberCookieSecret } from "@/lib/memberAccess";
import { matchesMemberToken, memberCookieValue } from "@/lib/memberAccessToken";
import { rateLimitByIp } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/** 検索に載せない・合言葉入りのURLを次のサイトへ渡さない・保存させない */
const PRIVATE_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
} as const;

export async function GET(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const response = NextResponse.redirect(new URL(MEMBER_ACCESS.landingPath, request.url), 303);
  for (const [name, value] of Object.entries(PRIVATE_HEADERS)) response.headers.set(name, value);

  // TH-02：総当たり対策。上限を超えたIPは当たりでもクッキーを置かない
  const limited = !(await rateLimitByIp("memberurl", RATE_LIMITS.memberUrlPerIp)).ok;
  if (limited) return response;

  const current = await getCurrentMemberToken();
  if (matchesMemberToken(token, current) && current) {
    response.cookies.set(MEMBER_ACCESS.cookieName, memberCookieValue(current, memberCookieSecret()), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: MEMBER_ACCESS.cookieMaxAgeSeconds,
    });
  }
  return response;
}
