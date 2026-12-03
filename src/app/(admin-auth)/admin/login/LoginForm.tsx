"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";

/** ログインIDとパスワードの入力。失敗の理由（IDが無い・パスワード違い・ロック中）は区別して見せない */
export default function LoginForm({ callbackUrl }: { callbackUrl: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(e.currentTarget);
    const res = await signIn("credentials", {
      loginId: String(form.get("loginId") ?? ""),
      password: String(form.get("password") ?? ""),
      redirect: false,
    });
    setBusy(false);
    if (res?.ok && !res.error) {
      window.location.href = callbackUrl;
      return;
    }
    setError("ログインIDかパスワードが違います。続けて間違えると、しばらくログインできなくなります。");
  };

  const field = "w-full rounded-xl border border-reno-line px-4 py-3 text-base";
  return (
    <form onSubmit={submit} className="space-y-4">
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm font-bold text-red-800">
          {error}
        </p>
      )}
      <div className="space-y-1">
        <label htmlFor="loginId" className="block text-sm font-bold text-ink">ログインID</label>
        <input id="loginId" name="loginId" autoComplete="username" required className={field} />
      </div>
      <div className="space-y-1">
        <label htmlFor="password" className="block text-sm font-bold text-ink">パスワード</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className={field} />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-xl bg-ink text-white! font-bold py-3 disabled:opacity-50"
      >
        {busy ? "確認しています…" : "ログイン"}
      </button>
    </form>
  );
}
