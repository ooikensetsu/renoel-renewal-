import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { adminEntry, adminUrl } from "@/lib/adminEntry";
import { requireAdmin } from "@/lib/auth";
import { COMPANY } from "@/config/company";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "ログイン", robots: { index: false, follow: false } };

/**
 * 管理画面のログイン（2026-12-03）。入口の道の下でだけ開ける（/admin/login の直打ちは src/proxy.ts が404）。
 * ログイン後の戻り先は、入口の道の下の道だけを受け付ける（外部や公開ページへは飛ばさない）。
 */
export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const entry = adminEntry();
  const { callbackUrl } = await searchParams;
  const home = adminUrl("/admin");
  const back = entry && callbackUrl && (callbackUrl === entry || callbackUrl.startsWith(`${entry}/`)) ? callbackUrl : home;

  if ((await requireAdmin()).ok) redirect(back);

  return (
    <main className="w-full max-w-sm bg-white border border-reno-line rounded-2xl p-8 space-y-6">
      <div>
        <p className="text-sm font-bold text-reno-mute-dark">{COMPANY.shortName}</p>
        <h1 className="text-2xl font-bold text-ink mt-1">管理画面へのログイン</h1>
      </div>
      <LoginForm callbackUrl={back} />
    </main>
  );
}
