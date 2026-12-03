"use client";

import { createContext, useCallback, useContext } from "react";
import { toAdminUrl } from "@/lib/adminPath";

/**
 * 管理画面の入口の道を画面の部品へ渡す（2026-12-03）。
 * 入口の道を NEXT_PUBLIC_ の環境変数にすると公開の JavaScript に埋め込まれるため、
 * 管理画面のレイアウト（サーバー）が読んだ値をここで配る。
 */
const AdminEntryContext = createContext<string | null>(null);

export function AdminPathProvider({ entry, children }: { entry: string | null; children: React.ReactNode }) {
  return <AdminEntryContext.Provider value={entry}>{children}</AdminEntryContext.Provider>;
}

/** 入口の道。見えている道との比較（左メニューの現在地）に使う */
export function useAdminEntry(): string | null {
  return useContext(AdminEntryContext);
}

/** 画面側で管理画面のリンク・移動先を作る関数を返す。使い方：const adminHref = useAdminUrl(); adminHref("/admin/properties") */
export function useAdminUrl(): (internal: string) => string {
  const entry = useContext(AdminEntryContext);
  return useCallback((internal: string) => toAdminUrl(entry, internal), [entry]);
}
