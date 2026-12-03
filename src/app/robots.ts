import type { MetadataRoute } from "next";
import { MEMBER_ACCESS } from "@/config/security";

/**
 * 検索エンジンへの案内（2026-12-03）。特別URL（/m/〈合言葉〉）と管理画面を巡回させない。
 * 合言葉そのものはここに書かない（頭の /m/ だけ）。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: [MEMBER_ACCESS.pathPrefix, "/admin"] },
  };
}
