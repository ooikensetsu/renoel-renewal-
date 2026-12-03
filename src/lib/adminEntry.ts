/**
 * 管理画面の入口の道をサーバー側で読む（2026-12-03）。値は環境変数 ADMIN_ENTRY_PATH だけに置く。
 * 画面（クライアント）へは AdminPathProvider で渡す。純粋な変換は src/lib/adminPath.ts。
 */

import { normalizeAdminEntry, toAdminUrl } from "@/lib/adminPath";

/** 入口の道（"/〇〇"）。未設定・形が違えば null（管理画面は誰も開けない） */
export function adminEntry(): string | null {
  return normalizeAdminEntry(process.env.ADMIN_ENTRY_PATH);
}

/** サーバー側で管理画面のリンク・移動先を作る。internal は /admin で始まる内部の道 */
export function adminUrl(internal: string): string {
  return toAdminUrl(adminEntry(), internal);
}
