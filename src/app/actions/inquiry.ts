"use server";

import prisma from "@/lib/prisma";
import { reportError } from "@/lib/errors";
import { sendInquiryEmail, sendInquiryAdminNotice } from "@/lib/mail";
import { RATE_LIMITS, SITE_VISIBLE_WHERE } from "@/config/security";
import { checkRateLimit, clientIp, hashForKey } from "@/lib/rateLimit";
// S-08：長さの上限と形式の判定は config/inputLimits.ts に集約している（D-19）。
import { INPUT_LIMITS, isValidEmail, withinLimit } from "@/config/inputLimits";

/**
 * 物件への問い合わせ送信。未ログインでも送れる（公開フォーム）。
 * 2026-12-03：顧客情報を保存しない方針により、DBに残さずメールだけで受け付ける
 * （モリシタ版 3a02e6b の移植。docs/設計宣言_会員限定URLと管理画面の入口.md）。
 */
export async function submitInquiry(formData: FormData) {
  try {
    const propertyIdStr = formData.get("propertyId")?.toString();
    const parsedPropertyId = propertyIdStr ? parseInt(propertyIdStr) : NaN;
    const requestedPropertyId = Number.isInteger(parsedPropertyId) ? parsedPropertyId : null;

    const name = formData.get("name")?.toString()?.trim();
    const email = formData.get("email")?.toString()?.trim();
    const tel = formData.get("tel")?.toString()?.trim();
    const message = formData.get("message")?.toString()?.trim();

    if (!name || !email || !message) {
      return {
        success: false as const,
        error: "お名前、メールアドレス、お問い合わせ内容は必須です",
      };
    }
    if (!isValidEmail(email)) {
      return { success: false as const, error: "メールアドレスの形式が正しくありません" };
    }
    if (
      !withinLimit(name, INPUT_LIMITS.name) ||
      !withinLimit(message, INPUT_LIMITS.message) ||
      !withinLimit(tel, INPUT_LIMITS.tel)
    ) {
      return { success: false as const, error: "入力された文字数が上限を超えています" };
    }

    // S-08：踏み台送信・連投の抑止。IP単位と「宛先メール単位」の両方で絞る。
    const ipLimit = await checkRateLimit(
      `inquiry:ip:${await clientIp()}`,
      RATE_LIMITS.inquiryByIp.limit,
      RATE_LIMITS.inquiryByIp.windowSeconds
    );
    if (!ipLimit.ok) {
      return {
        success: false as const,
        error: "短時間に送信が続いています。しばらくおいてから再度お試しください。",
      };
    }
    const recipientLimit = await checkRateLimit(
      `inquiry:to:${hashForKey(email)}`,
      RATE_LIMITS.inquiryByRecipient.limit,
      RATE_LIMITS.inquiryByRecipient.windowSeconds
    );
    if (!recipientLimit.ok) {
      return {
        success: false as const,
        error:
          "このメールアドレス宛の送信が続いています。しばらくおいてから再度お試しください。",
      };
    }

    // S-08：物件名はクライアントの隠しフィールドを信用せず、DBの実データを使う。
    // 存在しない物件・非表示の物件のIDが来たら、物件の指定なしとして扱う。
    const property =
      requestedPropertyId === null
        ? null
        : await prisma.property.findFirst({
            where: { id: requestedPropertyId, ...SITE_VISIBLE_WHERE },
            select: { title: true, objMngNo: true },
          });
    const propertyTitle = property?.title ?? "（物件の指定なし）";

    // 担当者宛が唯一の記録になる（DBに保存しない）。届かなければ受付失敗として返す。
    const notice = { name, email, tel: tel || "", message, propertyTitle };
    const adminMail = await sendInquiryAdminNotice({
      ...notice,
      propertyObjMngNo: property ? property.objMngNo.toString() : null,
    });
    if (!adminMail.ok) {
      return {
        success: false as const,
        error: "ただいまお問い合わせを受け付けられません。お手数ですが、お電話でお問い合わせください。",
      };
    }
    const mail = await sendInquiryEmail(notice);

    // D-03：控えメールが送れていないのに「送信しました」と画面に出さない。
    return { success: true as const, mailSent: mail.ok };
  } catch (error) {
    return reportError("submitInquiry", error, "送信できませんでした。");
  }
}
