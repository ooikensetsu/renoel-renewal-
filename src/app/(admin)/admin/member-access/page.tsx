import { getMemberAccessUrl } from "@/app/actions/memberAccess";
import { MEMBER_MAIL_MAX_RECIPIENTS } from "@/config/security";
import MemberAccessPanel from "./MemberAccessPanel";

/**
 * 特別URLの管理（2026-12-03 会員管理を置き換え）。
 * 月1回URLを更新し、申し込み者の一覧（CSV）へ一斉送信する。宛先はサーバーに残さない。
 */
export default async function AdminMemberAccessPage() {
  const res = await getMemberAccessUrl();

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-ink mb-2">特別URL</h1>
        <p className="text-sm text-reno-mute-dark">
          このURLを開いた端末だけが会員限定物件を見られます。更新すると、古いURLと配った端末の閲覧は止まります。
        </p>
      </div>

      {res.success ? (
        <MemberAccessPanel initialUrl={res.url} maxRecipients={MEMBER_MAIL_MAX_RECIPIENTS} />
      ) : (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-sm font-bold text-red-800">
          {res.error}
        </div>
      )}
    </div>
  );
}
