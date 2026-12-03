import type { MetadataRoute } from "next";
import { MEMBER_ACCESS } from "@/config/security";

/**
 * 検索エンジンへの案内（2026-12-03）。特別URL（/m/〈合言葉〉）を巡回させない。合言葉そのものは書かない。
 * 管理画面の道は書かない（書くと場所を教えることになる。管理画面は noindex を返す）。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: [MEMBER_ACCESS.pathPrefix] },
  };
}
