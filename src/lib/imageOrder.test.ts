import { test } from "node:test";
import assert from "node:assert/strict";
import { planImageReorder, moveItem } from "./imageOrder.ts";

const imgs = [
  { id: 10, sortOrder: 1 },
  { id: 11, sortOrder: 2 },
  { id: 12, sortOrder: 4 },
];

test("値の集まり（1・2・4）を保ったまま入れ替える", () => {
  const plan = planImageReorder(imgs, [12, 10, 11]);
  assert.deepEqual(plan, {
    ok: true,
    updates: [
      { id: 12, sortOrder: 1 },
      { id: 10, sortOrder: 2 },
      { id: 11, sortOrder: 4 },
    ],
  });
});

test("変わらない行は書かない", () => {
  assert.deepEqual(planImageReorder(imgs, [10, 12, 11]), {
    ok: true,
    updates: [
      { id: 12, sortOrder: 2 },
      { id: 11, sortOrder: 4 },
    ],
  });
  assert.deepEqual(planImageReorder(imgs, [10, 11, 12]), { ok: true, updates: [] });
});

test("DBの並びが昇順でなくても、表示順（sortOrder昇順）の枠へ割り当てる", () => {
  const shuffled = [imgs[2], imgs[0], imgs[1]];
  const plan = planImageReorder(shuffled, [11, 10, 12]);
  assert.deepEqual(plan, {
    ok: true,
    updates: [
      { id: 11, sortOrder: 1 },
      { id: 10, sortOrder: 2 },
    ],
  });
});

test("画像の追加・削除と行き違った並びは拒む", () => {
  assert.equal(planImageReorder(imgs, [10, 11]).ok, false);
  assert.equal(planImageReorder(imgs, [10, 11, 12, 13]).ok, false);
  assert.equal(planImageReorder(imgs, [10, 11, 99]).ok, false);
  assert.equal(planImageReorder(imgs, [10, 10, 11]).ok, false);
});

test("moveItem は前へも後ろへも動かし、範囲外は何もしない", () => {
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveItem(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveItem(["a", "b"], 0, 5), ["a", "b"]);
  const src = ["a", "b"];
  moveItem(src, 0, 1);
  assert.deepEqual(src, ["a", "b"]);
});
