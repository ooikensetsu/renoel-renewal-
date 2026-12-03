/**
 * 会員登録の廃止に伴い、本番DBの顧客情報を控えを取ってから消す（2026-12-03 大野の決定）。
 * 設計は docs/設計宣言_会員限定URL.md（AC-09）。
 *
 * 消すもの（管理者のアカウントとその記録は残す）：
 *   1. 会員（User の role が ADMIN 以外。退会済みを含む）と、その行動履歴（ActivityLog）
 *   2. 問い合わせ（Inquiry）の全件
 *   3. 送信ログ（MailLog）のうち、お客様のアドレスか氏名が入っている種類
 *      （REGISTRATION・REGISTRATION_ADMIN・INQUIRY）
 *   4. レート制限の勘定（RateLimit）のうち、バケット名にアドレスが入っているもの
 *
 * 本番DBに書き込むので、AIは実行しない（CLAUDE.md D-15）。大野が実行する。
 * D-17：数える → 控えを取る → 件数を確かめてから消す。
 *
 * 使い方（リポジトリ直下で）:
 *   set -a; . ./.env.new-supabase; set +a
 *   node scripts/delete-member-data.mjs <控えの保存先フォルダ>
 *       → 数えるだけ。何も消さない
 *   node scripts/delete-member-data.mjs <控えの保存先フォルダ> --execute --expect <会員>,<問い合わせ>,<送信ログ>,<勘定>
 *       → 件数が数えた値と一致したら、控え.json を書いてから1つのトランザクションで消す
 * 戻し方：控え.json の各表を INSERT し直す（会員を戻すと、ログインは管理者以外できない作りになっている）。
 */
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient } from "../src/generated/client/index.js";

const CUSTOMER_MAIL_KINDS = ["REGISTRATION", "REGISTRATION_ADMIN", "INQUIRY"];

const [outDir] = process.argv.slice(2);
const execute = process.argv.includes("--execute");
const expectIndex = process.argv.indexOf("--expect");
const expected = expectIndex >= 0 ? process.argv[expectIndex + 1] : undefined;
if (!outDir || outDir.startsWith("--") || (execute && !expected)) {
  console.error("使い方: node scripts/delete-member-data.mjs <控えの保存先フォルダ> [--execute --expect 会員,問い合わせ,送信ログ,勘定]");
  process.exit(1);
}

const where = {
  user: { role: { not: "ADMIN" } },
  mailLog: { kind: { in: CUSTOMER_MAIL_KINDS } },
  rateLimit: { bucket: { contains: "@" } },
};

const prisma = new PrismaClient();
try {
  const users = await prisma.user.findMany({ where: where.user, include: { activityLogs: true } });
  const inquiries = await prisma.inquiry.findMany();
  const mailLogs = await prisma.mailLog.findMany({ where: where.mailLog });
  const rateLimits = await prisma.rateLimit.findMany({ where: where.rateLimit });
  const counts = [users.length, inquiries.length, mailLogs.length, rateLimits.length];
  const admins = await prisma.user.count({ where: { role: "ADMIN" } });

  console.log(`会員 ${counts[0]}件（行動履歴 ${users.reduce((n, u) => n + u.activityLogs.length, 0)}件）`);
  console.log(`問い合わせ ${counts[1]}件・送信ログ ${counts[2]}件・レート制限の勘定 ${counts[3]}件`);
  console.log(`残す管理者 ${admins}件`);

  if (!execute) {
    console.log(`消すときは: --execute --expect ${counts.join(",")}`);
    process.exit(0);
  }
  if (expected !== counts.join(",")) {
    console.error(`件数が --expect ${expected} と違います（今は ${counts.join(",")}）。何も消さずに中止します`);
    process.exit(1);
  }

  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const backupPath = join(outDir, `控え_会員と問い合わせ_${stamp}.json`);
  if (existsSync(backupPath)) throw new Error(`控えが既にあります: ${backupPath}`);
  const replacer = (_key, value) => (typeof value === "bigint" ? value.toString() : value);
  writeFileSync(backupPath, JSON.stringify({ users, inquiries, mailLogs, rateLimits }, replacer, 2), { mode: 0o600 });
  console.log(`控えを書きました: ${backupPath}（個人情報入り。外に出さない）`);

  const result = await prisma.$transaction([
    prisma.activityLog.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } }),
    prisma.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } }),
    prisma.inquiry.deleteMany({ where: { id: { in: inquiries.map((i) => i.id) } } }),
    prisma.mailLog.deleteMany({ where: { id: { in: mailLogs.map((m) => m.id) } } }),
    prisma.rateLimit.deleteMany({ where: { bucket: { in: rateLimits.map((r) => r.bucket) } } }),
  ]);
  console.log(`消しました: 行動履歴 ${result[0].count}・会員 ${result[1].count}・問い合わせ ${result[2].count}・送信ログ ${result[3].count}・勘定 ${result[4].count}`);
} finally {
  await prisma.$disconnect();
}
