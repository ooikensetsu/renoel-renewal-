import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  generateMemberToken,
  isWellFormedMemberToken,
  matchesMemberCookie,
  matchesMemberToken,
  memberAccessUrl,
  memberCookieValue,
} from "./memberAccessToken.ts";

// 署名の鍵は実行のたびに乱数で作る（固定の値に依存しないことも併せて確かめる）
const SECRET = randomBytes(32).toString("hex");

test("生成した合言葉は192ビットで、毎回違い、形の検査に通る", () => {
  const a = generateMemberToken(24);
  const b = generateMemberToken(24);
  assert.equal(a.length, 32);
  assert.notEqual(a, b);
  assert.ok(isWellFormedMemberToken(a));
});

test("今の合言葉と同じなら一致、1文字違い・空・未設定は不一致", () => {
  const current = generateMemberToken(24);
  assert.equal(matchesMemberToken(current, current), true);
  const changed = (current[0] === "A" ? "B" : "A") + current.slice(1);
  assert.equal(matchesMemberToken(changed, current), false);
  assert.equal(matchesMemberToken("", current), false);
  assert.equal(matchesMemberToken(current, null), false);
});

test("形の違う文字列（記号・短すぎ・パス区切り）は不一致", () => {
  assert.equal(isWellFormedMemberToken("../admin"), false);
  assert.equal(isWellFormedMemberToken("short"), false);
  assert.equal(isWellFormedMemberToken("a".repeat(129)), false);
});

test("クッキーは合言葉を含まず、合言葉を更新すると古いクッキーは不一致になる", () => {
  const oldToken = generateMemberToken(24);
  const cookie = memberCookieValue(oldToken, SECRET);
  assert.ok(!cookie.includes(oldToken));
  assert.equal(matchesMemberCookie(cookie, oldToken, SECRET), true);
  const newToken = generateMemberToken(24);
  assert.equal(matchesMemberCookie(cookie, newToken, SECRET), false);
});

test("秘密鍵が違うと同じ合言葉でもクッキーは不一致（偽造できない）", () => {
  const token = generateMemberToken(24);
  const forged = memberCookieValue(token, randomBytes(32).toString("hex"));
  assert.equal(matchesMemberCookie(forged, token, SECRET), false);
  assert.equal(matchesMemberCookie(undefined, token, SECRET), false);
});

test("特別URLは末尾のスラッシュを重ねない", () => {
  assert.equal(memberAccessUrl("https://example.invalid/", "/m/", "abc"), "https://example.invalid/m/abc");
});
