import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { isInternalAdminPath, normalizeAdminEntry, toAdminUrl, toInternalAdminPath } from "./adminPath.ts";

const ENTRY = "/" + "x".repeat(8) + "Y7_-" + "z".repeat(8);

test("入口の道は16〜64文字の英数と _- だけ。短い・記号入り・未設定は無効", () => {
  assert.equal(normalizeAdminEntry(ENTRY.slice(1)), ENTRY);
  assert.equal(normalizeAdminEntry(`/${ENTRY.slice(1)}/`), ENTRY);
  assert.equal(normalizeAdminEntry("admin"), null);
  assert.equal(normalizeAdminEntry("a".repeat(15)), null);
  assert.equal(normalizeAdminEntry("abc/def-ghijklmnopq"), null);
  assert.equal(normalizeAdminEntry(undefined), null);
});

test("内部の道と見せる道の行き来", () => {
  assert.equal(toAdminUrl(ENTRY, "/admin"), ENTRY);
  assert.equal(toAdminUrl(ENTRY, "/admin/properties/3"), `${ENTRY}/properties/3`);
  assert.equal(toAdminUrl(ENTRY, "/admin?x=1"), `${ENTRY}?x=1`);
  assert.equal(toInternalAdminPath(ENTRY, `${ENTRY}/properties/3`), "/admin/properties/3");
  assert.equal(toInternalAdminPath(ENTRY, ENTRY), "/admin");
  assert.equal(toInternalAdminPath(ENTRY, `${ENTRY}x/properties`), null);
  assert.equal(toInternalAdminPath(null, ENTRY), null);
});

test("入口が未設定ならトップへ。/admin 以外を渡すと例外", () => {
  assert.equal(toAdminUrl(null, "/admin/properties"), "/");
  assert.throws(() => toAdminUrl(ENTRY, "/administrator"));
  assert.throws(() => toAdminUrl(ENTRY, "/properties"));
});

test("/admin の直打ちの判定", () => {
  assert.equal(isInternalAdminPath("/admin"), true);
  assert.equal(isInternalAdminPath("/admin/login"), true);
  assert.equal(isInternalAdminPath("/administrator"), false);
});

/** src の全ファイルを見て、/admin の道が toAdminUrl・adminUrl・adminHref を通らずに書かれていないか */
test("画面とサーバーの処理に /admin の直書きが無い（入口の道を必ず通す）", () => {
  const root = join(import.meta.dirname, "..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (name === "generated") continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") && name !== "adminPath.ts") files.push(path);
    }
  };
  walk(root);
  const offenders: string[] = [];
  for (const file of files) {
    readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      if (!/["'`]\/admin(["'`/?]|$)/.test(line)) return;
      if (/^\s*(\*|\/\/)/.test(line) || /revalidatePath\(/.test(line)) return;
      if (/(toAdminUrl|adminUrl|adminHref)\(\s*(entry,\s*)?["'`]\/admin/.test(line)) return;
      if (/ADMIN_INTERNAL_ROOT|isInternalAdminPath/.test(line)) return;
      // 内部の道の定義（internal: "/admin…"）。リンクにするときは adminHref・adminUrl を通す
      if (/\binternal: ["'`]\/admin/.test(line) || /also: \[["'`]\/admin/.test(line)) return;
      offenders.push(`${file.slice(root.length)}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, []);
});
