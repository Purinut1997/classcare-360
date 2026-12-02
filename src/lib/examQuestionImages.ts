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
