import "./style.css";
import "@/app/mobile-input.css";
import Script from "next/script";

/**
 * この配下（トップ・申し込み）は style.css だけ、公開ページは globals.css → style.css の順で読む。
 * next/link で公開ページへ移ると globals.css が後から足されて順序が逆になり、ヘッダーの背景などが崩れる。
 * そのため公開ページへのリンクは <a> で書き、読み込み直させる（2026-12-28）。
 */
export default function HomeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
