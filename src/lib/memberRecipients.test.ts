import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRecipientCsv } from "./memberRecipients.ts";

test("見出し付きCSVから、列名に関係なくアドレスの列を拾う", () => {
  const r = parseRecipientCsv("﻿氏名,メール\r\n山田,yamada@example.invalid\r\n佐藤,sato@example.invalid\r\n");
  assert.deepEqual(r.emails, ["yamada@example.invalid", "sato@example.invalid"]);
  assert.equal(r.skippedLineCount, 1);
  assert.equal(r.problems.length, 0);
});

test("1行1件の一覧も読め、大文字小文字違いの重複は1件にまとめる", () => {
  const r = parseRecipientCsv("a@example.invalid\nA@Example.invalid\nb@example.invalid\n\n");
  assert.deepEqual(r.emails, ["a@example.invalid", "b@example.invalid"]);
  assert.equal(r.duplicateCount, 1);
});

test("形の崩れたアドレス・1行2件は送らず、行番号つきで返す", () => {
  const r = parseRecipientCsv("ok@example.invalid\nbad@\nx@example.invalid,y@example.invalid\n\"a b@example.invalid\"");
  assert.deepEqual(r.emails, ["ok@example.invalid"]);
  assert.deepEqual(
    r.problems.map((p) => p.line),
    [2, 3, 4]
  );
});

test("空のファイルは宛先0件", () => {
  const r = parseRecipientCsv("");
  assert.equal(r.emails.length, 0);
  assert.equal(r.problems.length, 0);
});
