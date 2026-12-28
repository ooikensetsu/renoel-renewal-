/**
 * 管理画面の入口（2026-12-03 大野の決定・案B）。設計は docs/設計宣言_会員限定URLと管理画面の入口.md（仕様の正はモリシタ版の docs/設計宣言_管理画面の入口.md）。
 *
 *  - 入口の道（環境変数 ADMIN_ENTRY_PATH）の下を、内部の /admin へ書き換える。
 *  - /admin の直打ちは、存在しないページと同じ404にする（管理画面があることを見せない）。
 *  - 入口の道を通った端末に「通行証」クッキーを置く。通行証の無い端末からの
 *    ログインAPI（/api/auth）は404。NextAuth の既定のログイン画面（英語）は誰にも出さない。
 *
 * ここは見せ方の制御で、認可そのものは各画面・各サーバー処理の requireAdmin() が行う（S-07）。
 */

import { NextResponse, type NextRequest } from "next/server";
import { isInternalAdminPath, normalizeAdminEntry, toInternalAdminPath } from "@/lib/adminPath";
import { passesSiteGate } from "@/lib/siteGate";

/** 通行証クッキーの名前と有効時間（12時間） */
const GATE_COOKIE = "admin_gate";
const GATE_MAX_AGE_SECONDS = 60 * 60 * 12;

/** NextAuth の既定画面（GETで開く英語の画面）。自前のログイン画面を使うので、誰にも出さない。
 *  ログアウトの送信（POST /api/auth/signout）は通す */
const NEXTAUTH_DEFAULT_PAGES = ["/api/auth/signin", "/api/auth/signout", "/api/auth/error", "/api/auth/verify-request"];

/** 存在しない道。ここへ書き換えると、ほかの存在しないページと同じ404画面になる */
const NOT_FOUND_PATH = "/__not-found";

/** 通行証の値。入口の道をサーバーの秘密鍵で署名したもの（入口の道そのものは置かない） */
async function gateValue(entry: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(process.env.NEXTAUTH_SECRET ?? ""),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`admin-gate:${entry}`));
  return Buffer.from(signature).toString("base64url");
}

/** 長さと中身を一定時間で比べる（値の一部一致を応答時間から推し量らせない） */
function sameValue(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function notFound(request: NextRequest): NextResponse {
  return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
}

/** サイト全体の閲覧制限で止めたときの応答。ブラウザーがIDとパスワードの入力欄を出す */
function askSitePassword(): NextResponse {
  return new NextResponse("このサイトの閲覧には、IDとパスワードが必要です。", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="RENOEL", charset="UTF-8"',
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function proxy(request: NextRequest) {
  const siteGate = { user: process.env.SITE_GATE_USER, password: process.env.SITE_GATE_PASSWORD };
  if (!passesSiteGate(siteGate, request.headers.get("authorization"))) return askSitePassword();

  const { pathname, search } = request.nextUrl;
  const entry = normalizeAdminEntry(process.env.ADMIN_ENTRY_PATH);

  if (isInternalAdminPath(pathname)) return notFound(request);

  const internal = toInternalAdminPath(entry, pathname);
  if (internal && entry) {
    const response = NextResponse.rewrite(new URL(`${internal}${search}`, request.url));
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.cookies.set(GATE_COOKIE, await gateValue(entry), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: GATE_MAX_AGE_SECONDS,
    });
    return response;
  }

  if (pathname.startsWith("/api/auth/")) {
    const isDefaultPage = NEXTAUTH_DEFAULT_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    if (isDefaultPage && request.method === "GET") return notFound(request);
    const gate = request.cookies.get(GATE_COOKIE)?.value;
    if (!entry || !gate || !sameValue(gate, await gateValue(entry))) return notFound(request);
  }

  return NextResponse.next();
}

export const config = {
  // 入口の道は環境変数で決まるため、静的ファイル以外のすべての道で動かす
  matcher: ["/((?!_next/static|_next/image|favicon.ico|assets/|staff/).*)"],
};
