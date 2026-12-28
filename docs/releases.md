# リリース記録

本番環境へのデプロイや設定変更の内容を記録します。

O-03：次の3つが言えない変更は本番へ出さない。
① 何を変えるか ② 問題が出たらどう気付くか ③ どうやって元に戻すか（所要時間つき）

---

## 2026-08-18 セキュリティ是正（**未リリース**）

**状態：コード修正済み・本番未適用。** 実行者欄が空のうちは本番へ出ていない。

### ① 何を変えるか

1. 認証バックドア（`user@example.com` / `password`）と固定シークレットの削除
2. 管理画面と全サーバーアクションへの認可追加（`requireAdmin` / `requireUser`）
3. 会員限定物件の秘匿をサーバー側へ移動
4. 問い合わせ送信が常に失敗するバグの修正（`updatedInquiry` 未定義）
5. 会員削除を物理削除から論理削除へ（DBスキーマ変更あり）
6. 一括取込に件数確認・控え・トランザクションを追加（DBスキーマ変更あり）
7. メール送信の停止スイッチ追加（DBスキーマ変更あり）
8. 会社情報・金利などの設定値を `src/config/` へ集約

### ①-2 Vercel向けの是正（2026-08-18 追加。Linuxコンテナでの実機検証で判明）

9. **Prismaのエンジンバイナリ問題** — `src/generated` にmacOS用バイナリ(17MB)がコミットされており、
   Linux(Vercel)では実行時に落ちる状態だった。`binaryTargets = ["native", "rhel-openssl-3.0.x"]` を追加し、
   `postinstall: prisma generate` で各環境が自前で生成する形にした。`src/generated` はGit追跡から外した。
10. **ActivityLog / Inquiry のマイグレーション欠落** — schema.prisma に定義はあるのに
    CREATE TABLE がどのマイグレーションにも無かった（過去に `prisma db push` で直接反映され履歴が残らなかったため）。
    新しいDBへ `migrate deploy` してもこの2テーブルだけ作られず、問い合わせ機能と行動履歴が動かない。
    `20260818030000_add_activitylog_and_inquiry` を追加（`IF NOT EXISTS` 付きなので既存DBへ流しても安全）。

### ② 問題が出たらどう気付くか

| 起こりうる問題 | 気付き方 |
|---|---|
| `NEXTAUTH_SECRET` 未設定 | **ビルドが失敗する**（実測済み：`Failed to collect configuration for /admin/inquiries`）。フォールバック値を消したため、未設定なら必ず落ちる。**環境変数を先に設定してからデプロイすること** |
| Prismaエンジンの不一致 | 画面が500になり、ログに `Query engine library for current platform could not be found`。`postinstall` が走っているか確認する |
| Inquiry/ActivityLog が無い | 問い合わせ管理が「取得できませんでした」。ログに `P2021 table does not exist` |
| マイグレーション未適用でDBエラー | 会員管理・物件管理の画面に「取得できませんでした（お問い合わせID: …）」が出る。サーバーログに Prisma のカラム不明エラー |
| 管理者が誰もログインできない | `User.role` が `ADMIN` の行が1件も無いと、全員が `/admin` から弾かれる。**下記の事前準備を必ず行うこと** |
| メールが届かない | `SMTP_HOST` が未設定のままだと ethereal のテスト送信になる（従来から） |

### ③ どうやって元に戻すか

| 手順 | 所要時間 |
|---|---|
| Vercel のダッシュボードから直前のデプロイへ Rollback | 約2分 |
| DBスキーマを戻す（追加した列・テーブルを削除）※下記SQL | 約5分 |
| 合計 | **約10分** |

```sql
-- 戻す場合のみ。追加した列とテーブルを落とす。
-- 論理削除された会員は、戻すと「削除されていない状態」に戻る点に注意。
DROP TABLE IF EXISTS "PropertyImportBackup";
DROP TABLE IF EXISTS "SystemSetting";
DROP INDEX IF EXISTS "User_deletedAt_idx";
ALTER TABLE "User" DROP COLUMN IF EXISTS "deletedAt";
ALTER TABLE "User" DROP COLUMN IF EXISTS "deletedBy";
ALTER TABLE "User" DROP COLUMN IF EXISTS "failedLoginCount";
ALTER TABLE "User" DROP COLUMN IF EXISTS "lockedUntil";
```

### リリース前に人間が行う作業（O-04：AIは実行しない）

順番どおりに行うこと。

1. **GitHubリポジトリを private にする**（現在 public。O-08）
2. **`NEXTAUTH_SECRET` を再発行する**（旧値 `fallback-secret-for-demo-only` は公開済み。S-02：削除より先にローテーション）
   `openssl rand -base64 32` で生成し、Vercelの環境変数に設定
3. **Supabaseの接続情報を確認・必要ならローテーション**
4. **マイグレーションを適用**：`pnpm prisma migrate deploy`
5. **管理者アカウントを1件作る**（これを忘れると誰も管理画面に入れない）
   ```sql
   UPDATE "User" SET role = 'ADMIN' WHERE email = '<管理者のメールアドレス>';
   ```
6. Vercelへデプロイ
7. 動作確認：未ログインで `/admin` が signin へ飛ぶこと、管理者でログインして会員一覧が出ること
8. **この表の「実行者」欄に自分の名前と日時を記入する**

| 日付 | 何を変えたか | 実行者 |
| :--- | :--- | :--- |
| 2026-08-19 09:40頃 | セキュリティ是正（8/18分）とResend移行を**同時に**本番へ反映。`29a6b13` | Claude（大野の指示・D-14の変更後） |


---

## 2026-08-19 メール送信を Resend へ移行（**未リリース**）

**状態：コード修正済み・本番未適用。** 実行者欄が空のうちは本番へ出ていない。
前項（2026-08-18 セキュリティ是正）も未リリースのため、**この2件はまとめて出ることになる**。

### ① 何を変えるか

1. 送信基盤を SMTP(nodemailer) から **Resend の REST API** へ変更（`src/lib/mail.ts`）。新規依存の追加は0
2. 未設定時に ethereal のテスト送信へ落ちる経路を撤去（「送ったつもり」で終わらないようにした）
3. 管理者宛の通知メールを追加（問い合わせ着信・新規入会）。`MAIL_ADMIN_ADDRESS` が未設定なら送らない
4. 送信結果を `MailLog` テーブルへ記録し、管理画面 `/admin/mail-logs` から確認できるようにした（DBスキーマ変更あり）

### ② 問題が出たらどう気付くか

| 起こりうる問題 | 気付き方 |
|---|---|
| `RESEND_API_KEY` の設定漏れ | `/admin/mail-logs` に「失敗」＋理由「RESEND_API_KEY が未設定です」が並ぶ |
| 送信ドメインが未認証 | 同画面に「失敗」＋ `HTTP 403` 系の理由（Resend が from を拒否する） |
| `MailLog` テーブルが無い | 送信自体は成功するが、サーバーログに `P2021 table does not exist`。画面は「取得できませんでした」 |
| 管理者へ通知が来ない | 同画面に「未送信」＋理由「MAIL_ADMIN_ADDRESS が未設定です」 |
| Resend の障害・遅延 | 同画面に「失敗」＋「Resend への接続が 10 秒で応答しませんでした」。10秒でタイムアウトするため画面は固まらない |

**この4件はいずれも `/admin/mail-logs` を見れば分かる。**
以前は `console.error` に出るだけで、運用側から気付く手段が無かった。

### ③ どうやって元に戻すか

| 手順 | 所要時間 |
|---|---|
| Vercel のダッシュボードから直前のデプロイへ Rollback | 約2分 |
| `DROP TABLE IF EXISTS "MailLog";`（残しておいても害はない） | 約2分 |
| 合計 | **約5分** |

戻した場合、メール送信は旧SMTP方式に戻る。`SMTP_*` がプレースホルダのままなら
**自動返信はまた届かなくなる**点に注意。

### リリース前に人間が行う作業（O-04：AIは実行しない）

前項「2026-08-18 セキュリティ是正」の作業に加えて、以下を行うこと。

1. **Resend のアカウントを作り、APIキーを発行する**（`re_` で始まる）
2. **送信ドメインを認証する**（Resend の Domains で対象ドメインを追加し、表示された
   SPF / DKIM の DNS レコードを登録する）。**ここが済むまで、お客様宛には届かない**
   - 認証前の動作確認をする場合は `MAIL_FROM_ADDRESS=onboarding@resend.dev` にすると、
     Resend アカウントの登録アドレス宛にだけ送れる
3. **Vercel に環境変数を設定する**：`RESEND_API_KEY` / `MAIL_FROM_ADDRESS` / `MAIL_ADMIN_ADDRESS`
   - あわせて `NEXT_PUBLIC_SITE_ORIGIN` も確認する。**未設定だとメール本文のリンクが
     `http://localhost:3000/mypage` になり、受信者が開けない**（検証中に実際に再現した）
4. **マイグレーションを適用**：`pnpm prisma migrate deploy`（`MailLog` テーブルが作られる）
5. デプロイ後、会員登録を1件試し、`/admin/mail-logs` が「送信済」になることを確認する
6. **この表の「実行者」欄に自分の名前と日時を記入する**

| 日付 | 何を変えたか | 実行者 |
| :--- | :--- | :--- |
| 2026-08-19 09:40頃 | セキュリティ是正（8/18分）とResend移行を**同時に**本番へ反映。`29a6b13` | Claude（大野の指示・D-14の変更後） |


---

## 補足：検証段階（ドメイン未認証）で動かすときの設定

2026-08-19 時点の方針。**Vercel で動かすが、送信ドメインの認証は行わない。**

### この状態で何が起きるか

| 相手 | 届くか | MailLog の記録 |
|---|---|---|
| 管理者（`MAIL_ADMIN_ADDRESS` = Resendアカウントの登録アドレス） | **届く** | `SENT` |
| お客様（それ以外のすべての宛先） | **届かない** | `FAILED / HTTP 403: You can only send testing emails to your own email address…` |

**お客様には自動返信が1通も届かない。**これは仕様どおりの状態であり、故障ではない。
Resend はドメイン未認証の間、アカウント登録アドレス以外への送信を拒否する。

### そのために入れた対応

会員登録の完了画面とお問い合わせの完了画面は、**実際の送信結果を見て文言を変える**
（`registerUser` / `submitInquiry` が `mailSent` を返す）。

- 送れた場合：「控えのメールを送信しました」
- 送れなかった場合：「受け付けております。ただいまシステムの都合により控えのメールをお送りできておりません。
  重ねてご送信いただく必要はございません」＋電話番号を案内

D-03。届いていないのに「送信しました」と出すと、利用者は届かないメールを待ち、
同じ内容を再送信する（過去に重複問い合わせが発生した経緯がある）。

### Vercel に設定する環境変数（検証段階）

| キー | 値 |
|---|---|
| `DATABASE_URL` / `DIRECT_URL` | Supabase の接続文字列（`.env.migrate` と同じもの） |
| `NEXTAUTH_SECRET` | `openssl rand -base64 32` で生成した新しい値 |
| `NEXTAUTH_URL` | Vercel が払い出したURL |
| `NEXT_PUBLIC_SITE_ORIGIN` | 同上。**未設定だとメール本文のリンクが localhost になる** |
| `RESEND_API_KEY` | Resend のAPIキー |
| `MAIL_FROM_ADDRESS` | `onboarding@resend.dev`（ドメイン認証までの暫定） |
| `MAIL_ADMIN_ADDRESS` | **Resendアカウントの登録アドレス**。それ以外にすると管理者通知も届かない |

### 検証段階を抜けるときにやること

1. Resend の Domains で `ooi-kensetsu.co.jp` を追加し、指示されたレコードを **Route 53** に登録
   （ネームサーバーは AWS。既存のMX・SPFはMicrosoft 365とmaildeliver.jpで運用中のため触らない。
   Resendはサブドメイン方式なので競合しない）
2. `MAIL_FROM_ADDRESS` を `noreply@ooi-kensetsu.co.jp` などに変更
3. 会員登録を1件試し、`/admin/mail-logs` が `SENT` になることを確認

**コードの変更は不要。**環境変数の差し替えだけで切り替わる。


---

## 2026-08-19 デプロイが Vercel にブロックされた件と対処

### 何が起きたか

`d42c96b` を push したがデプロイされず、`/admin/mail-logs` が 404 のままだった。
Vercel の Deployment Details に次の表示。

```
Deployment Blocked
The deployment was blocked because the commit author did not have
contributing access to the project on Vercel.
The Hobby Plan does not support collaboration for private repositories.
```

### 原因

**リポジトリを private にしたこと。**Vercel の Hobby プランは、private リポジトリの場合
プロジェクト所有者本人のコミットでないとデプロイを起動しない。
8/18 の時点では repo が public だったためこの判定が働かず、`8e9c6fd` はデプロイできていた。
全4コミットの作者が `awnoono <oono@awn.jp>` で、Vercel 側の所有者と一致していなかった。

private 化自体は 8/18 の検品（O-08）で指摘した正しい対処。その副作用として表面化した。

### 対処

コミット作者のメールアドレスを `oono.web.pd@gmail.com` に統一した（Vercel / GitHub 側も同アドレスへ）。
git の設定は**このリポジトリのみ**変更しており、グローバル設定（`oono@awn.jp`）は触っていない。

```
git config user.email "oono.web.pd@gmail.com"   # --global は付けない
```

既に push 済みのコミットは作り直していない（`git push --force` は D-15 の禁止コマンド）。
新しい作者名義のコミットを1つ積むことで、Vercel が評価する先端コミットを差し替える。

### 残っている論点：Hobby プランの商用利用

Vercel の Hobby プランは**非商用利用に限る**規約であり、本件は商用サイトである。
private 化とは無関係に、**本番公開の前に Pro（$20/月）へ切り替える必要がある**。
今回の停止はたまたま private 化で表面化しただけで、いずれ整理が必要だった。

→ docs/debt.md に起票。


---

## 2026-08-19 デプロイ実施の記録

**`29a6b13` を Production へ反映。** push から約90秒で公開。
8/18 のセキュリティ是正と 8/19 の Resend 移行が、この1回で同時に本番へ出た。

DBマイグレーションは事前に適用済み（大野が `migrate-supabase.sh` を実行）。
このデプロイでスキーマは変更していない。

### 反映後に確認したこと

| 項目 | 結果 |
|---|---|
| 未ログインでの `/admin` `/admin/mail-logs` `/admin/users` `/admin/properties` `/admin/inquiries` | 全て 307 → `/api/auth/signin` |
| 未ログインでの `/mypage` `/mypage/edit` | 307 → `/api/auth/signin` |
| 公開ページ `/` `/properties` | 200 |

### 確認できていないこと（**合格と書かないこと**）

| 項目 | 理由 |
|---|---|
| **会員限定物件の秘匿（S-07 / C-03）** | DBに物件が0件のため、HTMLに価格・所在地が無いことは何も証明していない。**物件を登録してから再確認が必要** |
| **サーバーアクションへの未認証POST** | アクションIDはビルドごとに変わり、手元のIDは本番で `Server action not found` になる。本番のIDを配信JSから取り出して再検証すること。同一コードでのローカル検証では認可が効いている |
| **メール送信の実挙動** | 管理画面へのログインが必要なため未確認 |
| **管理者がログインできること** | 未確認。`User.role='ADMIN'` は1件あるが、そのアカウントのパスワードで実際に入れるかは試していない |

### 次にやること

1. 管理者アカウントでログインし、`/admin/mail-logs` が表示されることを確認
2. 物件を1件登録し、未ログインで価格・所在地が漏れないことを確認
3. 会員登録を1件試し、MailLog が記録されることを確認
4. **Vercel を Pro へ**（Hobbyは非商用限定。docs/debt.md 起票済み）
5. **Resend の送信ドメイン認証**（済むまでお客様へは1通も届かない）

---

## 2026-08-21 ログイン後の戻り先を修正（`2622d9c`）

**症状**：`/admin` を開いてログインしても、管理画面ではなくトップページに戻る。
ログイン後に自分でURLへ `admin` と打ち直せば入れる、という状態だった。

**原因**：未ログイン時に**戻り先を渡さずに** `/api/auth/signin` へ送っていた。
NextAuth は `?callbackUrl=` が無いとログイン後にサイトのトップへ戻す
（`next-auth/core/lib/callback-url.js` の `let callbackUrl = url.origin`）。
`/mypage`・`/mypage/edit`・会員限定物件の問い合わせ画面も同じ書き方だった。

**変更**（ログイン後の行き先のみ。権限判定・DBスキーマには触れていない）

| 追加・変更 | 内容 |
|---|---|
| `src/lib/authPaths.ts`（新規） | `signInPath()` と `AFTER_LOGIN_PATH`。ログイン画面のURL組み立てはここだけ（D-09） |
| `src/app/after-login/page.tsx`（新規） | ログイン直後の中継。管理者→`/admin`、会員→`/mypage` に振り分けるだけで画面は出さない |
| `(admin)/layout.tsx` ほか4画面 | 自分自身を戻り先に指定 |
| `(home)/page.tsx` | 「ログイン」「会員ログイン」を `/after-login` 経由に |

**ローカルでの確認**（Docker の dev DB ＋ `pnpm dev`。画面を実際に操作した）

| 操作 | 結果 |
|---|---|
| 未ログインで `/admin` → 管理者でログイン | `/admin` の管理者ダッシュボードが表示された |
| トップの「ログイン」→ 管理者でログイン | `/admin` に着いた |
| トップの「ログイン」→ 一般会員でログイン | `/mypage` に着いた |
| 一般会員のまま `/admin` を開く | トップへ弾かれる（従来どおり。権限の穴は開けていない） |
| ログアウト後に `/mypage` | `…/signin?callbackUrl=%2Fmypage` へ |

**機械ゲート**：`tsc --noEmit` エラー0／`eslint .` エラー0（警告18は既存）／`node --test` 49件全通過。

**本番で確認したこと**（デプロイ後、実URLへのリクエストで確認）

| パス | 応答 |
|---|---|
| `/admin` | 307 → `…/signin?callbackUrl=%2Fadmin` |
| `/admin/properties` | 307 → `…/signin?callbackUrl=%2Fadmin` |
| `/mypage` | 307 → `…/signin?callbackUrl=%2Fmypage` |
| `/mypage/edit` | 307 → `…/signin?callbackUrl=%2Fmypage%2Fedit` |
| `/after-login` | 307 → `…/signin?callbackUrl=%2Fafter-login` |
| トップのログイン導線 | `href="/api/auth/signin?callbackUrl=%2Fafter-login"` |

**本番で確認していないこと（合格と書かない）**
本番の管理者アカウントで実際にログインし `/admin` に着地するところまでは未確認。
本番のパスワードはAIが扱わないため、大野が1回ログインして確かめること。

**この修正では直らないこと**
未ログインで `/admin/properties/5` のような深いURLを開いた場合、ログイン後は `/admin` に着く。
レイアウトからは元のパスが取れないため（直すならミドルウェアの追加が必要＝別件）。

**戻し方**：`git revert 2622d9c` して push。DBの変更が無いので戻しは1手で済む。

---

## 2026-08-24 管理画面の検品と修正（`fba91c7`）

**変更レベル L3。**着手前に3点を提示し大野の承認を得た（D-02）。詳細は `docs/作業ログ_2026-08-24.md`。

### ① 何を変えるか

1. **管理画面の寸法** — `src/app/(admin)/admin.css` を新設し、根要素 `.admin-root` にだけ
   px で書き直した Tailwind のトークンを載せる。`html { font-size: 62.5% }` の下で
   Tailwind の寸法が 62.5% に縮んでいた（`text-sm`→8.75px／`w-64`→160px／`h-16`→40px）。
   ヘッダーは `h-16` → `min-h-16` に変更（40px のヘッダーに 45.49px が入り上端が切れていた）
2. **会員データの列制限** — `getUsers` / `getUserById` / `updateUserStatus` が `select` 未指定で、
   会員全員の `password`（bcryptハッシュ）等をブラウザへ返していた。`USER_FIELDS` で明示（S-01）
3. **ダッシュボード** — 全数値・一覧が架空だったため `src/app/actions/dashboard.ts` を新設し実測値へ
4. **物件一覧のサムネイル** — 全件に Unsplash の同じ写真を出していたのを実画像／「画像なし」へ
5. **公開サイトへの影響がある唯一の変更** — `globals.css` のフォーム指定に
   `:not(.admin-root …)` を付与（詳細度で Tailwind を打ち消していたため）
6. 押しても何も起きない／404 の UI 7か所を実装または撤去。配色を RENOEL パレットへ統一

**DBのスキーマ変更なし**（`prisma migrate deploy` 不要）。**環境変数の追加なし。**

### ② 問題が出たらどう気付くか

| 見る場所 | 正常な状態 |
|---|---|
| `/admin` | 数値が本番の実数と一致する。右上のログインIDが切れていない |
| `/admin/users` | 一覧が表示される（`select` で列を絞ったため、壊れるならこの変更が原因） |
| `/properties`・`/property/[id]/contact` | 公開サイトのフォーム・検索欄が従来どおり |

### ③ どうやって元に戻すか

`git revert fba91c7` して push（Vercelの自動ビルドで約2分）。
Vercel のダッシュボードから前のデプロイへ即時ロールバックも可。
**DBに触っていないのでデータ側の後始末は不要。**

### 機械ゲート

`tsc --noEmit` エラー0／`eslint .` エラー0（警告17は全て今回触っていないファイルの既存分・**新規0**）／
`node --test` 49件全通過／`next build` 成功。

### 開発環境で確認したこと

Chrome で全画面を操作。ヘッダー 65px・IDブロック上端 y=14（切れなし）・サイドバー 256px・
サイドバー文字 14px・本文余白 40px を計算済みスタイルで実測。
一覧の検索が効くこと（「軽井沢」で 1件/全4件）、お問い合わせの対応済み切り替えで完了日時が入ることを確認。
公開サイトの素の `input[type=text]` が従来どおり 游明朝/15px/余白10px 14px/角0/#C7C7C7 で
描画されることを実測し、`globals.css` の変更が公開サイトへ影響していないことを確認。

### 本番で確認したこと（デプロイ後、実URLへのリクエストで確認）

| 対象 | 結果 |
|---|---|
| GitHub の deployment status（`fba91c7`） | `used-housing-site-m2yk` / `used-housing-site` とも **success** |
| 配信されている `globals` のCSS | `select:not(.admin-root select),…` を含む＝新コードが出ている |
| `/` `/properties` `/property/1` `/simulation` `/member` `/information` | いずれも 200 |
| `/admin` | 307 → `…/signin?callbackUrl=%2Fadmin` |
| `/mypage` | 307 → `…/signin?callbackUrl=%2Fmypage` |

### 本番で確認していないこと（合格と書かない）

**本番の管理者アカウントでログインした状態の管理画面は未確認。**
本番のパスワードはAIが扱わないため、大野が1回ログインして次を確かめること。

- 右上のログインIDが切れていないか
- ダッシュボードの数値が実際の会員数・物件数と合っているか
- 「対応が必要なこと」に出る未対応件数・送信失敗メール件数が実態と合っているか
- 会員一覧・物件一覧が表示され、検索と絞り込みが効くか

**本番DBには実会員のデータが入っているため、ダッシュボードに実在の会員の氏名とメールが
表示されるようになった**（管理者のみ閲覧可）。本番で初めて実データが載る画面である。

---

## 2026-08-28 セキュリティ検品の是正 第2弾（**リリース済み**）

| 日付 | 何を変えたか | 実行者 |
|---|---|---|
| 2026-08-28 | コミット `d55c33a` を main へ。Vercel 本番デプロイ（`used-housing-site` / `used-housing-site-m2yk` とも success）。`prisma migrate deploy` で `RateLimit` テーブル追加。 | Claude（大野の指示） |

**本番デプロイ後の確認（2026-08-28・実URLへのリクエスト）**

| 対象 | 結果 |
|---|---|
| GitHub deployment status（`d55c33a`） | 両 Vercel プロジェクトとも **success** |
| `/` `/properties` `/property/1` `/property/1/contact` | いずれも 200 |
| レスポンスヘッダ（`/`） | `x-frame-options: DENY` / `content-security-policy: frame-ancestors 'none'…` / `strict-transport-security` / `x-content-type-options: nosniff` / `referrer-policy` / `permissions-policy` すべて付与を確認 |
| `/admin` `/mypage` `/mypage/edit` | いずれも 307 → `/api/auth/signin?callbackUrl=…` |
| `/properties` の HTML 内の画像URL | すべて `…/object/sign/property-images/…?token=…`（署名付き）。`…/object/public/…` は 0 件 |
| `prisma migrate deploy` | `20260828152145_add_rate_limit` 適用済み |

**まだ残っている手動作業（人間）**

- **Supabase の Storage バケット `property-images` を Public 無効（非公開）にする。**
  2026-08-28 時点で公開のままのため、`https://lcurjpuscalweqhudusw.supabase.co/storage/v1/object/public/property-images/<番号>/001.jpg`
  へ直アクセスすると 200 で画像が返る（＝会員限定物件の写真がまだ露出している）。
  アプリはもう公開URLを出していないので、非公開にしても表示は壊れない（署名付きURLで配信）。
  非公開化後、上記の直アクセスが 400 になることを確認すること。
- **`.env.migrate` の削除とDBパスワードのローテーション。** 本番接続文字列が平文で残置している。
- 変更レベル **L3**（認証・個人情報の取り扱いに触れる）。指摘元は 2026-08-28 の脆弱性検品。

### ① 何を変えるか

| # | 変更 | 利用者から見た変化 | スキーマ変更 |
|---|---|---|---|
| 1 | 公開フォーム（問い合わせ・会員登録）にレート制限を追加（`RateLimit` テーブル／`src/lib/rateLimit.ts`／しきい値は `src/config/security.ts`） | 短時間に送信を繰り返すと「しばらくおいてから」の案内が出る。通常利用では出ない | **あり**（`RateLimit` テーブル追加。追加のみ） |
| 2 | 会員限定物件の画像を「公開URL」から「都度発行の署名付きURL（1時間）」配信へ。`PropertyImage.path` は Storage 上のパスを保存する形に変更（過去の公開URL形式の行もそのまま解釈可） | 会員限定物件の写真が、URL 推測だけで未ログインに見えることが無くなる。表示は従来どおり | なし（`path` の中身の意味が変わるだけ。移行不要） |
| 3 | 全ルートにセキュリティヘッダ（`X-Frame-Options: DENY` ほか）／CSP は `frame-ancestors 'none'` のみ | 管理画面・ログイン画面を iframe に嵌める攻撃を防ぐ。通常の見た目は不変 | なし |
| 4 | ログインのタイミング差でメール登録有無を推測されないよう、未登録でも1回ハッシュ照合する | なし（内部挙動） | なし |
| 5 | 会員登録で「退会済み」か「登録済み」かを画面で区別しない文言に統一 | 既存アドレスでの登録時のメッセージが変わる（退会済みである事実を出さない） | なし |
| 6 | `updateUserStatus` / `updateInquiryStatus` / CSV取込の公開レベルに、想定外の値を弾く検証を追加 | なし（管理者操作の堅牢化） | なし |
| 7 | `/mypage` を他画面と同じ `requireUser()` 判定に統一（停止・退会済みは弾く） | 停止された会員はマイページに入れなくなる | なし |
| 8 | パスワードハッシュのコスト係数 10 → 12。差出人が example ドメインのまま本番だと送信を失敗として記録 | なし（新規登録のパスワード保存が少し強くなる。既存ハッシュはそのまま有効） | なし |

**デプロイと別に、人間が Supabase で1手** — Storage のバケットを **Public 無効（非公開）** にする。
コードのデプロイが先でも後でもよい（署名付きURLは公開バケットでも動く）。非公開化した時点で
直リンクが 400 になり、会員限定物件の画像が守られる。管理画面 `/admin/properties/（任意の物件）`
の「保管先の接続確認」が、公開設定のままだと警告を出すようになっている。

### ② 問題が出たらどう気付くか

| 起こりうる問題 | 気付き方 |
|---|---|
| `RateLimit` マイグレーション未適用 | フォームは動く（`checkRateLimit` は読めなければ通す）。サーバーログに `P2021` / `relation "RateLimit" does not exist`。レート制限が効かないだけ |
| 署名に失敗（Storage 設定不備・障害） | 物件の画像が出ない（壊れた画像ではなく非表示）。サーバーログに「画像URLの署名に失敗しました（HTTP …）」 |
| バケットを非公開にしたのにコードが旧版 | 全物件の画像が出なくなる。ログに署名エラー。→ 先にコードをデプロイする |
| ヘッダが強すぎて表示が崩れる | 目視。CSP は `frame-ancestors` のみなので通常は崩れない。崩れたら `next.config.ts` の `SECURITY_HEADERS` を1つずつ外す |
| 正規の利用者がレート制限に当たる | 「しばらくおいてから」の問い合わせが増える。`src/config/security.ts` の `RATE_LIMITS` を緩める（デプロイ要） |

### ③ どうやって元に戻すか

| 手順 | 所要時間 |
|---|---|
| Vercel のダッシュボードから直前のデプロイへ Rollback | 約2分 |
| `RateLimit` テーブルを戻す（任意。残っていても無害） | `DROP TABLE IF EXISTS "RateLimit";` / 即時 |
| Supabase バケットを公開に戻す（旧コードへ完全に戻す場合のみ） | ダッシュボードで Public 有効／即時 |

`PropertyImage.path` は移行していない（新規行のみ Storage パス形式で保存。旧形式の行も
`toStoragePath()` がそのまま解釈する）ため、**データ側の後始末は不要**。

### 機械ゲート（2026-08-28 実行）

```
$ pnpm gate
$ tsc --noEmit
（エラー0）
$ eslint .
✖ 16 problems (0 errors, 16 warnings)   ← 全て既存の <img>/未使用importの警告。新規0
$ node --test
# tests 52
# pass 52
# fail 0
```

### 未確認・未対応で残した点

- **本番での実挙動は未確認**（バケット非公開化・署名付きURL表示・レート制限の発火）。デプロイ後に大野が確認。
- **指摘C（同意なしの計測タグ 6種）は未対応**。GA4/UA/Google Ads/Yahoo/Clarity/Meta Pixel が
  Cookie 同意と連動していない（`src/app/(public)/layout.tsx`）。計測IDの帰属確認が必要なため
  今回は記録のみ（`docs/debt.md`）。
- **会員登録の完全な非開示は未対応**。今回は「退会済み」の開示だけ塞いだ。既存アドレスか否かは
  なお推測可能。完全にはメール確認フローが必要（`docs/debt.md`）。
- `getProperties`（管理物件一覧）の戻り値に、まだ生の Storage パス配列（`images`）が含まれる。
  管理者専用・パスのみで機微でないため今回は据え置き。

---

## 2026-09-01 CSV一括取込の失敗を修正（**リリース済み**）

| 日付 | 何を変えたか | 実行者 |
|---|---|---|
| 2026-09-01 | コミット `14a3ddd` を main へ。Vercel 本番デプロイ（`used-housing-site` / `used-housing-site-m2yk` とも READY）。DBスキーマの変更なし（`prisma migrate deploy` は不要） | Claude（大野の指示） |

**何が変わったか（利用者から見て）**

90件規模のCSV一括取込が「取込に失敗しました（お問い合わせID: …）」で必ず失敗していたのが、
通るようになった。取込前の差分照合も約23秒から1秒未満に短縮した。画面の見た目は変わらない。

**原因**

1件ずつ `upsert` を投げており、DBとの往復が件数分だけ積み上がっていた。
本番はアプリの関数が iad1（米バージニア）、DBが東京にあり1往復に約0.15秒かかるため、
90件では Prisma の対話型トランザクションの既定上限5秒を超え、P2028 で1件も書き込めずに終わっていた。
数件の取込では上限内に収まるため、件数が増えて初めて表面化した。

**本番デプロイ後の確認（2026-09-01・実URLへのリクエスト）**

| 対象 | 結果 |
|---|---|
| Vercel デプロイ（`14a3ddd`） | 両プロジェクトとも **READY** |
| `/` `/properties` `/property/1`（m2yk） | いずれも 200 |
| `/admin` `/mypage`（m2yk） | いずれも 307 → ログインへ |

**未実施**

本番での90件取込そのものは未実行。次回の取込で結果を確認すること。

**問題が出たときの気付き方と戻し方**

取込画面で「取込に失敗しました」が再び出るか、件数が想定と合わない場合。
戻すときは Vercel で1つ前のデプロイへ Rollback（即時）。DBスキーマは変えていないため戻すSQLは不要。
取込を実行してしまった後で内容を戻す場合は `PropertyImportBackup` の該当行（上書き前の控え）を使う。

---

## 2026-10-13 モリシタ版の改修を移植（**リリース済み**）

**状態：本番反映済み（renoel-renewal.vercel.app / Supabase uptrrspehpjvtyrmqrbk）。**
移植元は `~/morishita-used-housing-site-supabase` の 9/28〜10/8 のコミット（大野の指示で4群を選択）。

### ① 何を変えるか

| 移植元 | RENOEL のコミット | 内容 |
|---|---|---|
| 13b9a1f | 6f9a612 | 公開レベル 2=非表示（公開側すべてから除外）・一括変更・種別タブ・取扱店の表示と絞り込み・「一戸建て」→「中古一戸建て」 |
| 78e9104 | 8603ced | CSV取込の突合キーを「取扱店＋掲載会社管理番号」に。番号が空（「－」を含む）の行は取り込まない。取込本体を更新1文＋新規1文に |
| 4557ec1 | 708aade | 画像一括アップロードの命名を「掲載会社管理番号_連番」に |
| 96464aa・3f1d57b | 7bfaadc・fbdceda | トップの新着物件を「トップ掲載」にチェックした物件だけに（列追加 `20261006010000`）・管理一覧の絞り込み |
| 684627a | a1ff241 | 管理画面の会員・物件一覧にページ送り（10〜500件） |
| 051bb2a・65aa3a1・4d40390 | 76daa73・f1e1311・1752c72 | 会員・物件の手動登録（物件管理番号は空なら 90000000001〜で採番） |
| e284f29 | 550e2a2 | 物件詳細の「リノベ込み月々」を削除（トップ新着カードには残る） |
| 30dd52d（一部） | 68f734c・19bdede | 物件一覧を24件ずつのページ送りに（ヘッダーは既存のドロワーのため移植せず） |

| 13b9a1f（一部） | 本コミット後の別コミット | 公開詳細から取扱店を削除し、サーバーからも返さない（2026-10-13 大野の判断） |

**移植しなかったもの**：エリア・スタッフ・小学校区・REINS・athome 用スクリプトなどモリシタ固有のもの。

**トップ掲載の初期状態**：全物件がチェックなしで始まる（2026-10-13 大野の判断）。

**デプロイ先**：GitHub `ooikensetsu/renoel-renewal-` ブランチ `202610oono`（`d967cad..2b56cca`）。
`d967cad` の RLS マイグレーションは 2026-09-30 の複製時に適用済み。

### ② 問題が出たらどう気付くか

- トップの「新着物件」：デプロイ直後は全物件のチェックが外れているため
  「現在掲載中の新着物件はありません」と出る（仕様）。管理画面でチェックすると出る
- `/properties` で件数表示と「1〜24件目」、`/admin/properties` で種別タブと公開レベルのバッジ
- 取込画面で「取り込まない（掲載会社管理番号が空など）」の件数が想定より多い場合、CSV側の番号を確認
- Vercel の関数ログで `reportError` の出力（getPublicProperties / importProperties / createUserByAdmin）

### ③ どうやって元に戻すか

- アプリ：Vercel で1つ前のデプロイへ Rollback（即時）
- ⚠️ 戻す前に `disclosureLevel=2` の物件を 1 へ書き換えること（旧コードは「1以外は公開」と判定するため、非表示の物件が一般公開される）
- 列 `showOnTop`：旧コードは参照しないため残してよい。消す場合は `ALTER TABLE "Property" DROP COLUMN "showOnTop";`（チェック内容は失われる）
- RLS（d967cad）：`prisma/sql/002_rollback_rls.sql`

### ローカル検品（2026-10-13・開発DB・Playwright で実操作）

| 確認 | 結果 |
|---|---|
| 機械ゲート | typecheck 0件・lint エラー0（警告8件は既存）・test 112件全件合格 |
| CSV取込32行（番号「－」2行） | 新規30・対象外2。同じCSVの再読込は30件とも「変更なし」 |
| トップ掲載 2件チェック → 1件を非表示 | トップには非表示でない1件だけ出る |
| 一括で2件を非表示 | 公開一覧から消え、詳細URLは「物件が見つかりません」。ダッシュボードに非表示2件 |
| 物件一覧のページ送り | 34件で 24＋10。`?page=999`→最終頁、`?page=abc`→1頁、エリア絞り込みを引き継ぐ。1280/390/320px で横はみ出しなし |
| 会員の手動登録 | 一般会員・bcrypt 12回・メール送信なし・ActivityLog に登録者。同じアドレスは拒否 |
| 物件の手動登録 | 物件管理番号空欄で 90000000001。取扱店＋番号の重複は拒否 |
| サイトからの会員登録（入力チェックを共用化） | 登録後マイページへ遷移・一般会員で作成 |

| 日付 | 何を変えたか | 実行者 |
|---|---|---|
| 2026-10-13 | `prisma migrate deploy`（`20261006010000_add_property_show_on_top`）→ `2b56cca` を `202610oono` へ push。Vercel Production success | Claude（大野の指示） |

**デプロイ前の本番データ（読み取りのみ）**：物件279件（すべて一般公開）。うち170件は掲載会社管理番号が空か「－」で、
新しい取込ルールではCSV更新と画像の一括登録の対象外になる（大野が了承のうえデプロイ）。取扱店＋番号の重複は0件。

**本番デプロイ後の確認（2026-10-13・実URL）**

| 対象 | 結果 |
|---|---|
| `/` `/properties` `/properties?page=2` `/properties?page=999` `/member` | いずれも 200 |
| `/admin` `/admin/properties` | 307 → ログインへ |
| `/properties`（1280px・390px、ブラウザ） | 「全279件中 1〜24件目（1／12ページ）」・24件・横はみ出しなし |
| トップの新着物件 | 「現在掲載中の新着物件はありません」（トップ掲載が全件オフのため・仕様） |
| 物件詳細 | 取扱店・免許番号・リノベ込み月々の文字列なし |
| 画像 | 画像のある物件（13件・235枚）は署名付きURLで表示。残りは未登録で空枠（既存の状態） |

**未確認**：管理画面の操作（ログインが必要なため本番では未実施。ローカルで確認済み）。

---

## 2026-10-13 athome 取得画像の一括登録と、一覧の画像が消える不具合の修正（**リリース済み**）

| 日付 | 何を変えたか | 実行者 |
|---|---|---|
| 2026-10-13 | `scripts/upload-athome-images.mjs`（`71eacf7`）で ~/Desktop/大井建設画像まとめ の画像 4,268枚を登録。成功4,268・失敗0。控え/ログはフォルダ内の `_画像登録_*_20261013T065718` | 大野（`!` で実行） |
| 2026-10-13 | `d271730` を `202610oono` へ push（公開一覧は各物件の1枚目だけを取得・署名する）。Vercel Production success | Claude（大野の指示） |

**登録後の本番**：279物件すべてに画像（計4,503枚・同じ並び順の重複0・1物件最大20枚）。
1物件20枚の上限で 819枚は登録していない（最大43枚の物件あり）。物件情報（CSV 194件）は本番と一致しており取り込んでいない
（東御市35件は CSV 側の cityCd が【要確認】で、本番の 20219 が正しい）。

**見つかった不具合**：公開一覧が全物件の全画像を1回の署名リクエストに載せており、4,503枚で失敗して一覧・トップの画像が全部消えた。
カードは1枚目しか使わないため、取得を `take: 1` にした。

**確認（実URL・ブラウザ）**：`/properties` の1・6・12ページで画像 24/24・24/24・15/15 が読み込み済み。詳細 `/property/51` で5枚表示。

**戻し方**：画像は控えの JSON（対象物件の登録前の PropertyImage）を基に、対象物件の今回追加分の行を消す。Storage 上のファイルは `<物件管理番号>/<連番3桁>.jpg`。

---

## 2026-10-29 モリシタ版の取扱会社台帳・物件確認の移植（2026-10-29 リリース・f49d9af）

モリシタ版（morishita-used-housing-site-supabase）の 10/15〜10/29 の管理画面改修15件を移植した。REINS 取込（取得元の絞り込み・REINS 列）は大野の指示で対象外。

| 群 | 内容 | DB |
|---|---|---|
| 取扱会社の台帳 | 会社情報・表記ゆれの統合と警告・読み（50音順）・FAX/読みの一括登録スクリプト | `Agency` `AgencyAlias` `AgencyReading` |
| 物件確認 | 状況（有・商談・保留・中止・済）の記録・取引態様の絞り込み・確認依頼書Excel（一括印刷／会社別）・掲載確認CSV（全項目の出力→上書き取込） | `PropertyConfirmation` |
| 一覧の表示状態 | 詳細から戻ったときに絞り込み・ページ・表示件数を復元 | なし |

**RENOEL 向けに変えた点**
- 取込の物件管理番号は従来どおりCSVの値（モリシタ版は自社番号帯で付け直す）
- 確認依頼書の返信先をモリシタハウス→ `src/config/company.ts` の `CONFIRMATION_REPLY_TO` に差し替え。共有文字列と作成者名も置き換え
- 【要確認】返信先FAX番号（未入手・依頼書に【要確認】と印字される）／返信先電話をフリーダイヤル 0120-556-119 のままにするか

**ローカル検品（開発DB・Playwright で実操作）**
| 確認 | 結果 |
|---|---|
| 機械ゲート | typecheck 0件・test 200件全件合格・`next build` 成功 |
| 一括出力 | 35件・52列・REINS 列なし。同じCSVを取り込むと変更なし31・対象外4 |
| 確認依頼書 | L3〜L6 が大井建設工業の値。共有文字列・作成者にモリシタの文字列なし。台帳のFAXが宛先F4に入る |
| 物件確認 | 詳細で「商談」を記録→履歴と一覧に反映 |
| 表示状態の復元 | 表示件数10・2ページ目で詳細へ→戻ると同じ状態 |
| 取扱会社 | 一覧・詳細・読み画面が表示。FAX・読みを保存できた |

**未確認**：一括記録（BulkConfirmationBar）・表記ゆれ統合の実行・表記ゆれ警告・会社別zip（2社以上）・本番での動作。
**リリース時**：`prisma migrate deploy`（3件）→ push。戻すときは新しい表を消す前に控えを取る。

### リリース結果（2026-10-29）
- 本番DB（uptrrs…）に migration 3件を適用。新しい表4つは RLS 有効。
- `main`（f49d9af）を `202610oono` へ push。Vercel の状態は success。
- 公開側の `/`・`/properties`・`/property/283`・`/property/300` は200。管理画面はログイン画面へ転送される（307）。
- 本番の管理画面での操作は未確認（大野さんの確認待ち）。返信先FAXは【要確認】のまま。

---

## 2026-11-06 取扱会社一覧の改善・取込失敗の表示・CSVの読み列（c33d194）

実行者：Claude（大野の指示）。DB変更なし。

| コミット | 内容 |
|---|---|
| 1591b13 | 取扱会社の一覧で表の下にもページ送り（モリシタ版 efee340） |
| 6fffccc | 取扱会社の一覧で詳細から戻ったときにタブ・検索語・ページを復元（モリシタ版 d1bf803） |
| 5b644a0 | 取扱会社の詳細の下部にも戻るリンク（モリシタ版 1b90a92） |
| 012d484 | 物件一覧を `?agency=` で開き直したとき、同じ会社の絞り込みなら覚えていたページに戻す（RENOEL のみ） |
| be9f59e | 本取込の送信失敗で画面が処理中のまま止まるのを直す（モリシタ版 faecd09 の移植漏れ） |
| c33d194 | 一括出力CSVの3列目に取扱会社の読み（モリシタ版 9a4ccf3） |

**ローカル検品（開発DB・Playwright で実操作）**：`pnpm gate` は typecheck 0件・lint エラー0件・test 205件中204件合格（スキップ1件は変更前から・原本xlsxが手元に無い）。一括出力は35件・53列で3列目が読み（空欄5件は取扱会社なし）。同じCSVを戻すと変更なし31・対象外4。送信を遮断すると「サーバーとの通信に失敗したため、取込を中止しました（31行）」と出る。

**リリース結果**：`main`（c33d194）を `202610oono` へ push。Vercel は success。`/`・`/properties`・`/property/283` は200、管理画面は307（ログインへ転送）。本番の管理画面での操作は未確認。

**戻し方**：Vercel の Instant Rollback で前のデプロイ（794eb4f）へ戻す。コードは revert コミットを push する。

---

## 2026-11-06 管理画面の操作履歴（cfc1ed8・モリシタ版 033a124 の移植）

実行者：Claude（大野の指示・L3承認 2026-11-06）。記録範囲はモリシタ版と同じ（変更・出力・個人情報の閲覧・管理者のログイン。値は残さない・保持期間は未定）。

**RENOEL 向けに変えた点**：状態の検証は RENOEL の isValidUserStatus／isValidInquiryStatus のまま（*_VALUES は持ち込まず表示名だけ追加）。会員の状態変更は退会済みを対象外にする判定を残した。

**ローカル検品（開発DB・Playwright で実操作）**：`pnpm gate` は typecheck 0件・lint エラー0件・test 211件中210件合格（スキップ1件は既存）。ログイン・会員一覧・会員詳細・問い合わせ一覧・メール送信ログ・CSV出力・トップ掲載・会員の状態（有効→停止→有効）・問い合わせの対応状態がすべて記録された。存在しない会員の状態変更は「会員が見つかりません。」。管理画面に暗いテーマは無い。

**リリース結果**：本番DB（uptrrs…）に `20261105010000_add_admin_audit_log` を適用（AdminAuditLog は RLS 有効を確認）→ `main` を `202610oono` へ push。本番の `/admin/audit-logs` に記録が出るかは大野のログインで確認待ち。

**戻し方**：コードは Vercel の Instant Rollback（約1分）。表は `DROP TABLE "AdminAuditLog";`（操作履歴だけが消える・AIは実行しない）。

---

## 2026-12-02 モリシタ版の管理画面改修4件の移植（be5e5ee）

実行者：Claude（大野の指示）。DB変更なし。

| コミット | 内容 |
|---|---|
| 50f7578 | 物件管理の取扱店を会社名で検索（モリシタ版 acf0fa0） |
| 5e29e5d | 物件管理の一覧の列を 物件情報・価格・所在地・取扱店 の順に（モリシタ版 488bf40） |
| 39c5512 | 物件詳細の画像をドラッグで並べ替え（モリシタ版 516d79c） |
| faddb0b | 確認依頼書の掲載会社管理番号を御社管理番号の欄へ（モリシタ版 6cc1eb7） |

**移植しなかったもの（大野判断 2026-12-02）**：「ATBB物件番号」への表記変更と公開詳細の番号行の削除（59dfc85・8a7ed98）／確認依頼書のATBB・REINS分け（158e05f。RENOEL は REINS 取込なし）。

**RENOEL 向けに変えた点**
- 会社名検索の状態から REINS の `source` 項目を外した（RENOEL に無い）
- 画像の差し替え・別名保存の判定は `pathFromPublicUrl` ではなく `toStoragePath` を使う（RENOEL はDBに Storage 上のパスを保存し、表示時に署名する。S-07）

**ローカル検品（開発DB・Playwright で実操作）**
| 確認 | 結果 |
|---|---|
| 機械ゲート | typecheck 0件・lint エラー0件・test 221件中220件合格（スキップ1件は既存）・`next build` 成功 |
| 列順 | 物件情報・価格・所在地/間取り・取扱店・公開レベル・トップ・操作 |
| 会社名検索 | 「検品テスト」30件／「ﾃｽﾄ 不動産」30件（半角・空白を無視）／該当なしは案内文。詳細から戻ると検索語が復元 |
| 画像の並べ替え | 3枚目を先頭へドラッグ→画面・再読込後・DB の sortOrder とも反映。ファイル名は動かない。操作履歴に「並べ替え」 |
| 確認依頼書 | 御社管理番号（上段）に T-001…、弊社管理番号（下段）は空欄。qlmanage で表示確認 |

**未確認**：本番の管理画面での操作（ログインが必要）。画像の差し替え時の別名保存（開発環境に保管先が無い）。
**戻し方**：Vercel の Instant Rollback で前のデプロイ（e858c93）へ戻す。コードは revert コミットを push する。

**リリース結果**：`main`（be5e5ee）を `202610oono` へ push。Vercel は success。`/`・`/properties`・`/property/283` は200、管理画面は307（ログインへ転送）。本番の管理画面での操作は大野確認待ち。

---

## 2026-12-02 確認依頼書の返信先FAX番号を設定

実行者：Claude（大野の指示）。DB変更なし。`src/config/company.ts` の `CONFIRMATION_REPLY_TO.fax` を【要確認】→ `0267-32-2935`。
**ローカル検品**：test 221件中220件合格（スキップ1件は既存）。管理画面から一括印刷を出力し、L6 が「FAX：0267-32-2935」、qlmanage で表示確認。
**残り【要確認】**：返信先の電話をフリーダイヤル 0120-556-119 のままにするか。
**リリース結果**：6b19663 を `202610oono` へ push。Vercel は success。`/`・`/properties`・`/property/283` は200、管理画面は307。

---

## 2026-12-03 モリシタ版の会員限定URL・管理画面の入口・スマホ改善の移植（15461f8）

実行者：Claude（大野の指示）。設計は docs/設計宣言_会員限定URLと管理画面の入口.md。経過は docs/作業ログ_2026-12-03.md。

| 日付 | 何を変えたか | 実行者 |
|---|---|---|
| 2026-12-03 | Vercel 本番に `ADMIN_ENTRY_PATH` を登録（値は .env.admin-entry。docs/exceptions.md） | Claude（大野の指示） |
| 2026-12-03 | `prisma migrate deploy`（`20261203010000_add_user_login_id`：User.loginId 列の追加のみ） | Claude（大野の指示） |
| 2026-12-03 | `scripts/set-admin-login-id.mjs` で管理者1件にログインIDを設定（値は .env.admin-entry） | Claude（大野の指示） |
| 2026-12-03 | main（15461f8）を `202610oono` へ push。Vercel Production Ready（renoel-renewal-dve4275vr） | Claude（大野の指示） |
| 2026-12-03 | `scripts/delete-member-data.mjs --execute --expect 2,2,6,0`。会員2・行動履歴2・問い合わせ2・送信ログ6を削除。控えは ~/Desktop/RENOEL_控え_20261203/ | Claude（大野の指示） |

**利用者から見て変わったこと**：会員登録・会員ログイン・マイページが無くなり、/member は会員限定物件のお申し込みになった。
会員限定物件は特別URL（/m/〈合言葉〉）を開いた端末だけに見える。/admin は404で、管理画面は入口の道の下だけ。物件写真は全枚数が並び、押すと拡大する。

**⚠️ メール未設定**：本番に Resend の3項目（RESEND_API_KEY・MAIL_FROM_ADDRESS・MAIL_ADMIN_ADDRESS）が無い。
申し込みと問い合わせはDBに保存しないため、設定するまで画面に「お電話でお問い合わせください」と出て受け付けられない（大野承知のうえで反映）。

**本番の確認（実URL）**：`/`・`/properties`・`/property/283`・`/member`・`/showroom` は200。`/admin`・`/admin/login`・`/api/auth/signin`・`/api/auth/csrf`・`/mypage` は404。
入口の道はログイン画面へ307。公開4ページのHTMLに「管理画面」「/admin」「ログイン」・入口の道が0件。
写真20枚・押すと替わる・全画面が開く（1280px）。1280px・375px で横はみ出しなし。削除後の再計数は全0件・管理者1件。

**未確認**：本番の管理画面へのログインと特別URLの発行（管理者のパスワードを Claude が持たないため、大野が行う）。メールの到達（未設定）。

**戻し方**：Vercel の Instant Rollback で 6b19663 のデプロイへ戻す。loginId 列は旧コードが読まないため残してよい
（消す場合 `DROP INDEX "User_loginId_key"; ALTER TABLE "User" DROP COLUMN "loginId";`）。削除したデータは控えのJSONから INSERT で戻す。

## 2026-12-28 フォームのメール送信を開始・独自ドメインへ切り替え（コード変更なし）

| 日付 | 何を変えたか | 実行者 |
|---|---|---|
| 2026-12-28 | Vercel 本番に Resend の3項目を登録。Route 53 に DKIM・SPF の3件と `_dmarc`（p=none・会社ドメイン全体）を登録 | 大野 |
| 2026-12-28 | `NEXTAUTH_URL`・`NEXT_PUBLIC_SITE_ORIGIN` を `https://used-home.ooi-kensetsu.co.jp` へ変更 | Claude（大野の指示） |
| 2026-12-28 | 15461f8 のデプロイ（dve4275vr）を再デプロイ。Production Ready（renoel-renewal-j8tez0mv5） | Claude（大野の指示） |

**本番の確認（実URL）**：`/member` と `/property/283/contact` から1件ずつ試験送信し、両方とも完了画面と「控えを送信しました」を確認。
担当者宛2通・控え2通の計4通が受信トレイに届いた（宛先はすべて大野のアドレス）。

**未確認**：本番の管理画面へのログイン（大野が行う）。担当者宛 `MAIL_ADMIN_ADDRESS` は大野のアドレスのまま。大井建設の担当者へ変えるかは【要確認】。

**戻し方**：上の2項目を `https://renoel-renewal.vercel.app` に戻し、再デプロイする。

## 2026-12-28 Next.js 16.5.3・React 19.2.9 へ更新（脆弱性対応・画面と処理の変更なし）

**理由**：本番の Next.js 16.2.12 が GHSA-xqc2-xf4c-x3h3（React Server Components の遠隔コード実行・重大）、
GHSA-p3m5-59mp-jv5r（Server Actions のサービス停止・高）ほかの対象だった。sharp の下限も 0.35.5 へ上げた。
きっかけは同日 14:12 の `Next-Action: x` のPOST（自動スキャンとみられる・404）。侵入の有無は断定できていない。

**ローカル検品**：typecheck・build 合格、lint エラー0件、test 233件中232件合格（スキップ1件は既存）。
公開9画面（1280px・375px）、両フォーム（送信は模擬）、管理画面のログインと8画面を実操作で確認。

**既知の残り**：`/cases/1`〜`3`・`/information/1`〜`2` へのリンク切れ（以前から）。監査は高3・中13（うち14件は未使用の nodemailer）。

**戻し方**：Vercel で renoel-renewal-j8tez0mv5 へ戻す（脆弱性も元に戻る）。

## 2026-12-28 旧ドメインから独自ドメインへの転送

`renoel-renewal.vercel.app` を開くと、同じ道のまま `https://used-home.ooi-kensetsu.co.jp` へ308で移る（next.config.ts の redirects）。
管理画面と特別URLも同じ。デプロイごとの確認用URLは転送しない。
**ローカル検品**：typecheck・lint・build 合格。Host を替えて5つの道を確認。
**戻し方**：このコミットを revert して push する。308は閲覧者のブラウザーに残ることがある。

## 2026-12-28 フォームの担当者宛を2件へ

`MAIL_ADMIN_ADDRESS` をカンマ区切りで複数書けるようにした（mailPayload.ts の adminRecipients）。
本番の宛先は大野のアドレス（検証用に残す・大野の指示）と大井建設の連絡用アドレスの2件。
**ローカル検品**：test 234件中233件合格（スキップ1件は既存）・typecheck 合格・lint エラー0件。
**戻し方**：Vercel の `MAIL_ADMIN_ADDRESS` を1件に戻し、再デプロイする。

## 2026-12-28 物件一覧のエリア絞り込みボタンが読めないのを修正

選択していないボタンが、薄い背景に白文字・白枠（コントラスト比1.11）で見えなかった。
濃い背景用の `.btn--light` を使っていたのが原因。専用の `.areaFilter`（白地＋濃紺、選択中は濃紺地＋白）に替えた。
**ローカル検品**：test・typecheck・lint・build 合格。1280px・375px で表示と絞り込みを確認。横はみ出しなし。
**戻し方**：このコミットを revert して push する。

## 2026-12-28 ヘッダーの背景が透明になる不具合と「任意」の配色を修正

1. トップ・申し込みページから next/link で公開ページへ移ると、globals.css が後から足されて style.css に勝ち、
   ヘッダーの背景が透明になっていた。該当6か所のリンクを `<a>` に替えた（ページを読み込み直す）。
2. 申し込みフォームの「任意」が薄い灰色地に白文字（比1.41）だったため、文字を濃くした。
**ローカル検品**：test・typecheck・build 合格、lint エラー0件。4つの経路でヘッダーの背景が白のままなことを確認。
**戻し方**：このコミットを revert して push する。

## 2026-12-28 サイト全体を検索結果に載せない（noindex）

全ページの応答に `X-Robots-Tag: noindex, nofollow` を付けた（next.config.ts の NO_INDEX_HEADER）。大野の指示。
検索結果に載らなくなるだけで、URLを知っている人は開ける。robots.txt で全体の巡回は止めない（止めると指示が読まれない）。
**一般公開を始めるときに必ず外す。**
**ローカル検品**：test 234件中233件合格（スキップ1件は既存）・typecheck・build 合格、lint エラー0件。10の道で指示が付くことを確認。
**戻し方**：このコミットを revert して push する。

## 2026-12-29 サイト全体の閲覧にIDとパスワードを求める（Basic認証）

一般公開までの間、関係者だけに見せる。大野の指示。proxy.ts の先頭で判定する（src/lib/siteGate.ts）。
値は環境変数 `SITE_GATE_USER` / `SITE_GATE_PASSWORD`（人間が登録する）。両方とも空なら制限しない。片方だけ空なら誰も開けない。
対象は全ページ・フォームの送信・管理画面・特別URL。画面の部品（/_next/static・/assets など）は対象外。
**ローカル検品**：test 239件中238件合格（スキップ1件は既存）・typecheck・build 合格、lint エラー0件。
11の道で、未入力・誤りは401、正しい値では従来どおりの応答。ブラウザーで6画面と物件への移動を確認し、異常0件。
**戻し方（一般公開のときも同じ）**：Vercel の2項目を両方とも消し、再デプロイする。
