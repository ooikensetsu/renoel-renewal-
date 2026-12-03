"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 物件詳細の写真（2026-12-03 モリシタ版 b38ec63 の移植。クラス名はRENOELの .gallery に合わせた）。
 *
 * 以前は写真がただの画像で、小さい写真を押しても大きい写真が替わらず、拡大もできなかった。
 *  - 小さい写真を押すと、大きい写真が替わる。
 *  - 大きい写真を押すと、画面いっぱいの表示で開く。左右の送り・スワイプ・閉じるができる。
 *  - 全画面表示は <dialog> の showModal を使う。Esc で閉じ、背面は操作できなくなる。
 * 小さい写真は全枚数を並べる（RENOELは以前、先頭4枚までで、押しても何も起きなかった）。
 */
export default function PropertyGallery({ images, title }: { images: string[]; title: string }) {
  const [current, setCurrent] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const touchStartX = useRef<number | null>(null);
  const count = images.length;

  const go = (step: number) => setCurrent((i) => (i + step + count) % count);
  const open = () => dialogRef.current?.showModal();
  const close = () => dialogRef.current?.close();

  // 全画面表示の間だけ、左右キーで送る（Esc は <dialog> が閉じる）
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (!dialog.open) return;
      if (e.key === "ArrowLeft") setCurrent((i) => (i - 1 + count) % count);
      if (e.key === "ArrowRight") setCurrent((i) => (i + 1) % count);
    };
    dialog.addEventListener("keydown", onKey);
    return () => dialog.removeEventListener("keydown", onKey);
  }, [count]);

  if (count === 0) {
    return (
      <div className="gallery">
        <div className="gallery__main">
          <div className="siteImage--empty" role="img" aria-label="この物件の画像は準備中です" />
        </div>
      </div>
    );
  }

  const label = (i: number) => `${title}　写真${i + 1}／${count}`;

  return (
    <div className="gallery">
      <button type="button" className="gallery__main" onClick={open} aria-label={`${label(current)}を拡大する`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- 物件画像は署名付きURLのため next/image は使わない */}
        <img src={images[current]} alt={label(current)} />
        {count > 1 && (
          <span className="gallery__count" aria-hidden="true">
            {current + 1} / {count}
          </span>
        )}
      </button>

      {count > 1 && (
        <ul className="gallery__thumbs" aria-label="写真の一覧">
          {images.map((src, i) => (
            <li key={src}>
              <button
                type="button"
                onClick={() => setCurrent(i)}
                aria-label={`写真${i + 1}を表示する`}
                aria-current={i === current ? "true" : undefined}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- 物件画像は署名付きURLのため next/image は使わない */}
                <img src={src} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <dialog
        ref={dialogRef}
        className="photo-viewer"
        aria-label="写真の拡大表示"
        onClick={(e) => {
          // 写真の外側（暗い部分）を押したら閉じる
          if (e.target === e.currentTarget) close();
        }}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null || count < 2) return;
          const dx = e.changedTouches[0].clientX - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
        }}
      >
        <div className="photo-viewer__bar">
          <span className="photo-viewer__count">
            {current + 1} / {count}
          </span>
          <button type="button" className="photo-viewer__close" onClick={close}>
            閉じる
          </button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- 物件画像は署名付きURLのため next/image は使わない */}
        <img className="photo-viewer__img" src={images[current]} alt={label(current)} />
        {count > 1 && (
          <>
            <button type="button" className="photo-viewer__nav photo-viewer__nav--prev" onClick={() => go(-1)} aria-label="前の写真">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
            </button>
            <button type="button" className="photo-viewer__nav photo-viewer__nav--next" onClick={() => go(1)} aria-label="次の写真">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
            </button>
          </>
        )}
      </dialog>
    </div>
  );
}
