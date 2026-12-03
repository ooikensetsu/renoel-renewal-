/**
 * 会員限定物件を見せてよい相手かの判定と、合言葉の保管（2026-12-03）。
 * 会員登録・会員ログインを廃止し、特別URL（/m/〈合言葉〉）を開いた端末にだけ見せる。
 * 照合の中身は src/lib/memberAccessToken.ts（純関数・テスト済み）。
 *
 * S-07：判定はサーバー側だけで行う。クライアントで隠すだけではソースから価格が読める。
 */

import { cookies } from "next/headers";
import prisma from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { MEMBER_ACCESS } from "@/config/security";
import { generateMemberToken, matchesMemberCookie } from "@/lib/memberAccessToken";

/** クッキーの署名鍵。NEXTAUTH_SECRET を流用する（未設定なら auth.ts の読み込みで起動が止まる） */
export function memberCookieSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("NEXTAUTH_SECRET が設定されていません。");
  return secret;
}

/** 今の合言葉。まだ発行していなければ null（そのあいだ会員限定物件は誰にも見えない） */
export async function getCurrentMemberToken(): Promise<string | null> {
  const row = await prisma.systemSetting.findUnique({ where: { key: MEMBER_ACCESS.settingKey } });
  return row?.value || null;
}

/** 合言葉を新しくする。古い特別URLと、配った端末のクッキーはこの時点で使えなくなる */
export async function rotateMemberToken(): Promise<string> {
  const token = generateMemberToken(MEMBER_ACCESS.tokenBytes);
  await prisma.systemSetting.upsert({
    where: { key: MEMBER_ACCESS.settingKey },
    create: { key: MEMBER_ACCESS.settingKey, value: token, note: "会員限定物件の特別URLの合言葉" },
    update: { value: token },
  });
  return token;
}

/**
 * 会員限定物件の中身を返してよいか。
 * 今の特別URLを開いた端末か、管理者としてログイン中なら見せる。
 */
export async function hasMemberAccess(): Promise<boolean> {
  const cookie = (await cookies()).get(MEMBER_ACCESS.cookieName)?.value;
  if (cookie) {
    const current = await getCurrentMemberToken();
    if (matchesMemberCookie(cookie, current, memberCookieSecret())) return true;
  }
  return (await requireAdmin()).ok;
}
