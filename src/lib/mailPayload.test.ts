import { test } from "node:test";
import assert from "node:assert/strict";
import {
  headerSafe,
  buildApplicationMail,
  buildApplicationAdminMail,
  buildMemberAccessMail,
  mailLogRecipient,
  MAIL_KIND,
  buildInquiryMail,
  buildInquiryAdminMail,
  summarizeResendError,
  REASON_MAX_LENGTH,
} from "./mailPayload.ts";

/**
 * D-06：メールは「変えたつもりが変わっていない」「宛先を間違える」が起きやすい。
 * 実行は `pnpm test`（node の標準テストランナー。新しい依存は足していない → S-05）。
 */

const APPLICATION = {
  name: "山田 太郎",
  email: "taro@example.invalid",
  rows: [
    ["お名前", "山田 太郎"],
    ["エリア", "佐久市、小諸市"],
  ] as [string, string][],
};

test("申し込みの控えは本人宛、通知は管理者宛で返信先が申込者になる", () => {
  const toUser = buildApplicationMail(APPLICATION);
  const toAdmin = buildApplicationAdminMail({ ...APPLICATION, adminAddress: "admin@example.invalid" });
  assert.deepEqual(toUser.to, ["taro@example.invalid"]);
  assert.deepEqual(toAdmin.to, ["admin@example.invalid"]);
  assert.equal(toAdmin.reply_to, "taro@example.invalid");
  assert.ok(toUser.text.includes("エリア: 佐久市、小諸市"));
  assert.ok(toAdmin.text.includes("エリア: 佐久市、小諸市"));
  // 本人宛の控えに管理画面のURLを混ぜない
  assert.ok(!toUser.text.includes("/admin"));  // 件名は送信ログに残るので、氏名・アドレスを入れない
  assert.ok(!toAdmin.subject.includes("山田") && !toUser.subject.includes("山田"));
  assert.ok(!toAdmin.subject.includes("@"));
});

test("専用URLの案内は宛先1件で、URLが本文に載る", () => {
  const mail = buildMemberAccessMail({ email: "a@example.invalid", url: "https://example.invalid/m/abc" });
  assert.deepEqual(mail.to, ["a@example.invalid"]);
  assert.ok(mail.text.includes("https://example.invalid/m/abc"));
});

test("送信ログの宛先欄：お客様宛は件数だけ、管理者宛はアドレス", () => {
  assert.equal(mailLogRecipient(MAIL_KIND.APPLICATION, ["a@example.invalid"]), "お客様宛 1件（宛先は記録しない）");
  assert.ok(!mailLogRecipient(MAIL_KIND.INQUIRY, ["a@example.invalid"]).includes("@"));
  assert.ok(!mailLogRecipient(MAIL_KIND.MEMBER_ACCESS, ["a@example.invalid", "b@example.invalid"]).includes("@"));
  assert.equal(mailLogRecipient(MAIL_KIND.INQUIRY_ADMIN, ["admin@example.invalid"]), "admin@example.invalid");
});

test("問い合わせの控えは本人宛、通知は管理者宛と、宛先が入れ替わらない", () => {
  const input = {
    name: "佐久 花子",
    email: "hanako@example.com",
    tel: "",
    message: "内見を希望します",
    propertyTitle: "佐久平の中古戸建",
  };
  const toUser = buildInquiryMail(input);
  const toAdmin = buildInquiryAdminMail({
    ...input,
    adminAddress: "admin@example.co.jp",
  });

  assert.deepEqual(toUser.to, ["hanako@example.com"]);
  assert.deepEqual(toAdmin.to, ["admin@example.co.jp"]);
  assert.equal(toAdmin.reply_to, "hanako@example.com");
  // 問い合わせはDBに保存しないので、管理者宛にその旨を書く（2026-12-03）
  assert.ok(toAdmin.text.includes("保存していません"));
  // 本人宛の控えに管理画面URLを混ぜない
  assert.ok(!toUser.text.includes("/admin"));
});

test("管理者宛の通知に物件管理番号が載る", () => {
  const mail = buildInquiryAdminMail({
    name: "佐久 花子",
    email: "hanako@example.com",
    tel: "",
    message: "内見を希望します",
    propertyTitle: "佐久平の中古戸建",
    adminAddress: "admin@example.co.jp",
    propertyObjMngNo: "6991837899",
  });
  assert.ok(mail.text.includes("【物件管理番号】 6991837899"));
});

test("一般の問い合わせでは物件管理番号の行を出さない", () => {
  const mail = buildInquiryAdminMail({
    name: "佐久 花子",
    email: "hanako@example.com",
    tel: "",
    message: "資料がほしい",
    propertyTitle: "指定なし",
    adminAddress: "admin@example.co.jp",
    propertyObjMngNo: null,
  });
  assert.ok(!mail.text.includes("物件管理番号"));
});

test("問い合わせ本文と物件名は両方のメールにそのまま載る", () => {
  const input = {
    name: "佐久 花子",
    email: "hanako@example.com",
    tel: "0267-00-0000",
    message: "内見を希望します",
    propertyTitle: "佐久平の中古戸建",
  };
  const toUser = buildInquiryMail(input);
  assert.ok(toUser.text.includes("内見を希望します"));
  assert.ok(toUser.text.includes("佐久平の中古戸建"));
});

test("Resend のエラー応答は1行に要約され、上限文字数に収まる", () => {
  assert.equal(
    summarizeResendError(422, { statusCode: 422, name: "validation_error", message: "Invalid `from` field." }),
    "HTTP 422: Invalid `from` field."
  );
  // 改行を含む長文でも1行に潰れ、上限を超えない
  const long = summarizeResendError(500, "a\nb".repeat(500));
  assert.ok(!long.includes("\n"));
  assert.ok(long.length <= REASON_MAX_LENGTH);
});

test("JSONでない応答でもステータスだけは残る", () => {
  assert.equal(summarizeResendError(502, null), "HTTP 502");
});

/**
 * IPA 8-(iii)：外部からの入力の全てについて、改行コードを削除する。
 * docs/inspections.md 2026-09-03 の指摘5。件名・宛先・返信先に改行を残さない。
 */

test("headerSafe は CR / LF / CRLF を落とし、前後の空白を詰める", () => {
  assert.equal(headerSafe("山田\r\nBcc: attacker@example.invalid"), "山田 Bcc: attacker@example.invalid");
  assert.equal(headerSafe("改行\nだけ"), "改行 だけ");
  assert.equal(headerSafe("復帰\rだけ"), "復帰 だけ");
  assert.equal(headerSafe("  前後  "), "前後");
  // 通常の値は変えない
  assert.equal(headerSafe("佐久 太郎"), "佐久 太郎");
});

test("申し込みの通知と専用URLの案内で、宛先・返信先に改行が残らない", () => {
  const toAdmin = buildApplicationAdminMail({
    name: "山田",
    email: "taro@example.com\r\nBcc: attacker@example.invalid",
    rows: [["お名前", "山田"]],
    adminAddress: "admin@example.co.jp\r\nX: 1",
  });
  assert.ok(!/[\r\n]/.test(toAdmin.subject));
  assert.ok(!/[\r\n]/.test(toAdmin.to[0]!));
  assert.ok(!/[\r\n]/.test(toAdmin.reply_to!));
  const access = buildMemberAccessMail({ email: "a@example.com\r\nBcc: x@example.invalid", url: "https://example.invalid/m/abc" });
  assert.ok(!/[\r\n]/.test(access.to[0]!));
});

test("問い合わせ通知の件名に、物件名の改行が持ち込まれない", () => {
  const mail = buildInquiryAdminMail({
    name: "佐久 太郎",
    email: "taro@example.com",
    tel: "",
    message: "内見を希望します",
    propertyTitle: "佐久平の戸建\r\nX-Injected: 1",
    adminAddress: "admin@example.co.jp",
  });
  assert.ok(!/[\r\n]/.test(mail.subject), `件名に改行が残っている: ${JSON.stringify(mail.subject)}`);
});

test("宛先と返信先にも改行が残らない", () => {
  const mail = buildInquiryAdminMail({
    name: "名無し",
    email: "taro@example.com\r\nBcc: attacker@example.invalid",
    tel: "",
    message: "本文",
    propertyTitle: "物件",
    adminAddress: "admin@example.co.jp\r\nX: 1",
  });
  assert.ok(!/[\r\n]/.test(mail.to[0]!));
  assert.ok(!/[\r\n]/.test(mail.reply_to!));
  // 本人宛の控えも同じ
  const toUser = buildInquiryMail({
    name: "名無し",
    email: "taro@example.com\r\nBcc: attacker@example.invalid",
    tel: "",
    message: "本文",
    propertyTitle: "物件",
  });
  assert.ok(!/[\r\n]/.test(toUser.to[0]!));
});

test("問い合わせ本文の改行は保つ（本文はヘッダではない）", () => {
  const mail = buildInquiryMail({
    name: "佐久 太郎",
    email: "taro@example.com",
    tel: "",
    message: "1行目\n2行目",
    propertyTitle: "物件",
  });
  assert.ok(mail.text.includes("1行目\n2行目"));
});

test("担当者宛はカンマ区切りで複数の宛先へ送れる", () => {
  const adminAddress = "a@example.invalid, b@example.invalid,";
  const expected = ["a@example.invalid", "b@example.invalid"];
  const inquiry = {
    name: "山田",
    email: "yamada@example.invalid",
    tel: "",
    message: "見学希望",
    propertyTitle: "物件",
  };

  assert.deepEqual(buildApplicationAdminMail({ ...APPLICATION, adminAddress }).to, expected);
  assert.deepEqual(buildInquiryAdminMail({ ...inquiry, adminAddress }).to, expected);
});
