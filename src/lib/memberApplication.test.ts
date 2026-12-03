import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMemberApplication, type FormReader } from "./memberApplication.ts";

function form(values: Record<string, string | string[]>): FormReader {
  return {
    get: (name) => {
      const v = values[name];
      return typeof v === "string" ? v : "";
    },
    getAll: (name) => {
      const v = values[name];
      return Array.isArray(v) ? v : typeof v === "string" && v ? [v] : [];
    },
  };
}

const VALID = {
  lastName: "山田",
  firstName: "太郎",
  email1: "taro@example.invalid",
  email2: "taro@example.invalid",
  agree: "1",
  wantCity: ["姫路市", "明石市"],
};

test("必須がそろえば通り、複数選択は「、」でつなぎ、未選択は「指定なし」になる", () => {
  const r = parseMemberApplication(form(VALID));
  assert.ok(r.ok);
  if (!r.ok) return;
  const rows = Object.fromEntries(r.value.rows);
  assert.equal(r.value.name, "山田 太郎");
  assert.equal(rows["エリア"], "姫路市、明石市");
  assert.equal(rows["物件種別"], "指定なし");
  assert.equal(rows["価格帯"], "指定なし");
});

test("確認用メールの不一致・同意なし・形の崩れたメールは通さない", () => {
  assert.equal(parseMemberApplication(form({ ...VALID, email2: "other@example.invalid" })).ok, false);
  assert.equal(parseMemberApplication(form({ ...VALID, agree: "" })).ok, false);
  assert.equal(parseMemberApplication(form({ ...VALID, email1: "bad@", email2: "bad@" })).ok, false);
  assert.equal(parseMemberApplication(form({ ...VALID, lastName: "" })).ok, false);
});

test("長すぎる値・選択肢の数の上限超えは通さない（S-08）", () => {
  assert.equal(parseMemberApplication(form({ ...VALID, lastName: "あ".repeat(60) })).ok, false);
  assert.equal(parseMemberApplication(form({ ...VALID, wantCond: Array(21).fill("角地") })).ok, false);
});

test("パスワードの欄は読まない（申し込みにパスワードは無い）", () => {
  const r = parseMemberApplication(form({ ...VALID, pw1: "secret123" }));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.ok(!r.value.rows.some(([, v]) => v.includes("secret123")));
});
