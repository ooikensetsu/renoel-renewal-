-- 管理画面の専用ログインID（2026-12-03）。列を足すだけで、既存の行は NULL のまま。
-- 戻すとき：DROP INDEX "User_loginId_key"; ALTER TABLE "User" DROP COLUMN "loginId";
ALTER TABLE "User" ADD COLUMN "loginId" TEXT;

CREATE UNIQUE INDEX "User_loginId_key" ON "User"("loginId");
