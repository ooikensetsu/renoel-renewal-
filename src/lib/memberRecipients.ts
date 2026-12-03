/**
 * 一斉送信の宛先CSVの読み取り（2026-12-03）。
 * 画面の「予定件数の表示」と、サーバーの「送信」の両方がこの関数を通る（D-09）。
 * 顧客のアドレスは保存しないため、結果はその場で使い捨てる。
 *
 * 列名は決め打ちしない。各行で「@」を含むセルを探し、1つだけならその行の宛先にする。
 * 「@」を含むセルが無い行（見出し行・空欄）は読み飛ばす。
 */

import { splitCsvLine, splitCsvRecords } from "./csv.ts";

/** S-08：1件のメールアドレスの長さの上限（RFC 5321） */
const EMAIL_MAX_LENGTH = 254;

export function isValidRecipientEmail(value: string): boolean {
  return value.length <= EMAIL_MAX_LENGTH && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(value);
}

export type RecipientProblem = { line: number; reason: string; value: string };

export type RecipientParseResult = {
  /** 送る宛先（重複を除き、出てきた順） */
  emails: string[];
  /** 送らない行。画面に出して直してもらう */
  problems: RecipientProblem[];
  /** 同じアドレスが2回以上出てきて1件にまとめた数 */
  duplicateCount: number;
  /** 「@」を含まず読み飛ばした行の数（見出し行など） */
  skippedLineCount: number;
};

/** CSV（または1行1件の一覧）から宛先を取り出す */
export function parseRecipientCsv(text: string): RecipientParseResult {
  const records = splitCsvRecords(text.replace(/^﻿/, ""));
  const seen = new Set<string>();
  const result: RecipientParseResult = { emails: [], problems: [], duplicateCount: 0, skippedLineCount: 0 };

  records.forEach((record, index) => {
    const line = index + 1;
    if (record.trim() === "") return;
    const cells = splitCsvLine(record).filter((cell) => cell.includes("@"));
    if (cells.length === 0) {
      result.skippedLineCount += 1;
      return;
    }
    if (cells.length > 1) {
      result.problems.push({ line, reason: "1行に2件以上のアドレスがあります", value: cells.join(" / ") });
      return;
    }
    const email = cells[0].trim();
    if (!isValidRecipientEmail(email)) {
      result.problems.push({ line, reason: "メールアドレスの形ではありません", value: email });
      return;
    }
    const key = email.toLowerCase();
    if (seen.has(key)) {
      result.duplicateCount += 1;
      return;
    }
    seen.add(key);
    result.emails.push(email);
  });

  return result;
}
