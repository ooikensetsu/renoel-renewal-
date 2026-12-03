"use server";

import { reportError } from "@/lib/errors";
import { sendApplicationEmail, sendApplicationAdminNotice } from "@/lib/mail";
import { RATE_LIMITS } from "@/config/security";
import { checkRateLimit, emailBucket, rateLimitByIp } from "@/lib/rateLimit";
import { parseMemberApplication, readForm } from "@/lib/memberApplication";

const TOO_MANY_REQUESTS =
  "短時間にお申し込みが集中しています。お手数ですが、しばらく時間をおいて再度お試しください。";

/**
 * 会員限定物件の申し込み（2026-12-03 会員登録を置き換え）。未ログインで叩ける公開の口。
 * 申し込み内容はDBに保存せず、担当者宛と本人宛のメールにだけ載せる。
 * 担当者が管理画面（/admin/member-access）から特別URLを送る。
 */
export async function submitMemberApplication(formData: FormData) {
  const input = parseMemberApplication(readForm(formData));
  if (!input.ok) {
    return { success: false as const, error: input.error };
  }

  // S-08：自動返信メールの増幅を止める。IP単位と宛先単位（宛先は指紋だけ数える）
  const ipLimit = await rateLimitByIp("application", RATE_LIMITS.applicationPerIp);
  if (!ipLimit.ok) return { success: false as const, error: TOO_MANY_REQUESTS };
  const emailLimit = await checkRateLimit(
    emailBucket("application", input.value.email),
    RATE_LIMITS.applicationPerEmail.limit,
    RATE_LIMITS.applicationPerEmail.windowSeconds
  );
  if (!emailLimit.ok) return { success: false as const, error: TOO_MANY_REQUESTS };

  try {
    // 担当者宛が届かなければ申し込みは失われる（DBに残さないため）。失敗は失敗として返す
    const notice = await sendApplicationAdminNotice(input.value);
    if (!notice.ok) {
      return {
        success: false as const,
        error: "ただいまお申し込みを受け付けられません。お手数ですが、お電話でお問い合わせください。",
      };
    }
    const receipt = await sendApplicationEmail(input.value);
    // D-03：控えが届いていないのに「お送りしました」と画面に出さない
    return { success: true as const, mailSent: receipt.ok };
  } catch (error) {
    return reportError("submitMemberApplication", error, "お申し込みを受け付けられませんでした。");
  }
}
