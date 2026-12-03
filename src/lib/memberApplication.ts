/**
 * 会員限定物件の申し込みフォームの入力チェック（2026-12-03 会員登録を置き換え）。
 * 申し込み内容は担当者へのメールにだけ載せ、DBには保存しない。
 * DBに触らない純関数にして、memberApplication.test.ts で固定している（D-06）。
 */

/** S-08：外部から受け取る値の長さの上限 */
export const APPLICATION_LIMITS = {
  name: 50,
  kana: 50,
  email: 254,
  tel: 30,
  choice: 40,
  choices: 20,
} as const;

/** FormData から値を読む口。テストでは配列で代用する */
export type FormReader = {
  get(name: string): string;
  getAll(name: string): string[];
};

/** FormData を FormReader に包む。ファイルなど文字列以外は空として扱う */
export function readForm(formData: FormData): FormReader {
  const text = (value: FormDataEntryValue | null) => (typeof value === "string" ? value.trim() : "");
  return {
    get: (name) => text(formData.get(name)),
    getAll: (name) => formData.getAll(name).map(text).filter((v) => v !== ""),
  };
}

export type MemberApplication = {
  name: string;
  email: string;
  /** メールに載せる「項目名・値」の並び（申し込み画面の確認欄と同じ順） */
  rows: [label: string, value: string][];
};

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= APPLICATION_LIMITS.email;
}

function joinOrDefault(values: string[], fallback: string): string {
  return values.length > 0 ? values.join("、") : fallback;
}

/** 申し込みフォームの値を読み、送れる形かを確かめる。エラー文は利用者にそのまま出す */
export function parseMemberApplication(
  form: FormReader
): { ok: true; value: MemberApplication } | { ok: false; error: string } {
  const lastName = form.get("lastName");
  const firstName = form.get("firstName");
  const email = form.get("email1");
  const emailConfirm = form.get("email2");

  if (!lastName || !firstName || !email) {
    return { ok: false, error: "お名前とメールアドレスは必須です" };
  }
  if (!isValidEmail(email)) {
    return { ok: false, error: "メールアドレスの形式が正しくありません" };
  }
  if (email !== emailConfirm) {
    return { ok: false, error: "確認用のメールアドレスが一致しません" };
  }
  if (form.get("agree") !== "1") {
    return { ok: false, error: "個人情報の取扱いへの同意が必要です" };
  }

  const name = `${lastName} ${firstName}`;
  const kana = [form.get("kanaSei"), form.get("kanaMei")].filter(Boolean).join(" ");
  const singles = ["contact", "wantPmin", "wantPmax", "wantTiming"].map((key) => form.get(key));
  const multiKeys = ["notify", "wantType", "wantCity", "wantMadori", "wantCond"] as const;
  const multis = Object.fromEntries(multiKeys.map((key) => [key, form.getAll(key)])) as Record<
    (typeof multiKeys)[number],
    string[]
  >;

  const tooLong =
    name.length > APPLICATION_LIMITS.name ||
    kana.length > APPLICATION_LIMITS.kana ||
    form.get("tel").length > APPLICATION_LIMITS.tel ||
    singles.some((v) => v.length > APPLICATION_LIMITS.choice) ||
    Object.values(multis).some(
      (list) => list.length > APPLICATION_LIMITS.choices || list.some((v) => v.length > APPLICATION_LIMITS.choice)
    );
  if (tooLong) {
    return { ok: false, error: "入力された文字数が上限を超えています" };
  }

  const [contact, pmin, pmax, timing] = singles;
  const price = pmin || pmax ? `${pmin || "下限なし"} 〜 ${pmax || "上限なし"}` : "指定なし";
  const rows: [string, string][] = [
    ["お名前", name],
    ["フリガナ", kana || "未記入"],
    ["メールアドレス", email],
    ["電話番号", form.get("tel") || "未記入"],
    ["ご希望の連絡方法", contact || "指定なし"],
    ["お知らせメール", joinOrDefault(multis.notify, "受け取らない")],
    ["物件種別", joinOrDefault(multis.wantType, "指定なし")],
    ["エリア", joinOrDefault(multis.wantCity, "指定なし")],
    ["価格帯", price],
    ["間取り", joinOrDefault(multis.wantMadori, "指定なし")],
    ["こだわり条件", joinOrDefault(multis.wantCond, "指定なし")],
    ["ご希望の時期", timing || "指定なし"],
  ];
  return { ok: true, value: { name, email, rows } };
}
