/**
 * 会員限定物件の特別URL（/m/〈合言葉〉）の合言葉とクッキーの値（2026-12-03）。
 * DBに触らない純関数にして、memberAccessToken.test.ts で固定している（D-06：権限判定）。
 *
 * クッキーには合言葉そのものではなく「合言葉の署名」を置く。
 * 端末のクッキーが漏れても、そこから特別URLは組み立てられない。
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** 合言葉に使ってよい文字（base64url）。長さは生成時のバイト数で決まる */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

/** 新しい合言葉を作る。base64url なのでURLにそのまま載る */
export function generateMemberToken(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

/** URLから来た文字列が合言葉の形をしているか。形が違えばDBを見ずに不一致とする */
export function isWellFormedMemberToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

/** 端末に置くクッキーの値。合言葉をサーバーの秘密鍵で署名したもの */
export function memberCookieValue(token: string, secret: string): string {
  return createHmac("sha256", secret).update(`member-access:${token}`).digest("base64url");
}

/** 長さの違いも含め、比べる時間が中身で変わらない比較 */
export function safeEqual(a: string, b: string): boolean {
  const left = createHmac("sha256", "compare").update(a).digest();
  const right = createHmac("sha256", "compare").update(b).digest();
  return timingSafeEqual(left, right) && a === b;
}

/** URLの合言葉が今の合言葉と一致するか。今の合言葉が無ければ常に不一致 */
export function matchesMemberToken(candidate: string, current: string | null): boolean {
  if (!current || !isWellFormedMemberToken(candidate)) return false;
  return safeEqual(candidate, current);
}

/** 端末のクッキーが今の合言葉に対応するか。合言葉を更新すると古いクッキーは不一致になる */
export function matchesMemberCookie(
  cookie: string | undefined,
  current: string | null,
  secret: string
): boolean {
  if (!cookie || !current) return false;
  return safeEqual(cookie, memberCookieValue(current, secret));
}

/** お客様に渡す特別URL */
export function memberAccessUrl(origin: string, pathPrefix: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}${pathPrefix}${token}`;
}
