import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { passesSiteGate } from "./siteGate.ts";

/** 試験用の値は毎回作る（固定の文字列をリポジトリに置かない）。コロン入りも確かめる */
const user = "viewer";
const password = `${randomUUID()}:${randomUUID()}`;
const settings = { user, password };
const basic = (text: string) => `Basic ${Buffer.from(text).toString("base64")}`;
const correct = basic(`${user}:${password}`);

test("正しいIDとパスワードは通す（パスワードのコロンも可）", () => {
  assert.equal(passesSiteGate(settings, correct), true);
  assert.equal(passesSiteGate(settings, correct.replace("Basic", "basic")), true);
});

test("登録した値の前後の空白と改行は無視する", () => {
  const padded = Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, ` ${value} \n`]));
  assert.equal(passesSiteGate(padded, correct), true);
});

test("未入力・誤り・別方式・壊れた値は通さない", () => {
  const rejected = [null, "", "Basic", "Basic ", "Basic %%%", "Bearer abc", basic(":"), basic(`${user}:`),
    basic(`${user}:wrong`), basic(`other:${password}`), basic(`${user}:${password} `)];
  for (const value of rejected) assert.equal(passesSiteGate(settings, value), false, String(value));
});

test("両方とも未設定なら制限しない", () => {
  assert.equal(passesSiteGate({}, null), true);
  assert.equal(passesSiteGate({ user: "", password: " " }, null), true);
});

test("片方だけの設定は誰も通さない", () => {
  assert.equal(passesSiteGate({ user }, basic(`${user}:`)), false);
  assert.equal(passesSiteGate({ password }, basic(`:${password}`)), false);
});
