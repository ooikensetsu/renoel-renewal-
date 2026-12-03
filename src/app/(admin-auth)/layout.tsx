import "@/app/globals.css";
import "@/app/mobile-input.css";
import "../(admin)/admin.css";

// ログイン画面は毎回サーバーで描く（入口の道を環境変数から読むため）
export const dynamic = "force-dynamic";

/** 管理画面のログイン画面だけのレイアウト。お客様向けのヘッダー・フッターは出さない */
export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  return <div className="admin-root min-h-screen bg-reno-bg text-ink flex items-center justify-center p-6">{children}</div>;
}
