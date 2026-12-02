/**
 * 物件画像の並べ替え（2026-11-09）。
 *
 * 並べ替えでは sortOrder の「値の集まり」を変えず、どの画像がどの値を持つかだけを入れ替える。
 * 例：sortOrder が 1・2・4 の3枚を並べ替えても、使う値は 1・2・4 のまま。
 * 1から振り直さない理由：
 * - 一括登録スクリプトは「物件ID:sortOrder」が埋まっている枚を飛ばす。値が詰まると空いた番号へ再登録が走る。
 * - 詳細画面の追加は「最大値＋1」で採番する。集まりが同じなら採番も今までどおり。
 */

export type OrderedImage = { id: number; sortOrder: number };

export type ReorderPlan =
  | { ok: true; updates: OrderedImage[] }
  | { ok: false; reason: string };

/**
 * 画面から届いた並び（画像IDの配列）を、DBへ書く sortOrder の変更に直す。
 * 変わる行だけを返す。画像の追加・削除と行き違った並びは受け付けない。
 */
export function planImageReorder(current: OrderedImage[], requestedIds: number[]): ReorderPlan {
  const currentIds = new Set(current.map((img) => img.id));
  const requested = new Set(requestedIds);
  if (requested.size !== requestedIds.length) {
    return { ok: false, reason: "同じ画像が2回含まれています。" };
  }
  if (requested.size !== currentIds.size || requestedIds.some((id) => !currentIds.has(id))) {
    return {
      ok: false,
      reason: "画像が追加・削除されたため並べ替えられませんでした。画面を読み込み直してください。",
    };
  }

  const slots = current.map((img) => img.sortOrder).sort((a, b) => a - b);
  const before = new Map(current.map((img) => [img.id, img.sortOrder]));
  const updates: OrderedImage[] = [];
  requestedIds.forEach((id, i) => {
    if (before.get(id) !== slots[i]) updates.push({ id, sortOrder: slots[i] });
  });
  return { ok: true, updates };
}

/** 配列の from 番目を to 番目へ動かした新しい配列を返す（元の配列は変えない）。 */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
