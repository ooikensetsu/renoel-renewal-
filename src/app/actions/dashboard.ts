"use server";

import prisma from "@/lib/prisma";
import { requireAdmin, authErrorMessage } from "@/lib/auth";
import { reportError } from "@/lib/errors";
import { MAIL_STATUS } from "@/lib/mail";
import { signedImageUrls } from "@/lib/storage";
import { DISCLOSURE_LEVEL } from "@/config/security";

/**
 * 管理者ダッシュボードの集計。
 *
 * 【なぜ作ったか】
 * ダッシュボードは登録会員 1,284人／掲載物件 45件／今月の問い合わせ 32件／閲覧 12.4k と、
 * 全ての数字が画面に直書きされた架空の値だった。全カードに根拠の無い「+12%」も付いていた。
 * 「最近の登録会員」「最近の掲載物件」も仙台の架空データで、物件画像は Unsplash の
 * 他人の写真を毎回同じものを表示していた。納品物として出せる状態ではないため、
 * 全てDBの実測値に置き換えた。
 *
 * 2026-12-03：会員登録と問い合わせの保存を廃止したため、会員数・問い合わせ数の集計を外した。
 * S-07：管理用の集計なので、"use server" の冒頭で必ず認可を判定する。
 */

/** ダッシュボードに並べる「最近の…」の件数。 */
const RECENT_LIMIT = 5;

export type DashboardSummary = {
  properties: {
    total: number;
    publicCount: number;
    membersOnly: number;
    hiddenCount: number;
    withoutImage: number;
  };
  mail: { failed: number };
  recentProperties: {
    id: number;
    objMngNo: string;
    title: string;
    priceMan: number;
    disclosureLevel: number;
    imageUrl: string | null;
    updatedAt: Date;
  }[];
};

export async function getDashboardSummary() {
  const auth = await requireAdmin();
  if (!auth.ok) {
    return { success: false as const, error: authErrorMessage(auth.reason) };
  }

  try {
    const [
      propertyTotal,
      propertyPublic,
      propertyMembersOnly,
      propertyHidden,
      propertyWithoutImage,
      mailFailed,
      recentPropertiesRaw,
    ] = await Promise.all([
      prisma.property.count(),
      prisma.property.count({ where: { disclosureLevel: DISCLOSURE_LEVEL.PUBLIC } }),
      prisma.property.count({ where: { disclosureLevel: DISCLOSURE_LEVEL.MEMBERS } }),
      prisma.property.count({ where: { disclosureLevel: DISCLOSURE_LEVEL.HIDDEN } }),
      prisma.property.count({ where: { images: { none: {} } } }),
      prisma.mailLog.count({ where: { status: MAIL_STATUS.FAILED } }),
      prisma.property.findMany({
        orderBy: { updatedAt: "desc" },
        take: RECENT_LIMIT,
        select: {
          id: true,
          objMngNo: true,
          title: true,
          priceMan: true,
          disclosureLevel: true,
          updatedAt: true,
          images: { orderBy: { sortOrder: "asc" }, take: 1, select: { path: true } },
        },
      }),
    ]);

    // サムネイル（各物件の1枚目）を署名付きURLにする。S-07。
    const signed = await signedImageUrls(
      recentPropertiesRaw.flatMap((p) => (p.images[0] ? [p.images[0].path] : []))
    );

    const data: DashboardSummary = {
      properties: {
        total: propertyTotal,
        publicCount: propertyPublic,
        membersOnly: propertyMembersOnly,
        hiddenCount: propertyHidden,
        withoutImage: propertyWithoutImage,
      },
      mail: { failed: mailFailed },
      recentProperties: recentPropertiesRaw.map((p) => ({
        id: p.id,
        // objMngNo は BigInt。そのままだとシリアライズできないため文字列にする。
        objMngNo: p.objMngNo.toString(),
        title: p.title,
        priceMan: p.priceMan,
        disclosureLevel: p.disclosureLevel,
        imageUrl: p.images[0] ? signed.get(p.images[0].path) ?? null : null,
        updatedAt: p.updatedAt,
      })),
    };

    return { success: true as const, data };
  } catch (error) {
    return reportError("getDashboardSummary", error, "ダッシュボードの集計を取得できませんでした。");
  }
}
