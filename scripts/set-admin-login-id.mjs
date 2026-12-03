/**
 * 管理者に専用のログインIDを付ける（2026-12-03 大野の決定）。設計は docs/設計宣言_会員限定URLと管理画面の入口.md。
 * 管理画面はメールアドレスではなくこのIDでログインする。IDが無い管理者はログインできない。
 *
 * 本番DBに書き込むので、AIは実行しない（CLAUDE.md D-15）。大野が実行する。
 *
 * 使い方（リポジトリ直下で）:
 *   set -a; . ./.env.renoel-renewal; set +a
 *   node scripts/set-admin-login-id.mjs
 *       → 管理者の一覧（メールアドレスと今のログインID）を見るだけ
 *   node scripts/set-admin-login-id.mjs <管理者のメールアドレス> <ログインID> --execute
 *       → その管理者にログインIDを付ける（付け替えも同じ）
 * 戻し方：同じコマンドで元のIDに付け替える。
 */
import { PrismaClient } from "../src/generated/client/index.js";

/** ログインIDに使える文字と長さ（英数と . _ -、4〜64文字） */
const LOGIN_ID_PATTERN = /^[A-Za-z0-9._-]{4,64}$/;

const [email, loginId] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const execute = process.argv.includes("--execute");
const prisma = new PrismaClient();

try {
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN" },
    select: { id: true, email: true, loginId: true },
    orderBy: { id: "asc" },
  });
  if (!email) {
    console.log(`管理者 ${admins.length}名`);
    for (const a of admins) console.log(`  ${a.email}　ログインID：${a.loginId ?? "（未設定・ログインできません）"}`);
    process.exit(0);
  }
  if (!loginId || !LOGIN_ID_PATTERN.test(loginId)) {
    console.error("ログインIDは英数と . _ - で4〜64文字にしてください。");
    process.exit(1);
  }
  if (loginId.includes("@")) {
    console.error("ログインIDにメールアドレスは使えません。");
    process.exit(1);
  }
  const target = admins.find((a) => a.email === email);
  if (!target) {
    console.error(`管理者に ${email} はいません。引数なしで実行すると一覧が出ます。`);
    process.exit(1);
  }
  const taken = await prisma.user.findUnique({ where: { loginId }, select: { id: true } });
  if (taken && taken.id !== target.id) {
    console.error("そのログインIDはほかの人が使っています。");
    process.exit(1);
  }
  console.log(`${target.email}：${target.loginId ?? "（未設定）"} → ${loginId}`);
  if (!execute) {
    console.log("確認だけで終えました。付けるときは --execute を付けて実行してください。");
    process.exit(0);
  }
  await prisma.user.update({ where: { id: target.id }, data: { loginId } });
  console.log("付けました。管理画面のログインに使えます。");
} finally {
  await prisma.$disconnect();
}
