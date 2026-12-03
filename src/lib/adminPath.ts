/**
 * 管理画面の入口の道（2026-12-03 大野の決定・案B）。
 *
 * 管理画面のページは内部では /admin 以下にあるが、利用者に見せる道は環境変数 ADMIN_ENTRY_PATH の値にする。
 * 公開リポジトリへ載るため、入口の道はコードに書かない。src/proxy.ts が 入口の道 → /admin へ書き換え、
 * /admin の直打ちは404にする。画面内のリンク・移動は必ず toAdminUrl を通す（adminPath.test.ts が直書きを検出する）。
 *
 * DBにもNext.jsにも依存しない純関数。画面（クライアント）からも読める。
 */

/** 管理画面のページが内部で置かれている道 */
export const ADMIN_INTERNAL_ROOT = "/admin";

/** 入口の道に使ってよい文字と長さ。推測できない長さを求める */
const ENTRY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** 環境変数の値を入口の道（"/〇〇"）にする。形が違えば null（＝管理画面には誰も入れない） */
export function normalizeAdminEntry(raw: string | undefined | null): string | null {
  const value = (raw ?? "").trim().replace(/^\/+|\/+$/g, "");
  return ENTRY_PATTERN.test(value) ? `/${value}` : null;
}

/** 内部の道（/admin…）を、利用者に見せる道（入口の道…）にする */
export function toAdminUrl(entry: string | null, internal: string): string {
  if (internal !== ADMIN_INTERNAL_ROOT && !internal.startsWith(`${ADMIN_INTERNAL_ROOT}/`) && !internal.startsWith(`${ADMIN_INTERNAL_ROOT}?`)) {
    throw new Error(`管理画面の内部の道ではありません: ${internal}`);
  }
  if (!entry) return "/";
  return `${entry}${internal.slice(ADMIN_INTERNAL_ROOT.length)}`;
}

/** 見えている道が入口の道の下なら、内部の道（/admin…）に直す。違えば null */
export function toInternalAdminPath(entry: string | null, visible: string): string | null {
  if (!entry) return null;
  if (visible === entry) return ADMIN_INTERNAL_ROOT;
  if (visible.startsWith(`${entry}/`)) return `${ADMIN_INTERNAL_ROOT}${visible.slice(entry.length)}`;
  return null;
}

/** 内部の /admin を直接開こうとしているか */
export function isInternalAdminPath(pathname: string): boolean {
  return pathname === ADMIN_INTERNAL_ROOT || pathname.startsWith(`${ADMIN_INTERNAL_ROOT}/`);
}
