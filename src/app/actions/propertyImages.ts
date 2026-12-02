"use server";

import { revalidatePath } from "next/cache";
import prisma from "@/lib/prisma";
import { requireAdmin, authErrorMessage } from "@/lib/auth";
import { reportError } from "@/lib/errors";
import { recordAudit } from "@/lib/auditLog";
import { parseImageFileName, storagePathFor } from "@/lib/imageName";
import { planImageReorder } from "@/lib/imageOrder";
import {
  uploadImage,
  deleteImage,
  toStoragePath,
  isStorageConfigured,
  checkStorage,
} from "@/lib/storage";
import {
  MAX_FILE_BYTES,
  MAX_FILE_LABEL,
  MAX_IMAGES_PER_PROPERTY,
  ALLOWED_EXTENSIONS,
} from "@/config/images";

/** 1ファイルごとの結果。画面で「どれが入ってどれが入らなかったか」を出すために使う。 */
export type ImageUploadResult = {
  fileName: string;
  ok: boolean;
  message: string;
};

/** 画面に出す前の共通チェック。 */
function checkFile(file: File): string | null {
  if (file.size === 0) return "中身が空です";
  if (file.size > MAX_FILE_BYTES) {
    return `${MAX_FILE_LABEL} を超えています（${(file.size / 1024 / 1024).toFixed(1)}MB）`;
  }
  return null;
}

/**
 * 1枚を保管先へ入れ、DBに行を作る（無ければ）。
 * 同じ物件・同じ並び順があれば、そのURLだけ差し替える（重複行を増やさない）。
 *
 * 並べ替え（2026-11-09）のあとは「002.jpg」が2枚目以外の画像に使われていることがある。
 * そのまま上書きすると別の画像が消えるので、そのときは別名（002-時刻.jpg）で保存する。
 */
async function saveOne(
  propertyId: number,
  objMngNo: string,
  order: number,
  ext: string,
  file: File
): Promise<{ ok: boolean; message: string }> {
  const registered = await prisma.propertyImage.findMany({
    where: { propertyId },
    select: { id: true, path: true, sortOrder: true },
  });
  const existing = registered.find((img) => img.sortOrder === order);
  if (!existing && registered.length >= MAX_IMAGES_PER_PROPERTY) {
    return { ok: false, message: `1物件 ${MAX_IMAGES_PER_PROPERTY} 枚までです` };
  }

  // DBには Storage 上のパスを保存する（公開URLではない。表示時に署名付きURLを作る。S-07）。
  let path = storagePathFor(objMngNo, order, ext);
  const usedByOtherImage = registered.some(
    (img) => img.id !== existing?.id && toStoragePath(img.path) === path
  );
  if (usedByOtherImage) path = storagePathFor(objMngNo, order, ext, String(Date.now()));

  const uploaded = await uploadImage(path, file, ext);
  if (!uploaded.ok) return { ok: false, message: uploaded.reason };

  if (existing) {
    await prisma.propertyImage.update({
      where: { id: existing.id },
      data: { path },
    });
    // 差し替え前のファイルが別名だったら、使われなくなるので消す（失敗しても止めない）
    const oldPath = toStoragePath(existing.path);
    if (oldPath && oldPath !== path) {
      const removed = await deleteImage(oldPath);
      if (!removed.ok) {
        console.error(`差し替え前の画像を消せませんでした（image ${existing.id}）: ${removed.reason}`);
      }
    }
    return { ok: true, message: `${order}枚目を差し替えました` };
  }

  await prisma.propertyImage.create({
    data: { propertyId, path, sortOrder: order },
  });
  return { ok: true, message: `${order}枚目として登録しました` };
}

/**
 * ファイル名で物件に紐づける一括アップロード（管理者のみ）。
 *
 * ファイル名は「掲載会社管理番号_連番.拡張子」（例: b01771-004624_2.jpg）。2026-10-06 に物件管理番号から変更。
 * 番号がDBの物件と一致しない・複数の物件に一致するファイルは**取り込まずに理由を返す**。
 * D-17 と同じ考え方で、1件ずつ結果を出して人が確認できるようにする。
 */
export async function uploadImagesByFileName(formData: FormData): Promise<
  | { success: true; results: ImageUploadResult[] }
  | { success: false; error: string }
> {
  const auth = await requireAdmin();
  if (!auth.ok) return { success: false, error: authErrorMessage(auth.reason) };

  if (!isStorageConfigured()) {
    return {
      success: false,
      error:
        "画像の保管先が未設定です。Vercel の環境変数に SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を設定してください。",
    };
  }

  const files = formData.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length === 0) return { success: false, error: "ファイルが選択されていません。" };

  try {
    const results: ImageUploadResult[] = [];
    // 操作履歴用：画像を登録できた物件
    const savedPropertyIds = new Set<number>();

    for (const file of files) {
      const sizeError = checkFile(file);
      if (sizeError) {
        results.push({ fileName: file.name, ok: false, message: sizeError });
        continue;
      }

      const parsed = parseImageFileName(file.name);
      if (!parsed.ok) {
        results.push({ fileName: file.name, ok: false, message: parsed.reason });
        continue;
      }

      // 掲載会社管理番号は会社ごとの採番なので、別会社と同じ番号がありうる。
      // 2件以上当たったときは、どちらの物件か決められないので取り込まない。
      const candidates = await prisma.property.findMany({
        where: { listingCompanyNo: parsed.listingCompanyNo },
        select: { id: true, title: true, objMngNo: true },
        take: 2,
      });
      if (candidates.length === 0) {
        results.push({
          fileName: file.name,
          ok: false,
          message: `掲載会社管理番号 ${parsed.listingCompanyNo} の物件が見つかりません`,
        });
        continue;
      }
      if (candidates.length > 1) {
        results.push({
          fileName: file.name,
          ok: false,
          message: `掲載会社管理番号 ${parsed.listingCompanyNo} の物件が複数あります（取扱店違い）。物件詳細の画面から1件ずつ登録してください`,
        });
        continue;
      }
      const [property] = candidates;

      // 保存先のフォルダ名は従来どおり物件管理番号（Storage 内部の置き場で、画面には出ない）。
      const saved = await saveOne(property.id, property.objMngNo.toString(), parsed.order, parsed.ext, file);
      if (saved.ok) savedPropertyIds.add(property.id);
      results.push({
        fileName: file.name,
        ok: saved.ok,
        message: `${property.title}：${saved.message}`,
      });
    }

    const savedCount = results.filter((r) => r.ok).length;
    if (savedCount > 0) {
      await recordAudit(auth, {
        action: "IMAGE_UPLOAD",
        targetType: "PROPERTY",
        targetIds: [...savedPropertyIds],
        count: savedCount,
        summary: `ファイル名で一括・登録${savedCount}・失敗${results.length - savedCount}`,
      });
    }
    revalidatePath("/admin/properties");
    revalidatePath("/properties");
    return { success: true, results };
  } catch (error) {
    const r = reportError("uploadImagesByFileName", error, "画像を登録できませんでした。");
    return { success: false, error: r.error };
  }
}

/** 物件を指定してのアップロード（管理者のみ）。物件詳細から使う。 */
export async function uploadImagesForProperty(
  propertyId: number,
  formData: FormData
): Promise<
  | { success: true; results: ImageUploadResult[] }
  | { success: false; error: string }
> {
  const auth = await requireAdmin();
  if (!auth.ok) return { success: false, error: authErrorMessage(auth.reason) };

  if (!isStorageConfigured()) {
    return {
      success: false,
      error:
        "画像の保管先が未設定です。Vercel の環境変数に SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を設定してください。",
    };
  }

  const files = formData.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length === 0) return { success: false, error: "ファイルが選択されていません。" };

  try {
    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: { id: true, objMngNo: true },
    });
    if (!property) return { success: false, error: "指定された物件が見つかりません。" };

    const objMngNo = property.objMngNo.toString();
    // 既にある最大の並び順の次から採番する
    const last = await prisma.propertyImage.findFirst({
      where: { propertyId },
      orderBy: { sortOrder: "desc" },
      select: { sortOrder: true },
    });
    let nextOrder = (last?.sortOrder ?? 0) + 1;

    const results: ImageUploadResult[] = [];
    for (const file of files) {
      const sizeError = checkFile(file);
      if (sizeError) {
        results.push({ fileName: file.name, ok: false, message: sizeError });
        continue;
      }

      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
        results.push({
          fileName: file.name,
          ok: false,
          message: `対応していない形式です（${ALLOWED_EXTENSIONS.join(" / ")} のみ）`,
        });
        continue;
      }

      const saved = await saveOne(property.id, objMngNo, nextOrder, ext, file);
      results.push({ fileName: file.name, ok: saved.ok, message: saved.message });
      if (saved.ok) nextOrder++;
    }

    revalidatePath("/admin/properties");
    revalidatePath(`/admin/properties/${propertyId}`);
    revalidatePath("/properties");
    revalidatePath(`/property/${propertyId}`);
    const savedCount = results.filter((r) => r.ok).length;
    if (savedCount > 0) {
      await recordAudit(auth, {
        action: "IMAGE_UPLOAD",
        targetType: "PROPERTY",
        targetIds: [propertyId],
        count: savedCount,
        summary: `登録${savedCount}・失敗${results.length - savedCount}`,
      });
    }
    return { success: true, results };
  } catch (error) {
    const r = reportError("uploadImagesForProperty", error, "画像を登録できませんでした。");
    return { success: false, error: r.error };
  }
}

/** 画像を1枚削除する（管理者のみ）。DBの行を消し、保管先のファイルも消す。 */
export async function deletePropertyImage(imageId: number) {
  const auth = await requireAdmin();
  if (!auth.ok) return { success: false as const, error: authErrorMessage(auth.reason) };

  try {
    const image = await prisma.propertyImage.findUnique({ where: { id: imageId } });
    if (!image) return { success: false as const, error: "画像が見つかりません。" };

    await prisma.propertyImage.delete({ where: { id: imageId } });

    // 保管先の削除は失敗しても処理を止めない（DBからは消えており、孤児ファイルが残るだけ）
    const removed = await deleteImage(toStoragePath(image.path));
    if (!removed.ok) {
      console.error(`保管先の画像を消せませんでした（image ${imageId}）: ${removed.reason}`);
    }

    revalidatePath("/admin/properties");
    revalidatePath(`/admin/properties/${image.propertyId}`);
    revalidatePath("/properties");
    revalidatePath(`/property/${image.propertyId}`);
    await recordAudit(auth, {
      action: "IMAGE_DELETE",
      targetType: "PROPERTY",
      targetIds: [image.propertyId],
      summary: `画像ID ${image.id}`,
    });
    return { success: true as const };
  } catch (error) {
    return reportError("deletePropertyImage", error, "画像を削除できませんでした。");
  }
}

/**
 * 物件の画像を並べ替える（管理者のみ）。物件詳細のドラッグ操作から使う。
 * orderedImageIds は画面に並んでいる順の画像ID。保管先のファイルは動かさず、sortOrder だけを入れ替える。
 */
export async function reorderPropertyImages(propertyId: number, orderedImageIds: number[]) {
  const auth = await requireAdmin();
  if (!auth.ok) return { success: false as const, error: authErrorMessage(auth.reason) };

  try {
    const current = await prisma.propertyImage.findMany({
      where: { propertyId },
      select: { id: true, sortOrder: true },
    });
    if (current.length === 0) return { success: false as const, error: "画像が見つかりません。" };

    const plan = planImageReorder(current, orderedImageIds);
    if (!plan.ok) return { success: false as const, error: plan.reason };
    if (plan.updates.length === 0) return { success: true as const };

    await prisma.$transaction(
      plan.updates.map((u) =>
        prisma.propertyImage.update({
          where: { id: u.id, propertyId },
          data: { sortOrder: u.sortOrder },
        })
      )
    );

    revalidatePath("/admin/properties");
    revalidatePath(`/admin/properties/${propertyId}`);
    revalidatePath("/properties");
    revalidatePath(`/property/${propertyId}`);
    await recordAudit(auth, {
      action: "IMAGE_REORDER",
      targetType: "PROPERTY",
      targetIds: [propertyId],
      count: plan.updates.length,
      summary: `並び（画像ID）：${orderedImageIds.join(", ")}`,
    });
    return { success: true as const };
  } catch (error) {
    return reportError("reorderPropertyImages", error, "画像を並べ替えられませんでした。");
  }
}

/**
 * 画像の保管先が設定済みかどうか（管理者のみ）。
 * クライアントコンポーネントは process.env を読めないため、サーバー側で判定して返す。
 * S-01：設定の有無だけを返し、URLもキーも返さない。
 */
export async function isStorageReady() {
  const auth = await requireAdmin();
  if (!auth.ok) return { success: false as const, error: authErrorMessage(auth.reason) };
  return { success: true as const, ready: isStorageConfigured() };
}

/**
 * 保管先へ実際に接続して確かめる（管理者のみ）。アップロードせずに設定の誤りを切り分ける。
 * S-01：URLもキーも返さない。判定結果の文言だけ返す。
 */
export async function testStorage() {
  const auth = await requireAdmin();
  if (!auth.ok) return { success: false as const, error: authErrorMessage(auth.reason) };
  const result = await checkStorage();
  return { success: true as const, ...result };
}
