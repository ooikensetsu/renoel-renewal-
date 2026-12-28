/**
 * サイト全体の閲覧制限（Basic認証・2026-12-29 大野の指示）。一般公開までの間、関係者だけに見せる。
 *
 * IDとパスワードは環境変数 SITE_GATE_USER / SITE_GATE_PASSWORD に置く。
 *  - 両方とも空：制限しない（手元の開発と、一般公開後）
 *  - 片方だけ空：設定の誤りとみなし、誰も通さない
 *
 * 管理画面の認可とは別物。通っても管理画面には入れない。
 */
import { createHash, timingSafeEqual } from "node:crypto";

export type SiteGateSettings = { user?: string; password?: string };

const BASIC_PREFIX = /^Basic\s+/i;

/** 長さの違いも応答時間に出ないよう、ハッシュにそろえてから比べる */
function sameText(a: string, b: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/** この要求を通してよいか。authorization は要求の Authorization ヘッダーの値 */
export function passesSiteGate(settings: SiteGateSettings, authorization: string | null): boolean {
  const user = settings.user?.trim() ?? "";
  const password = settings.password?.trim() ?? "";

  if (!user && !password) return true;
  if (!user || !password) return false;
  if (!authorization || !BASIC_PREFIX.test(authorization)) return false;

  const given = Buffer.from(authorization.replace(BASIC_PREFIX, ""), "base64").toString("utf8");
  return sameText(given, `${user}:${password}`);
}
