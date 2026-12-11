import { isDemoSession } from './auth';
import { convertImageToWebpWithStats, IMAGE_WEBP_PRESETS } from './imageOptimizer';
import {
  getDriveConnectionStatus,
  resolveAppFileUrl,
  uploadWorkspaceFile,
} from './storageGateway';
import { isSupabaseReady } from './supabaseClient';
import type { AppSessionContext } from '../types/core';
import type { ExamQuestionItem } from '../types/omr';

const previewUrlCache = new Map<string, string>();
const printableDataUrlCache = new Map<string, string>();
const onlineExamDataUrlCache = new Map<string, string>();

export function isSafeExamImageUrl(raw?: string | null): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('data:image/webp') ||
    trimmed.startsWith('data:image/png') ||
    trimmed.startsWith('data:image/jpeg') ||
    trimmed.startsWith('data:image/gif') ||
    trimmed.startsWith('https://')
  );
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('ไม่สามารถอ่านข้อมูลภาพได้'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('ไม่สามารถอ่านไฟล์ภาพได้'));
    reader.readAsDataURL(blob);
  });
}

export interface UploadExamQuestionImageResult {
  patch: Partial<ExamQuestionItem>;
  previewUrl: string;
  storageProvider: 'google_drive' | 'supabase' | 'local';
  savedPercent: number;
  optimizedBytes: number;
  driveConnected: boolean;
}

export async function uploadExamQuestionImage({
  file,
  examId,
  questionNumber,
  session,
}: {
  file: File;
  examId: string;
  questionNumber: number;
  session: AppSessionContext | null;
}): Promise<UploadExamQuestionImageResult> {
  const optimized = await convertImageToWebpWithStats(file, {
    ...IMAGE_WEBP_PRESETS.exam_figure,
    fallbackName: `q${questionNumber}`,
  });

  const webpFile = optimized.file;
  const localDataUrlPromise = readBlobAsDataUrl(webpFile);

  const workspaceId = session?.workspace?.id;
  const profileId = session?.profile?.id;
  if (!workspaceId || !profileId || !isSupabaseReady || isDemoSession(session)) {
    const dataUrl = await localDataUrlPromise;
    return {
      patch: {
        imageFileId: undefined,
        imageUrl: dataUrl,
        imageWidthPercent: 65,
        imageStorageProvider: 'local',
        imageFileName: webpFile.name,
        imageSizeBytes: optimized.optimizedBytes,
      },
      previewUrl: dataUrl,
      storageProvider: 'local',
      savedPercent: optimized.savedPercent,
      optimizedBytes: optimized.optimizedBytes,
      driveConnected: false,
    };
  }

  const safeExamStem = (examId || 'exam').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const storagePath = `workspaces/${workspaceId}/exam-questions/${safeExamStem}/q${questionNumber}-${Date.now()}.webp`;
  const metadata = {
    source: 'exam_question_figure',
    exam_id: examId,
    question_number: questionNumber,
  };

  let driveConnected = false;
  let stored = null as Awaited<ReturnType<typeof uploadWorkspaceFile>> | null;

  try {
    const status = await getDriveConnectionStatus(workspaceId);
    driveConnected = status.status === 'connected' && !status.bridgeUnavailable;
  } catch {
    driveConnected = false;
  }

  if (driveConnected) {
    try {
      stored = await uploadWorkspaceFile({
        category: 'omr_score_scan',
        fallbackBucket: 'evidence-files',
        file: webpFile,
        forceProvider: 'google_drive',
        metadata,
        ownerProfileId: profileId,
        privacyLevel: 'restricted',
        replaceKey: `exam_figure:${examId}:${questionNumber}`,
        storagePath,
        workspaceId,
      });
    } catch {
      stored = null;
    }
  }

  if (!stored) {
    stored = await uploadWorkspaceFile({
      category: 'omr_score_scan',
      fallbackBucket: 'evidence-files',
      file: webpFile,
      forceProvider: 'supabase',
      metadata,
      ownerProfileId: profileId,
      privacyLevel: 'restricted',
      replaceKey: `exam_figure:${examId}:${questionNumber}`,
      storagePath,
      workspaceId,
    });
  }

  const objectUrl = URL.createObjectURL(webpFile);
  previewUrlCache.set(stored.fileId, objectUrl);
  const dataUrl = await localDataUrlPromise;
  printableDataUrlCache.set(stored.fileId, dataUrl);

  return {
    patch: {
      imageFileId: stored.fileId,
      imageUrl: undefined,
      imageWidthPercent: 65,
      imageStorageProvider: stored.storageProvider,
      imageFileName: webpFile.name,
      imageSizeBytes: optimized.optimizedBytes,
    },
    previewUrl: objectUrl,
    storageProvider: stored.storageProvider,
    savedPercent: optimized.savedPercent,
    optimizedBytes: optimized.optimizedBytes,
    driveConnected,
  };
}

export async function resolveQuestionImageUrl(
  workspaceId: string | null | undefined,
  question: Pick<ExamQuestionItem, 'imageFileId' | 'imageUrl'>,
): Promise<string | null> {
  if (question.imageFileId) {
    const cached = previewUrlCache.get(question.imageFileId);
    if (cached) return cached;
    if (!workspaceId) return question.imageUrl || null;
    const resolved = await resolveAppFileUrl(workspaceId, question.imageFileId);
    if (resolved) {
      previewUrlCache.set(question.imageFileId, resolved);
      return resolved;
    }
  }
  return question.imageUrl || null;
}

export async function resolveQuestionImagesForPrint(
  workspaceId: string | null | undefined,
  questions: ExamQuestionItem[],
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    questions.map(async (q) => {
      if (!q.imageFileId && !q.imageUrl) return null;
      if (q.imageFileId) {
        const cachedDataUrl = printableDataUrlCache.get(q.imageFileId);
        if (cachedDataUrl) return [q.id, cachedDataUrl] as const;
      }

      const rawUrl = await resolveQuestionImageUrl(workspaceId, q);
      if (!rawUrl) return null;

      if (rawUrl.startsWith('data:image/')) {
        return [q.id, rawUrl] as const;
      }

      if (rawUrl.startsWith('blob:')) {
        try {
          const response = await fetch(rawUrl);
          const blob = await response.blob();
          const dataUrl = await readBlobAsDataUrl(blob);
          if (q.imageFileId) {
            printableDataUrlCache.set(q.imageFileId, dataUrl);
          }
          return [q.id, dataUrl] as const;
        } catch {
          return [q.id, rawUrl] as const;
        }
      }

      return [q.id, rawUrl] as const;
    }),
  );

  const result: Record<string, string> = {};
  entries.forEach((entry) => {
    if (entry && entry[1]) {
      result[entry[0]] = entry[1];
    }
  });
  return result;
}

function normalizeImageMime(
  blobType: string | null | undefined,
  fileName?: string | null,
): string {
  const clean = (blobType || '').split(';')[0].trim().toLowerCase();
  if (
    clean === 'image/webp' ||
    clean === 'image/png' ||
    clean === 'image/jpeg' ||
    clean === 'image/jpg' ||
    clean === 'image/gif'
  ) {
    return clean === 'image/jpg' ? 'image/jpeg' : clean;
  }

  const ext = (fileName || '').split('.').pop()?.trim().toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  return 'image/webp';
}

function getOnlineExamFallbackUrl(
  q: ExamQuestionItem,
  rawUrl?: string | null,
): string | null {
  if (q.imageFileId) {
    const printableCached = printableDataUrlCache.get(q.imageFileId);
    if (printableCached && isSafeExamImageUrl(printableCached)) {
      return printableCached.trim();
    }
  }
  return rawUrl && isSafeExamImageUrl(rawUrl) ? rawUrl.trim() : null;
}

export async function resolveQuestionImagesForOnlineExam(
  workspaceId: string | null | undefined,
  questions: ExamQuestionItem[],
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    questions.map(async (q) => {
      if (!q.imageFileId && !q.imageUrl) return null;
      const cacheKey = q.imageFileId || q.imageUrl || '';
      if (cacheKey) {
        const cachedDataUrl = onlineExamDataUrlCache.get(cacheKey);
        if (cachedDataUrl && isSafeExamImageUrl(cachedDataUrl)) {
          return [q.id, cachedDataUrl.trim()] as const;
        }
      }

      const rawUrl = await resolveQuestionImageUrl(workspaceId, q);
      if (!rawUrl) {
        const fallback = getOnlineExamFallbackUrl(q);
        return fallback ? ([q.id, fallback] as const) : null;
      }

      try {
        const response = await fetch(rawUrl);
        if (!response.ok) {
          const fallback = getOnlineExamFallbackUrl(q, rawUrl);
          return fallback ? ([q.id, fallback] as const) : null;
        }
        const blob = await response.blob();
        const safeMime = normalizeImageMime(blob.type, q.imageFileName);
        const normalizedBlob =
          blob.type === safeMime ? blob : new Blob([blob], { type: safeMime });
        const file = new File([normalizedBlob], q.imageFileName || `q${q.number}.webp`, {
          type: safeMime,
        });
        const optimized = await convertImageToWebpWithStats(file, {
          ...IMAGE_WEBP_PRESETS.online_exam_figure,
          fallbackName: `q${q.number}`,
        });
        const dataUrl = await readBlobAsDataUrl(optimized.file);
        if (!isSafeExamImageUrl(dataUrl)) {
          const fallback = getOnlineExamFallbackUrl(q, rawUrl);
          return fallback ? ([q.id, fallback] as const) : null;
        }
        if (cacheKey) {
          onlineExamDataUrlCache.set(cacheKey, dataUrl);
        }
        return [q.id, dataUrl] as const;
      } catch {
        const fallback = getOnlineExamFallbackUrl(q, rawUrl);
        return fallback ? ([q.id, fallback] as const) : null;
      }
    }),
  );

  const result: Record<string, string> = {};
  entries.forEach((entry) => {
    if (entry && entry[1]) {
      result[entry[0]] = entry[1];
    }
  });
  return result;
}
