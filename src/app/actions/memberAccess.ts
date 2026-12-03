"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireAdmin, authErrorMessage } from "@/lib/auth";
import { recordAudit } from "@/lib/auditLog";
import { reportError } from "@/lib/errors";
import { sendMemberAccessBatch } from "@/lib/mail";
import { getCurrentMemberToken, rotateMemberToken } from "@/lib/memberAccess";
import { memberAccessUrl } from "@/lib/memberAccessToken";
import { parseRecipientCsv } from "@/lib/memberRecipients";
import { SITE_ORIGIN } from "@/config/company";
import { MEMBER_ACCESS, MEMBER_MAIL_BATCH_SIZE, MEMBER_MAIL_MAX_RECIPIENTS } from "@/config/security";

/**
 * 特別URLの管理（管理者のみ。2026-12-03）。
 * 宛先のCSVは送信のたびに受け取り、その場で使い捨てる。DB・ファイル・ログに宛先を書かない。
 */

function currentUrl(token: string | null): string | null {
  return token ? memberAccessUrl(SITE_ORIGIN, MEMBER_ACCESS.pathPrefix, token) : null;
}

/** 今の特別URL。未発行なら null */
export async function getMemberAccessUrl() {
  const auth = await requireAdmin();
  if (!auth.ok) return { success: false as const, error: authErrorMessage(auth.reason) };
  try {
    return { success: true as const, url: currentUrl(await getCurrentMemberToken()) };
  } catch (error) {
    return reportError("getMemberAccessUrl", error, "特別URLを読み込めませんでした。");
  }
}

/** 特別URLを新しくする。古いURLと、配った端末のクッキーは使えなくなる */
export async function rotateMemberAccessUrl() {
  const auth = await requireAdmin();
  if (!auth.ok) return { success: false as const, error: authErrorMessage(auth.reason) };
  try {
    const url = currentUrl(await rotateMemberToken());
    await recordAudit(auth, { action: "MEMBER_ACCESS_ROTATE" });
    revalidatePath("/admin/member-access");
    return { success: true as const, url };
  } catch (error) {
    return reportError("rotateMemberAccessUrl", error, "特別URLを更新できませんでした。");
  }
}

export type MemberMailResult =
  | { success: true; sent: number }
  | { success: false; error: string; sent: number };

/**
 * 今の特別URLを、宛先一覧（CSVの本文）の全員へ1通ずつ送る。
 * expectedCount は画面に出した予定件数。読み直した件数と違えば送らない（D-17：数えてから実行）。
 */
export async function sendMemberAccessMails(csvText: string, expectedCount: number): Promise<MemberMailResult> {
  const auth = await requireAdmin();
  if (!auth.ok) return { success: false, error: authErrorMessage(auth.reason), sent: 0 };

  const { emails } = parseRecipientCsv(typeof csvText === "string" ? csvText : "");
  if (emails.length === 0) return { success: false, error: "送れる宛先がありません。", sent: 0 };
  if (emails.length !== expectedCount) {
    return { success: false, error: "宛先の件数が確認画面と違います。読み込み直してください。", sent: 0 };
  }
  if (emails.length > MEMBER_MAIL_MAX_RECIPIENTS) {
    return { success: false, error: `1回に送れるのは${MEMBER_MAIL_MAX_RECIPIENTS}件までです。`, sent: 0 };
  }

  try {
    const token = await getCurrentMemberToken();
    const url = currentUrl(token);
    if (!token || !url) return { success: false, error: "特別URLがまだ発行されていません。", sent: 0 };

    let sent = 0;
    for (let start = 0; start < emails.length; start += MEMBER_MAIL_BATCH_SIZE) {
      const chunk = emails.slice(start, start + MEMBER_MAIL_BATCH_SIZE);
      // 同じ合言葉・同じ宛先の束は二重に送らない（押し直し・通信のやり直し対策）
      const key = createHash("sha256").update(`${token}\n${chunk.join("\n")}`).digest("hex");
      const result = await sendMemberAccessBatch(chunk, url, `member-access-${key}`);
      if (!result.ok) {
        await recordAudit(auth, { action: "MEMBER_ACCESS_SEND", count: sent, summary: "途中で停止" });
        return {
          success: false,
          error: `${sent}件まで送り、${emails.length - sent}件は送れませんでした（${result.reason}）。`,
          sent,
        };
      }
      sent += result.sent;
    }
    await recordAudit(auth, { action: "MEMBER_ACCESS_SEND", count: sent });
    return { success: true, sent };
  } catch (error) {
    const failed = reportError("sendMemberAccessMails", error, "送信できませんでした。");
    return { success: false, error: failed.error, sent: 0 };
  }
}
