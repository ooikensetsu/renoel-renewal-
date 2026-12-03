"use client";

import { useState } from "react";
import { rotateMemberAccessUrl, sendMemberAccessMails } from "@/app/actions/memberAccess";
import { decodeCsvBuffer } from "@/lib/csv";
import { parseRecipientCsv, type RecipientParseResult } from "@/lib/memberRecipients";

type Loaded = { fileName: string; text: string; parsed: RecipientParseResult };

const card = "bg-white rounded-2xl border border-reno-line p-6 space-y-4";
const primaryButton =
  "inline-flex items-center px-5 py-3 rounded-xl text-sm font-bold bg-ink text-white! disabled:opacity-50";
const secondaryButton =
  "inline-flex items-center px-5 py-3 rounded-xl text-sm font-bold border border-ink text-ink bg-white disabled:opacity-50";

export default function MemberAccessPanel({
  initialUrl,
  maxRecipients,
}: {
  initialUrl: string | null;
  maxRecipients: number;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "ng"; text: string } | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [manual, setManual] = useState("");

  const rotate = async () => {
    const warning = url
      ? "特別URLを新しくします。今のURLと、配った端末での閲覧は使えなくなります。よろしいですか。"
      : "特別URLを発行します。よろしいですか。";
    if (!window.confirm(warning)) return;
    setBusy(true);
    const res = await rotateMemberAccessUrl();
    setBusy(false);
    if (res.success) {
      setUrl(res.url);
      setMessage({ tone: "ok", text: "特別URLを新しくしました。続けて一斉送信してください。" });
    } else {
      setMessage({ tone: "ng", text: res.error });
    }
  };

  const copy = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setMessage({ tone: "ok", text: "URLをコピーしました。" });
  };

  const loadFile = async (file: File | undefined) => {
    setMessage(null);
    if (!file) return setLoaded(null);
    const { text } = decodeCsvBuffer(await file.arrayBuffer());
    setLoaded({ fileName: file.name, text, parsed: parseRecipientCsv(text) });
  };

  const send = async (text: string, count: number, done: () => void) => {
    if (!window.confirm(`${count}件へ特別URLを送ります。よろしいですか。`)) return;
    setBusy(true);
    const res = await sendMemberAccessMails(text, count);
    setBusy(false);
    if (res.success) {
      setMessage({ tone: "ok", text: `${res.sent}件に送りました。宛先はサーバーに残していません。` });
      done();
    } else {
      setMessage({ tone: "ng", text: res.error });
    }
  };

  const manualParsed = parseRecipientCsv(manual);
  const csvCount = loaded?.parsed.emails.length ?? 0;

  return (
    <div className="space-y-6">
      {message && (
        <p
          role="status"
          className={`rounded-2xl p-4 text-sm font-bold ${
            message.tone === "ok" ? "bg-teal/5 text-ink border border-teal" : "bg-red-50 text-red-800 border border-red-200"
          }`}
        >
          {message.text}
        </p>
      )}

      <section className={card} aria-labelledby="current-url">
        <h2 id="current-url" className="text-lg font-bold text-ink">今の特別URL</h2>
        {url ? (
          <p className="font-mono text-sm break-all bg-reno-bg rounded-xl p-4">{url}</p>
        ) : (
          <p className="text-sm font-bold text-red-800">
            まだ発行していません。発行するまで、会員限定物件は誰にも見えません。
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          {url && (
            <button type="button" className={secondaryButton} onClick={copy} disabled={busy}>
              URLをコピー
            </button>
          )}
          <button type="button" className={primaryButton} onClick={rotate} disabled={busy}>
            {url ? "URLを新しくする（月1回）" : "URLを発行する"}
          </button>
        </div>
      </section>

      <section className={card} aria-labelledby="bulk-send">
        <h2 id="bulk-send" className="text-lg font-bold text-ink">申し込み者へ一斉送信</h2>
        <p className="text-sm text-reno-mute-dark">
          メールアドレスの列があるCSVを選んでください。列名は問いません。1回{maxRecipients}件まで。
          ファイルの中身はサーバーに保存しません。
        </p>
        <input
          type="file"
          accept=".csv,text/csv,text/plain"
          aria-label="宛先のCSVファイル"
          onChange={(e) => void loadFile(e.target.files?.[0])}
          className="block text-sm"
        />
        {loaded && (
          <div className="space-y-3 text-sm">
            <p className="font-bold text-ink">
              {loaded.fileName}：送信予定 {csvCount}件
              {loaded.parsed.duplicateCount > 0 && `（重複 ${loaded.parsed.duplicateCount}件はまとめました）`}
            </p>
            {loaded.parsed.problems.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-800">
                <p className="font-bold mb-2">送らない行が {loaded.parsed.problems.length}件あります。</p>
                <ul className="space-y-1">
                  {loaded.parsed.problems.slice(0, 20).map((p) => (
                    <li key={p.line}>
                      {p.line}行目：{p.reason}（{p.value}）
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button
              type="button"
              className={primaryButton}
              disabled={busy || !url || csvCount === 0 || csvCount > maxRecipients}
              onClick={() => void send(loaded.text, csvCount, () => setLoaded(null))}
            >
              {csvCount}件に送信する
            </button>
          </div>
        )}
      </section>

      <section className={card} aria-labelledby="single-send">
        <h2 id="single-send" className="text-lg font-bold text-ink">月の途中の申し込み者へ送る</h2>
        <label className="block text-sm font-bold text-ink" htmlFor="manual-recipients">
          メールアドレス（1行に1件）
        </label>
        <textarea
          id="manual-recipients"
          rows={3}
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          className="w-full rounded-xl border border-reno-line p-3 text-sm"
        />
        {manualParsed.problems.length > 0 && (
          <p className="text-sm font-bold text-red-800">
            {manualParsed.problems.map((p) => `${p.line}行目：${p.reason}`).join("／")}
          </p>
        )}
        <button
          type="button"
          className={primaryButton}
          disabled={busy || !url || manualParsed.emails.length === 0 || manualParsed.problems.length > 0}
          onClick={() => void send(manual, manualParsed.emails.length, () => setManual(""))}
        >
          {manualParsed.emails.length}件に送信する
        </button>
      </section>
    </div>
  );
}
