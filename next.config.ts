import type { NextConfig } from "next";

/**
 * 全ルートに付ける共通のセキュリティヘッダ。
 *
 * CSP は frame-ancestors / base-uri / object-src だけに絞っている。
 * script-src まで制限すると公開サイトの計測タグ（GA・Yahoo・Clarity・Meta Pixel、
 * src/app/(public)/layout.tsx）が全て止まるため、そこは指摘Cとして別途整理する。
 * ここで守るのは主にクリックジャッキング（管理画面・ログイン画面を iframe に嵌める攻撃）。
 */
const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  },
];

/** 独自ドメインへ移る前の本番URL。開いた人を、同じ道のまま独自ドメインへ移す（2026-12-28） */
const OLD_HOST = "renoel-renewal.vercel.app";
const SITE_URL = "https://used-home.ooi-kensetsu.co.jp";

const nextConfig: NextConfig = {
  // 使っているフレームワークとその存在を、全レスポンスで名乗らない。
  // これ自体は攻撃を防がないが、既知の脆弱性を持つ版を探す走査の的になる理由も無い。
  poweredByHeader: false,
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: OLD_HOST }],
        destination: `${SITE_URL}/:path*`,
        permanent: true,
      },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
