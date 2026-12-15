import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.50.0';

type Action =
  | 'status'
  | 'get-auth-url'
  | 'exchange-code'
  | 'update-settings'
  | 'disconnect'
  | 'upload'
  | 'download'
  | 'download-batch'
  | 'delete'
  | 'cleanup-duplicates'
  | 'list-backups'
  | 'create-backup'
  | 'restore-backup'
  | 'cron-backup-all'
  | 'migrate-batch';

type DriveFolderCategory =
  | 'student_avatar'
  | 'home_visit'
  | 'attendance_leave'
  | 'behavior_portfolio'
  | 'omr_score_scan'
  | 'daily_brief'
  | 'health_doc'
  | 'savings_slip'
  | 'official_document'
  | 'workspace_backup';

const DRIVE_SCOPE =
  'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email';

const FOLDER_BY_CATEGORY: Record<DriveFolderCategory, string> = {
  student_avatar: '01_ภาพประจำตัวนักเรียน',
  home_visit: '02_เยี่ยมบ้านและดูแลช่วยเหลือ',
  attendance_leave: '03_ใบลาและหลักฐานเวลาเรียน',
  behavior_portfolio: '04_พฤติกรรมและเกียรติบัตรผลงาน',
  omr_score_scan: '05_สแกน_OMR_และใบคะแนน_AI',
  daily_brief: '06_กิจกรรมและรายงานประจำวัน',
  health_doc: '07_สุขภาพและเงินออม',
  savings_slip: '07_สุขภาพและเงินออม',
  official_document: '08_เอกสารราชการ_ปพ5_ปพ6',
  workspace_backup: '09_สำรองข้อมูลอัตโนมัติ',
};

const MIGRATABLE_BUCKETS = new Set([
  'home-visit-photos',
  'student-avatars',
  'daily-briefs',
  'evidence-files',
]);

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-silent',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
};

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function env(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required environment setting: ${name}`);
  return value;
}

function optionalEnv(name: string): string {
  return (Deno.env.get(name) || '').trim();
}

function toBase64(bytes: Uint8Array): string {
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    for (let j = 0; j < slice.length; j += 1) {
      binary += String.fromCharCode(slice[j]);
    }
  }
  return btoa(binary);
}

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveSecretKeyBytes(): Promise<Uint8Array> {
  const explicitKey = optionalEnv('GOOGLE_DRIVE_ENCRYPTION_KEY');
  if (explicitKey) {
    try {
      const raw = fromBase64(explicitKey);
      if (raw.byteLength === 32) return raw;
    } catch {
      // Fallback to SHA-256 derivation below if non-base64 secret string was provided
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(explicitKey));
    return new Uint8Array(digest);
  }
  const seed = `${env('SUPABASE_SERVICE_ROLE_KEY')}:classcare-google-drive-byos-v1`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
  return new Uint8Array(digest);
}

async function getAesKey() {
  const raw = await deriveSecretKeyBytes();
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function getHmacKey() {
  const raw = await deriveSecretKeyBytes();
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function encryptSecret(value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await getAesKey(),
    new TextEncoder().encode(value),
  );
  return `${toBase64(iv)}.${toBase64(new Uint8Array(encrypted))}`;
}

async function decryptSecret(value: string): Promise<string> {
  const [ivText, encryptedText] = value.split('.');
  if (!ivText || !encryptedText) throw new Error('Encrypted Drive credential is malformed');
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(ivText) },
    await getAesKey(),
    fromBase64(encryptedText),
  );
  return new TextDecoder().decode(plaintext);
}

interface SignedStatePayload {
  exp: number;
  nonce: string;
  profileId: string;
  redirectUri: string;
  workspaceId: string;
}

async function signState(payload: SignedStatePayload): Promise<string> {
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sigBuffer = await crypto.subtle.sign('HMAC', await getHmacKey(), new TextEncoder().encode(encoded));
  const sig = toBase64Url(new Uint8Array(sigBuffer));
  return `${encoded}.${sig}`;
}

async function verifyState(state: string): Promise<SignedStatePayload> {
  const [encoded, sig] = state.split('.');
  if (!encoded || !sig) throw new Error('OAuth state ไม่ถูกต้อง');
  const valid = await crypto.subtle.verify(
    'HMAC',
    await getHmacKey(),
    fromBase64(sig),
    new TextEncoder().encode(encoded),
  );
  if (!valid) throw new Error('ลายเซ็น OAuth state ไม่ผ่านการตรวจสอบ');
  const parsed = JSON.parse(new TextDecoder().decode(fromBase64(encoded))) as SignedStatePayload;
  if (!parsed.exp || Date.now() > parsed.exp) {
    throw new Error('ลิงก์เชื่อมต่อ Google Drive หมดอายุ กรุณากดเชื่อมต่อใหม่อีกครั้ง');
  }
  return parsed;
}

function getOAuthCredentials() {
  const clientId = optionalEnv('GOOGLE_DRIVE_CLIENT_ID');
  const clientSecret = optionalEnv('GOOGLE_DRIVE_CLIENT_SECRET');
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret),
  };
}

async function refreshAccessToken(refreshToken: string) {
  const { clientId, clientSecret, configured } = getOAuthCredentials();
  if (!configured) {
    throw new Error('ยังไม่ได้ตั้งค่า GOOGLE_DRIVE_CLIENT_ID / GOOGLE_DRIVE_CLIENT_SECRET บน Supabase Edge Function');
  }

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  const data = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !data.access_token) {
    const code = data.error || `http_${response.status}`;
    const err = new Error(data.error_description || data.error || 'ไม่สามารถต่ออายุสิทธิ์ Google Drive ได้');
    (err as Error & { oauthCode?: string }).oauthCode = code;
    throw err;
  }

  return data.access_token;
}

const driveAccessCache = new Map<
  string,
  { accessToken: string; conn: Record<string, unknown>; expiresAt: number }
>();

async function getValidWorkspaceDriveAccess(
  serviceClient: SupabaseClient,
  workspaceId: string,
  options?: { forceRefresh?: boolean },
) {
  if (!options?.forceRefresh) {
    const cached = driveAccessCache.get(workspaceId);
    if (cached && cached.expiresAt > Date.now()) {
      return { accessToken: cached.accessToken, conn: cached.conn };
    }
  }

  const [{ data: conn, error: connError }, { data: tokenRow, error: tokenError }] = await Promise.all([
    serviceClient.from('workspace_drive_connections').select('*').eq('workspace_id', workspaceId).maybeSingle(),
    serviceClient
      .from('workspace_drive_tokens')
      .select('encrypted_refresh_token')
      .eq('workspace_id', workspaceId)
      .maybeSingle(),
  ]);

  if (connError) throw connError;
  if (tokenError) throw tokenError;
  if (!conn || conn.status !== 'connected' || !tokenRow?.encrypted_refresh_token) {
    driveAccessCache.delete(workspaceId);
    throw new Error('โรงเรียนนี้ยังไม่ได้เชื่อมต่อ Google Drive หรือจำเป็นต้องเชื่อมต่อใหม่');
  }

  const refreshToken = await decryptSecret(tokenRow.encrypted_refresh_token);
  try {
    const accessToken = await refreshAccessToken(refreshToken);
    driveAccessCache.set(workspaceId, {
      accessToken,
      conn: conn as Record<string, unknown>,
      expiresAt: Date.now() + 45 * 60_000,
    });
    return { accessToken, conn };
  } catch (err) {
    driveAccessCache.delete(workspaceId);
    const oauthCode = (err as Error & { oauthCode?: string }).oauthCode || '';
    if (oauthCode === 'invalid_grant' || oauthCode === 'unauthorized_client') {
      await serviceClient
        .from('workspace_drive_connections')
        .update({
          last_error: 'สิทธิ์การเข้าถึง Google Drive หมดอายุหรือถูกยกเลิก กรุณากดเชื่อมต่อใหม่',
          status: 'reauth_required',
          updated_at: new Date().toISOString(),
        })
        .eq('workspace_id', workspaceId);
    }
    throw err;
  }
}

async function fetchDriveMediaWithRetry(
  serviceClient: SupabaseClient,
  workspaceId: string,
  externalFileId: string,
): Promise<Response> {
  const { accessToken } = await getValidWorkspaceDriveAccess(serviceClient, workspaceId);
  let driveRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(externalFileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );

  if (driveRes.status === 401) {
    await driveRes.body?.cancel().catch(() => null);
    const refreshed = await getValidWorkspaceDriveAccess(serviceClient, workspaceId, { forceRefresh: true });
    driveRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(externalFileId)}?alt=media`,
      { headers: { Authorization: `Bearer ${refreshed.accessToken}` } },
    );
  }

  return driveRes;
}

function escapeDriveQueryValue(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
}

async function ensureDriveFolder(
  accessToken: string,
  name: string,
  parentId?: string | null,
): Promise<{ id: string; webViewLink?: string }> {
  const parentFilter = parentId ? `'${escapeDriveQueryValue(parentId)}' in parents and ` : `'root' in parents and `;
  const q = `${parentFilter}name = '${escapeDriveQueryValue(name)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;

  const searchUrl = new URL('https://www.googleapis.com/drive/v3/files');
  searchUrl.searchParams.set('q', q);
  searchUrl.searchParams.set('fields', 'files(id,name,webViewLink)');
  searchUrl.searchParams.set('pageSize', '5');

  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (searchRes.ok) {
    const parsed = (await searchRes.json()) as {
      files?: Array<{ id: string; webViewLink?: string }>;
    };
    if (parsed.files && parsed.files.length > 0) {
      return { id: parsed.files[0].id, webViewLink: parsed.files[0].webViewLink };
    }
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mimeType: 'application/vnd.google-apps.folder',
      name,
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });

  if (!createRes.ok) {
    const errBody = await createRes.text().catch(() => '');
    throw new Error(`สร้างโฟลเดอร์ Google Drive ไม่สำเร็จ (${createRes.status}): ${errBody.slice(0, 180)}`);
  }

  const created = (await createRes.json()) as { id: string; webViewLink?: string };
  return { id: created.id, webViewLink: created.webViewLink };
}

async function fetchDriveAboutQuota(accessToken: string) {
  const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName,permissionId),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as {
    storageQuota?: { limit?: string; usage?: string; usageInDrive?: string; usageInDriveTrash?: string };
    user?: { displayName?: string; emailAddress?: string; permissionId?: string };
  };
}

function concatUint8Arrays(parts: Uint8Array[]): Uint8Array {
  const totalLength = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  parts.forEach((part) => {
    combined.set(part, offset);
    offset += part.byteLength;
  });
  return combined;
}

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/webp',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'application/pdf',
  'application/json',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const SAFE_INLINE_MIME_TYPES = new Set([
  'image/webp',
  'image/jpeg',
  'image/png',
  'image/gif',
  'application/pdf',
]);

const BLOCKED_UPLOAD_EXTENSIONS = /\.(html?|xhtml|svg|svgz|m?js|cjs|ts|tsx|jsx|php|sh|bat|cmd|exe|dll|msi)$/i;

function isAllowedRedirectUri(rawUri: string): boolean {
  try {
    const parsed = new URL(rawUri);
    const isLocalhost =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    const isProdPages =
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'classcare-360.pages.dev' ||
        parsed.hostname.endsWith('.classcare-360.pages.dev'));
    const extraAllowed = (Deno.env.get('ALLOWED_OAUTH_ORIGINS') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const isExtraAllowed = parsed.protocol === 'https:' && extraAllowed.includes(parsed.origin);

    return isLocalhost || isProdPages || isExtraAllowed;
  } catch {
    return false;
  }
}

async function uploadBinaryToDrive(
  accessToken: string,
  folderId: string,
  fileName: string,
  contentType: string,
  fileBytes: Uint8Array,
): Promise<{ id: string; size?: string; webViewLink?: string }> {
  const boundary = `classcare_drive_${crypto.randomUUID().replaceAll('-', '')}`;
  const encoder = new TextEncoder();
  const safeFileName = (fileName || 'file.webp').replace(/[\r\n"]/g, '_');
  const safeContentType = (contentType || 'application/octet-stream').replace(/[\r\n;]/g, '').trim() || 'application/octet-stream';

  const metadataPart = JSON.stringify({
    name: safeFileName,
    parents: [folderId],
  });

  const prefix = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n` +
      `--${boundary}\r\nContent-Type: ${safeContentType}\r\n\r\n`,
  );
  const suffix = encoder.encode(`\r\n--${boundary}--`);
  const multipartBody = concatUint8Arrays([prefix, fileBytes, suffix]);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    },
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`อัปโหลดไฟล์เข้า Google Drive ไม่สำเร็จ (${uploadRes.status}): ${errText.slice(0, 200)}`);
  }

  return (await uploadRes.json()) as { id: string; size?: string; webViewLink?: string };
}

async function deleteDriveFilePermanent(accessToken: string, externalFileId: string): Promise<void> {
  if (!externalFileId) return;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(externalFileId)}?supportsAllDrives=true`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  // 404 means already deleted on Google Drive; treat as clean success
  if (!res.ok && res.status !== 404) {
    const errText = await res.text().catch(() => '');
    throw new Error(`ลบไฟล์บน Google Drive ไม่สำเร็จ (${res.status}): ${errText.slice(0, 180)}`);
  }
}

interface PurgableAppFileRow {
  bucket: string;
  external_file_id: string | null;
  folder_category: string | null;
  id: string;
  metadata: Record<string, unknown> | null;
  replace_key?: string | null;
  size_bytes: number | null;
  storage_path: string;
  storage_provider: string | null;
  workspace_id: string;
}

async function purgeAppFileRow(
  serviceClient: SupabaseClient,
  accessToken: string | null,
  workspaceId: string,
  row: PurgableAppFileRow,
  reason: string,
): Promise<number> {
  if (row.workspace_id !== workspaceId) {
    throw new Error('ไม่มีสิทธิ์ลบไฟล์ข้ามโรงเรียน');
  }

  if (row.storage_provider === 'google_drive' && row.external_file_id) {
    if (!accessToken) {
      throw new Error('ไม่พบสิทธิ์เข้าถึง Google Drive สำหรับลบไฟล์เก่า');
    }
    await deleteDriveFilePermanent(accessToken, row.external_file_id);
  } else if (row.bucket && row.storage_path) {
    await serviceClient.storage.from(row.bucket).remove([row.storage_path]);
  }

  const nowIso = new Date().toISOString();
  const nextMetadata = {
    ...(row.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
    purge_reason: reason,
    purged_from_storage_at: nowIso,
  };

  await serviceClient
    .from('app_files')
    .update({
      deleted_at: nowIso,
      metadata: nextMetadata,
    })
    .eq('id', row.id)
    .eq('workspace_id', workspaceId);

  return typeof row.size_bytes === 'number' && Number.isFinite(row.size_bytes) ? row.size_bytes : 0;
}

async function findReclaimableFiles(
  serviceClient: SupabaseClient,
  workspaceId: string,
): Promise<PurgableAppFileRow[]> {
  let fileQuery = await serviceClient
    .from('app_files')
    .select('id,workspace_id,bucket,storage_path,folder_category,storage_provider,external_file_id,size_bytes,metadata,replace_key,created_at')
    .eq('workspace_id', workspaceId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(2500);

  if (fileQuery.error && /replace_key|42703|PGRST204/i.test(`${fileQuery.error.code || ''} ${fileQuery.error.message || ''}`)) {
    fileQuery = await serviceClient
      .from('app_files')
      .select('id,workspace_id,bucket,storage_path,folder_category,storage_provider,external_file_id,size_bytes,metadata,created_at')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(2500);
  }

  if (fileQuery.error || !fileQuery.data) return [];
  const rows = fileQuery.data as Array<PurgableAppFileRow & { created_at: string }>;
  if (!rows.length) return [];

  const [studentsRes, evidenceRes, briefRes] = await Promise.all([
    serviceClient
      .from('students')
      .select('id,avatar_file_id,metadata')
      .eq('workspace_id', workspaceId),
    serviceClient
      .from('student_evidence_files')
      .select('file_id,deleted_at')
      .eq('workspace_id', workspaceId),
    serviceClient
      .from('daily_brief_attachments')
      .select('file_id')
      .eq('workspace_id', workspaceId)
      .not('file_id', 'is', null),
  ]);

  const protectedIds = new Set<string>();
  const studentCurrentAvatar = new Map<string, string>();
  if (!studentsRes.error && studentsRes.data) {
    (studentsRes.data as Array<{ id: string; avatar_file_id?: string | null; metadata?: Record<string, unknown> | null }>).forEach((s) => {
      const currentAvatarId =
        s.avatar_file_id ||
        (s.metadata && typeof s.metadata.avatar_file_id === 'string' ? s.metadata.avatar_file_id : null);
      if (currentAvatarId) {
        protectedIds.add(currentAvatarId);
        studentCurrentAvatar.set(s.id, currentAvatarId);
      }
    });
  }

  const activeEvidenceIds = new Set<string>();
  const softDeletedEvidenceIds = new Set<string>();
  if (!evidenceRes.error && evidenceRes.data) {
    (evidenceRes.data as Array<{ file_id?: string | null; deleted_at?: string | null }>).forEach((ev) => {
      if (!ev.file_id) return;
      if (ev.deleted_at) {
        softDeletedEvidenceIds.add(ev.file_id);
      } else {
        activeEvidenceIds.add(ev.file_id);
        protectedIds.add(ev.file_id);
      }
    });
  }

  if (!briefRes.error && briefRes.data) {
    (briefRes.data as Array<{ file_id?: string | null }>).forEach((b) => {
      if (b.file_id) protectedIds.add(b.file_id);
    });
  }

  const reclaimableById = new Map<string, PurgableAppFileRow>();
  const seenByReplaceKey = new Set<string>();
  const seenHomeVisitKeys = new Set<string>();
  const seenAvatarStudents = new Set<string>();

  for (const row of rows) {
    if (row.folder_category === 'workspace_backup') continue;
    const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    const isProtected = protectedIds.has(row.id);

    if (softDeletedEvidenceIds.has(row.id) && !activeEvidenceIds.has(row.id) && !isProtected) {
      reclaimableById.set(row.id, row);
      continue;
    }

    const effectiveReplaceKey =
      (typeof row.replace_key === 'string' && row.replace_key.trim()) ||
      (typeof meta.replace_key === 'string' && meta.replace_key.trim()) ||
      '';

    if (effectiveReplaceKey) {
      const groupKey = `${row.folder_category || 'misc'}:${effectiveReplaceKey}`;
      if (seenByReplaceKey.has(groupKey) && !isProtected) {
        reclaimableById.set(row.id, row);
        continue;
      }
      seenByReplaceKey.add(groupKey);
    }

    if (row.folder_category === 'student_avatar' && typeof meta.student_id === 'string' && meta.student_id) {
      const currentAvatarId = studentCurrentAvatar.get(meta.student_id);
      if (currentAvatarId && row.id !== currentAvatarId && !isProtected) {
        reclaimableById.set(row.id, row);
        continue;
      }
      if (!currentAvatarId) {
        if (seenAvatarStudents.has(meta.student_id) && !isProtected) {
          reclaimableById.set(row.id, row);
          continue;
        }
        seenAvatarStudents.add(meta.student_id);
      }
    }

    if (
      row.folder_category === 'home_visit' &&
      typeof meta.student_id === 'string' &&
      meta.student_id &&
      typeof meta.photo_kind === 'string' &&
      meta.photo_kind
    ) {
      const hvKey = `${meta.student_id}:${meta.photo_kind}`;
      if (seenHomeVisitKeys.has(hvKey) && !isProtected) {
        reclaimableById.set(row.id, row);
        continue;
      }
      seenHomeVisitKeys.add(hvKey);
    }
  }

  return Array.from(reclaimableById.values());
}

async function resolveCategoryFolderId(
  serviceClient: SupabaseClient,
  accessToken: string,
  conn: Record<string, unknown>,
  workspaceId: string,
  category: DriveFolderCategory,
): Promise<{ folderId: string; rootFolderId: string; subfolders: Record<string, string> }> {
  let rootFolderId = typeof conn.root_folder_id === 'string' ? conn.root_folder_id : '';
  const subfolders =
    conn.subfolders_json && typeof conn.subfolders_json === 'object'
      ? { ...(conn.subfolders_json as Record<string, string>) }
      : {};

  if (!rootFolderId) {
    const { data: ws } = await serviceClient.from('workspaces').select('name').eq('id', workspaceId).maybeSingle();
    const rootName = `ClassCare 360 - ${ws?.name || 'School'}`;
    const root = await ensureDriveFolder(accessToken, rootName, null);
    rootFolderId = root.id;
  }

  const folderName = FOLDER_BY_CATEGORY[category] || FOLDER_BY_CATEGORY.behavior_portfolio;
  let targetFolderId = subfolders[folderName] || '';
  if (!targetFolderId) {
    const folder = await ensureDriveFolder(accessToken, folderName, rootFolderId);
    targetFolderId = folder.id;
    subfolders[folderName] = targetFolderId;
    await serviceClient
      .from('workspace_drive_connections')
      .update({
        root_folder_id: rootFolderId,
        subfolders_json: subfolders,
        updated_at: new Date().toISOString(),
      })
      .eq('workspace_id', workspaceId);
  }

  return { folderId: targetFolderId, rootFolderId, subfolders };
}

async function computeWorkspaceFileStats(serviceClient: SupabaseClient, workspaceId: string) {
  const { data: rows, error } = await serviceClient
    .from('app_files')
    .select('bucket,size_bytes,storage_provider')
    .eq('workspace_id', workspaceId)
    .is('deleted_at', null);

  if (error || !rows) {
    return {
      driveBytes: 0,
      driveCount: 0,
      migratableCount: 0,
      supabaseBytes: 0,
      supabaseCount: 0,
    };
  }

  let driveCount = 0;
  let driveBytes = 0;
  let supabaseCount = 0;
  let supabaseBytes = 0;
  let migratableCount = 0;

  rows.forEach((row) => {
    const size = typeof row.size_bytes === 'number' && Number.isFinite(row.size_bytes) ? row.size_bytes : 0;
    if (row.storage_provider === 'google_drive') {
      driveCount += 1;
      driveBytes += size;
    } else {
      supabaseCount += 1;
      supabaseBytes += size;
      if (MIGRATABLE_BUCKETS.has(String(row.bucket || ''))) {
        migratableCount += 1;
      }
    }
  });

  let reclaimableCount = 0;
  let reclaimableBytes = 0;
  try {
    const reclaimable = await findReclaimableFiles(serviceClient, workspaceId);
    reclaimableCount = reclaimable.length;
    reclaimableBytes = reclaimable.reduce(
      (sum, r) => sum + (typeof r.size_bytes === 'number' && Number.isFinite(r.size_bytes) ? r.size_bytes : 0),
      0,
    );
  } catch {
    reclaimableCount = 0;
    reclaimableBytes = 0;
  }

  return {
    driveBytes,
    driveCount,
    migratableCount,
    reclaimableBytes,
    reclaimableCount,
    supabaseBytes,
    supabaseCount,
  };
}

const WORKSPACE_BACKUP_TABLES: Array<{ table: string; onConflict: string; limit: number }> = [
  // Tier 1: core school structure & settings
  { table: 'classrooms', onConflict: 'id', limit: 500 },
  { table: 'students', onConflict: 'id', limit: 5000 },
  { table: 'student_guardians', onConflict: 'id', limit: 5000 },
  { table: 'workspace_schedule_settings', onConflict: 'workspace_id', limit: 20 },
  { table: 'school_calendar_days', onConflict: 'id', limit: 2000 },
  { table: 'message_templates', onConflict: 'id', limit: 500 },
  { table: 'automation_rules', onConflict: 'id', limit: 200 },
  // Tier 2: sessions, templates, exam definitions & accounts
  { table: 'attendance_sessions', onConflict: 'id', limit: 5000 },
  { table: 'score_assessments', onConflict: 'id', limit: 2000 },
  { table: 'savings_accounts', onConflict: 'id', limit: 5000 },
  { table: 'duty_tasks', onConflict: 'id', limit: 1000 },
  { table: 'duty_weeks', onConflict: 'id', limit: 1000 },
  { table: 'daily_school_briefs', onConflict: 'id', limit: 1000 },
  { table: 'omr_exam_templates', onConflict: 'id', limit: 1000 },
  { table: 'teacher_exams', onConflict: 'id', limit: 1000 },
  { table: 'online_exam_sessions', onConflict: 'id', limit: 1000 },
  // Tier 3: daily records, grades, savings, duties & submissions
  { table: 'attendance_records', onConflict: 'id', limit: 20000 },
  { table: 'student_leave_requests', onConflict: 'id', limit: 5000 },
  { table: 'score_entries', onConflict: 'id', limit: 20000 },
  { table: 'student_official_grades', onConflict: 'id', limit: 10000 },
  { table: 'behavior_records', onConflict: 'id', limit: 10000 },
  { table: 'student_health_records', onConflict: 'id', limit: 10000 },
  { table: 'student_growth_records', onConflict: 'id', limit: 10000 },
  { table: 'student_desirable_records', onConflict: 'id', limit: 5000 },
  { table: 'student_competency_records', onConflict: 'id', limit: 5000 },
  { table: 'student_activity_records', onConflict: 'id', limit: 5000 },
  { table: 'student_care_cases', onConflict: 'id', limit: 2000 },
  { table: 'student_home_visits', onConflict: 'id', limit: 2000 },
  { table: 'savings_transactions', onConflict: 'id', limit: 20000 },
  { table: 'duty_assignments', onConflict: 'id', limit: 20000 },
  { table: 'daily_brief_logs', onConflict: 'id', limit: 5000 },
  { table: 'online_exam_submissions', onConflict: 'id', limit: 10000 },
];

type BackupTrigger = 'manual' | 'auto_nightly' | 'pre_restore_safety';

async function timingSafeEqualStr(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

async function computeCronHmacHex(secret: string, ts: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`cc360-nightly-backup:${ts}`));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getBangkokTimestampForFilename(): string {
  const bangkokDate = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const yyyy = bangkokDate.getUTCFullYear();
  const mm = String(bangkokDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(bangkokDate.getUTCDate()).padStart(2, '0');
  const hh = String(bangkokDate.getUTCHours()).padStart(2, '0');
  const mi = String(bangkokDate.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}_${hh}-${mi}`;
}

async function safeFetchWorkspaceTable(
  serviceClient: SupabaseClient,
  table: string,
  workspaceId: string,
  limit: number,
): Promise<Array<Record<string, unknown>>> {
  try {
    const { data, error } = await serviceClient
      .from(table)
      .select('*')
      .eq('workspace_id', workspaceId)
      .limit(limit);
    if (error || !Array.isArray(data)) return [];
    return data as Array<Record<string, unknown>>;
  } catch {
    return [];
  }
}

async function resolveWorkspaceBackupOwner(
  serviceClient: SupabaseClient,
  workspaceId: string,
  preferredProfileId: string | null,
): Promise<string | null> {
  if (preferredProfileId) return preferredProfileId;
  const { data } = await serviceClient
    .from('workspace_memberships')
    .select('profile_id')
    .eq('workspace_id', workspaceId)
    .eq('status', 'active')
    .eq('role', 'teacher_owner')
    .limit(1)
    .maybeSingle();
  return (data?.profile_id as string | null) || null;
}

async function buildWorkspaceSnapshotServer(
  serviceClient: SupabaseClient,
  workspaceId: string,
  exportedBy: string,
  trigger: BackupTrigger,
) {
  const { data: wsRow } = await serviceClient
    .from('workspaces')
    .select('*')
    .eq('id', workspaceId)
    .maybeSingle();

  let safeWorkspaceRow: Record<string, unknown> | null = null;
  if (wsRow && typeof wsRow === 'object') {
    const cloned = { ...(wsRow as Record<string, unknown>) };
    delete cloned.gemini_api_key;
    if (cloned.settings && typeof cloned.settings === 'object') {
      const clonedSettings = { ...(cloned.settings as Record<string, unknown>) };
      delete clonedSettings.gemini_api_key;
      cloned.settings = clonedSettings;
    }
    safeWorkspaceRow = cloned;
  }

  const tableData: Record<string, Array<Record<string, unknown>>> = {};
  for (let i = 0; i < WORKSPACE_BACKUP_TABLES.length; i += 8) {
    const chunk = WORKSPACE_BACKUP_TABLES.slice(i, i + 8);
    const results = await Promise.all(
      chunk.map((def) => safeFetchWorkspaceTable(serviceClient, def.table, workspaceId, def.limit)),
    );
    chunk.forEach((def, idx) => {
      tableData[def.table] = results[idx];
    });
  }

  let totalRecords = 0;
  Object.values(tableData).forEach((rows) => {
    totalRecords += rows.length;
  });

  const counts = {
    attendance_records: tableData.attendance_records?.length || 0,
    behavior_records: tableData.behavior_records?.length || 0,
    classrooms: tableData.classrooms?.length || 0,
    duty_assignments: tableData.duty_assignments?.length || 0,
    omr_exam_templates: tableData.omr_exam_templates?.length || 0,
    savings_transactions: tableData.savings_transactions?.length || 0,
    score_entries: tableData.score_entries?.length || 0,
    student_desirable_records: tableData.student_desirable_records?.length || 0,
    student_health_records: tableData.student_health_records?.length || 0,
    student_home_visits: tableData.student_home_visits?.length || 0,
    students: tableData.students?.length || 0,
    total_records: totalRecords,
  };

  return {
    backup_trigger: trigger,
    counts,
    exported_at: new Date().toISOString(),
    exported_by: exportedBy,
    schema_version: 'classcare-360-workspace-backup-v3',
    workspace: safeWorkspaceRow,
    ...tableData,
  };
}

async function uploadWorkspaceBackupToDrive(
  serviceClient: SupabaseClient,
  workspaceId: string,
  preferredProfileId: string | null,
  trigger: BackupTrigger,
  exportedBy: string,
  retentionAutoCount = 30,
) {
  const { accessToken, conn } = await getValidWorkspaceDriveAccess(serviceClient, workspaceId);
  const { folderId } = await resolveCategoryFolderId(serviceClient, accessToken, conn, workspaceId, 'workspace_backup');
  const actorProfileId = await resolveWorkspaceBackupOwner(serviceClient, workspaceId, preferredProfileId);

  const snapshot = await buildWorkspaceSnapshotServer(serviceClient, workspaceId, exportedBy, trigger);
  const schoolNameRaw = String(
    snapshot.workspace?.school_name || snapshot.workspace?.name || conn.root_folder_name || 'school',
  );
  const safeSchool =
    schoolNameRaw.replace(/^ClassCare\s*360\s*-\s*/i, '').replace(/[^a-zA-Z0-9ก-๙_-]+/g, '_').slice(0, 36) ||
    'school';
  const prefix =
    trigger === 'auto_nightly'
      ? 'auto-backup'
      : trigger === 'pre_restore_safety'
        ? 'pre-restore-safety'
        : 'backup';
  const fileName = `classcare-${prefix}-${safeSchool}-${getBangkokTimestampForFilename()}.json`;
  const fileBytes = new TextEncoder().encode(JSON.stringify(snapshot));

  const driveFile = await uploadBinaryToDrive(accessToken, folderId, fileName, 'application/json', fileBytes);
  const webViewLink =
    driveFile.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(driveFile.id)}/view`;
  const storagePath = `${workspaceId}/workspace_backup/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${fileName}`;

  const { data: fileRow, error: insertError } = await serviceClient
    .from('app_files')
    .insert({
      bucket: 'evidence-files',
      content_type: 'application/json',
      external_file_id: driveFile.id,
      external_folder_id: folderId,
      external_web_view_link: webViewLink,
      folder_category: 'workspace_backup',
      metadata: {
        backup_trigger: trigger,
        classroom_count: snapshot.counts.classrooms,
        counts: snapshot.counts,
        drive_folder_name: FOLDER_BY_CATEGORY.workspace_backup,
        schema_version: snapshot.schema_version,
        storage_provider: 'google_drive',
        student_count: snapshot.counts.students,
        total_records: snapshot.counts.total_records,
      },
      original_filename: fileName,
      owner_profile_id: actorProfileId,
      privacy_level: 'restricted',
      size_bytes: fileBytes.byteLength,
      storage_path: storagePath,
      storage_provider: 'google_drive',
      workspace_id: workspaceId,
    })
    .select('id,original_filename,size_bytes,external_web_view_link,created_at')
    .single();

  if (insertError || !fileRow) throw insertError || new Error('บันทึกข้อมูลสำรองลง app_files ไม่สำเร็จ');

  let prunedCount = 0;
  if (trigger === 'auto_nightly' && retentionAutoCount > 0) {
    const { data: existingBackups } = await serviceClient
      .from('app_files')
      .select('id,workspace_id,bucket,storage_path,folder_category,storage_provider,external_file_id,size_bytes,metadata,created_at')
      .eq('workspace_id', workspaceId)
      .eq('folder_category', 'workspace_backup')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(120);

    const autoRows = (existingBackups || []).filter((row) => {
      const meta = row.metadata && typeof row.metadata === 'object' ? (row.metadata as Record<string, unknown>) : {};
      return meta.backup_trigger === 'auto_nightly';
    });

    for (const staleRow of autoRows.slice(retentionAutoCount)) {
      try {
        await purgeAppFileRow(
          serviceClient,
          accessToken,
          workspaceId,
          staleRow as PurgableAppFileRow,
          'nightly_backup_retention',
        );
        prunedCount += 1;
      } catch {
        // Best-effort retention cleanup
      }
    }
  }

  await serviceClient.from('audit_logs').insert({
    action: 'workspace_backup_exported',
    actor_profile_id: actorProfileId,
    entity_id: workspaceId,
    entity_table: 'workspaces',
    metadata: {
      counts: snapshot.counts,
      destination: 'google_drive',
      file_id: fileRow.id,
      file_name: fileName,
      pruned_count: prunedCount,
      schema_version: snapshot.schema_version,
      size_bytes: fileRow.size_bytes,
      trigger,
    },
    risk_level: 'normal',
    workspace_id: workspaceId,
  });

  return {
    counts: snapshot.counts,
    exportedAt: snapshot.exported_at,
    fileId: fileRow.id,
    fileName,
    prunedCount,
    sizeBytes: fileRow.size_bytes || fileBytes.byteLength,
    webViewLink,
  };
}

function sanitizeBackupRecordForWorkspace(
  row: Record<string, unknown>,
  workspaceId: string,
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = v;
  }
  clean.workspace_id = workspaceId;
  return clean;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);

  try {
    const authorization = request.headers.get('Authorization');
    const jwt = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

    const supabaseUrl = env('SUPABASE_URL');
    const anonKey = env('SUPABASE_ANON_KEY');
    const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY');

    const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = body.action as Action | undefined;

    // Server-to-server scheduled auto-backup across all opted-in schools
    if (action === 'cron-backup-all') {
      const cronTs = (request.headers.get('x-drive-cron-ts') || '').trim();
      const cronSig = (request.headers.get('x-drive-cron-sig') || '').trim().toLowerCase();
      const cronBaseSecret = optionalEnv('GOOGLE_DRIVE_CLIENT_SECRET');

      let isHmacAuthorized = false;
      if (cronTs && cronSig && cronBaseSecret && /^\d+$/.test(cronTs)) {
        const tsNum = Number(cronTs);
        const nowSec = Math.floor(Date.now() / 1000);
        if (Number.isFinite(tsNum) && Math.abs(nowSec - tsNum) <= 300) {
          const expectedSig = await computeCronHmacHex(cronBaseSecret, cronTs);
          isHmacAuthorized = await timingSafeEqualStr(cronSig, expectedSig);
        }
      }

      const isServiceRole = Boolean(jwt) && (await timingSafeEqualStr(jwt!, serviceRoleKey));
      if (!isHmacAuthorized && !isServiceRole) {
        return respond({ error: 'Unauthorized scheduled backup trigger' }, 401);
      }

      const targetWorkspaceId =
        typeof body.workspaceId === 'string' && body.workspaceId.trim() ? body.workspaceId.trim() : null;

      let connQuery = serviceClient
        .from('workspace_drive_connections')
        .select('workspace_id,google_email')
        .eq('status', 'connected')
        .eq('auto_backup_enabled', true)
        .limit(100);

      if (targetWorkspaceId) {
        connQuery = connQuery.eq('workspace_id', targetWorkspaceId);
      }

      const { data: eligibleConns, error: connQueryError } = await connQuery;
      if (connQueryError) throw connQueryError;

      const results: Array<{
        error?: string;
        fileName?: string;
        googleEmail?: string | null;
        ok: boolean;
        prunedCount?: number;
        sizeBytes?: number;
        totalRecords?: number;
        workspaceId: string;
      }> = [];

      for (const conn of eligibleConns || []) {
        const wsId = String(conn.workspace_id || '');
        if (!wsId) continue;
        try {
          const uploaded = await uploadWorkspaceBackupToDrive(
            serviceClient,
            wsId,
            null,
            'auto_nightly',
            'system-auto-backup',
            30,
          );
          results.push({
            fileName: uploaded.fileName,
            googleEmail: (conn.google_email as string | null) || null,
            ok: true,
            prunedCount: uploaded.prunedCount,
            sizeBytes: uploaded.sizeBytes,
            totalRecords: uploaded.counts.total_records,
            workspaceId: wsId,
          });
        } catch (err) {
          results.push({
            error: err instanceof Error ? err.message : 'auto_backup_failed',
            googleEmail: (conn.google_email as string | null) || null,
            ok: false,
            workspaceId: wsId,
          });
        }
      }

      const succeeded = results.filter((r) => r.ok).length;
      const failed = results.filter((r) => !r.ok).length;

      return respond({
        failed,
        ok: true,
        ranAt: new Date().toISOString(),
        results,
        succeeded,
        totalEligible: results.length,
      });
    }

    if (!jwt) return respond({ error: 'กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง' }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    });

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser(jwt);
    if (authError || !user) return respond({ error: 'ยืนยันตัวตนไม่สำเร็จ กรุณาเข้าสู่ระบบใหม่' }, 401);

    const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : '';

    const allowedActions: Action[] = [
      'status',
      'get-auth-url',
      'exchange-code',
      'update-settings',
      'disconnect',
      'upload',
      'download',
      'download-batch',
      'delete',
      'cleanup-duplicates',
      'list-backups',
      'create-backup',
      'restore-backup',
      'migrate-batch',
    ];

    if (!workspaceId || !action || !allowedActions.includes(action)) {
      return respond({ error: 'ข้อมูลคำขอไม่ครบหรือไม่รองรับคำสั่งนี้' }, 400);
    }

    // Check caller authority in this workspace or superadmin_profiles
    const [{ data: superadminRow }, { data: membership, error: memberError }] = await Promise.all([
      serviceClient
        .from('superadmin_profiles')
        .select('profile_id,is_active')
        .eq('profile_id', user.id)
        .eq('is_active', true)
        .maybeSingle(),
      serviceClient
        .from('workspace_memberships')
        .select('role,status')
        .eq('workspace_id', workspaceId)
        .eq('profile_id', user.id)
        .eq('status', 'active')
        .maybeSingle(),
    ]);

    if (memberError) throw memberError;
    const isSuperadmin = Boolean(superadminRow);
    const role = membership?.role || null;

    if (!isSuperadmin && !membership) {
      return respond({ error: 'บัญชีนี้ไม่ได้เป็นสมาชิกของโรงเรียนที่เลือก' }, 403);
    }

    const isOwner = isSuperadmin || role === 'teacher_owner';
    const isTeacher = isOwner || role === 'teacher_member';

    if (['get-auth-url', 'exchange-code', 'update-settings', 'disconnect', 'migrate-batch', 'cleanup-duplicates', 'create-backup', 'restore-backup'].includes(action) && !isOwner) {
      return respond({ error: 'เฉพาะเจ้าของพื้นที่โรงเรียน (teacher_owner) เท่านั้นที่ตั้งค่า สำรอง หรือกู้คืนข้อมูล Google Drive ได้' }, 403);
    }
    if (['upload', 'delete', 'list-backups'].includes(action) && !isTeacher) {
      return respond({ error: 'ต้องมีสิทธิ์ครูผู้สอนในโรงเรียนจึงจะจัดการไฟล์ได้' }, 403);
    }

    const oauthCreds = getOAuthCredentials();

    // ------------------------------------------------------------------
    // ACTION: STATUS
    // ------------------------------------------------------------------
    if (action === 'status') {
      const [{ data: conn }, fileStats] = await Promise.all([
        serviceClient.from('workspace_drive_connections').select('*').eq('workspace_id', workspaceId).maybeSingle(),
        computeWorkspaceFileStats(serviceClient, workspaceId),
      ]);

      let nextStatus = conn?.status || 'disconnected';
      let quota = (conn?.storage_quota_json as Record<string, unknown> | undefined) || null;
      let lastError = conn?.last_error || null;

      // Refresh live quota gracefully when connected & stale (> 15 mins)
      if (conn && conn.status === 'connected' && oauthCreds.configured) {
        const lastSyncedMs = conn.last_synced_at ? Date.parse(String(conn.last_synced_at)) : 0;
        const stale = !lastSyncedMs || Date.now() - lastSyncedMs > 15 * 60 * 1000;
        if (stale) {
          try {
            const { accessToken } = await getValidWorkspaceDriveAccess(serviceClient, workspaceId);
            const about = await fetchDriveAboutQuota(accessToken);
            if (about?.storageQuota) {
              quota = about.storageQuota;
              await serviceClient
                .from('workspace_drive_connections')
                .update({
                  google_email: about.user?.emailAddress || conn.google_email,
                  last_error: null,
                  last_synced_at: new Date().toISOString(),
                  storage_quota_json: about.storageQuota,
                  updated_at: new Date().toISOString(),
                })
                .eq('workspace_id', workspaceId);
              lastError = null;
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : 'ไม่สามารถซิงก์ข้อมูล Google Drive';
            lastError = message;
            const { data: refreshedConn } = await serviceClient
              .from('workspace_drive_connections')
              .select('status')
              .eq('workspace_id', workspaceId)
              .maybeSingle();
            if (refreshedConn?.status) nextStatus = refreshedConn.status;
          }
        }
      }

      return respond({
        autoBackupEnabled: Boolean(conn?.auto_backup_enabled),
        autoReplaceOldFiles: conn
          ? typeof conn.auto_replace_old_files === 'boolean'
            ? conn.auto_replace_old_files
            : true
          : true,
        autoRouteUploads: conn ? Boolean(conn.auto_route_uploads) : true,
        connectedAt: conn?.connected_at || null,
        fileStats,
        googleEmail: conn?.google_email || null,
        lastError,
        lastSyncedAt: conn?.last_synced_at || null,
        oauthConfigured: oauthCreds.configured,
        rootFolderId: conn?.root_folder_id || null,
        rootFolderName: conn?.root_folder_name || null,
        status: nextStatus,
        storageQuota: quota,
        subfolders: conn?.subfolders_json || {},
      });
    }

    // ------------------------------------------------------------------
    // ACTION: GET-AUTH-URL
    // ------------------------------------------------------------------
    if (action === 'get-auth-url') {
      if (!oauthCreds.configured) {
        return respond(
          {
            error:
              'ยังไม่ได้ตั้งค่า GOOGLE_DRIVE_CLIENT_ID และ GOOGLE_DRIVE_CLIENT_SECRET ใน Supabase Edge Function Secrets',
          },
          400,
        );
      }

      const redirectUri = typeof body.redirectUri === 'string' ? body.redirectUri.trim() : '';
      if (!redirectUri || !isAllowedRedirectUri(redirectUri)) {
        return respond({ error: 'Redirect URI ไม่ถูกต้องหรือไม่อยู่ในโดเมนที่อนุญาต' }, 400);
      }

      const state = await signState({
        exp: Date.now() + 10 * 60 * 1000,
        nonce: crypto.randomUUID(),
        profileId: user.id,
        redirectUri,
        workspaceId,
      });

      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('access_type', 'offline');
      authUrl.searchParams.set('client_id', oauthCreds.clientId);
      authUrl.searchParams.set('include_granted_scopes', 'true');
      authUrl.searchParams.set('prompt', 'select_account consent');
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', DRIVE_SCOPE);
      authUrl.searchParams.set('state', state);

      return respond({ authUrl: authUrl.toString() });
    }

    // ------------------------------------------------------------------
    // ACTION: EXCHANGE-CODE
    // ------------------------------------------------------------------
    if (action === 'exchange-code') {
      if (!oauthCreds.configured) {
        return respond({ error: 'Google Drive OAuth secrets ยังไม่ได้ตั้งค่า' }, 400);
      }
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      const rawState = typeof body.state === 'string' ? body.state.trim() : '';
      if (!code || !rawState) {
        return respond({ error: 'ไม่พบ authorization code หรือ state จาก Google' }, 400);
      }

      const verifiedState = await verifyState(rawState);
      if (verifiedState.workspaceId !== workspaceId || verifiedState.profileId !== user.id) {
        return respond({ error: 'OAuth state ไม่ตรงกับโรงเรียนหรือผู้ใช้ปัจจุบัน' }, 403);
      }

      const tokenParams = new URLSearchParams({
        client_id: oauthCreds.clientId,
        client_secret: oauthCreds.clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: verifiedState.redirectUri,
      });

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenParams.toString(),
      });
      const tokenData = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        error?: string;
        error_description?: string;
        refresh_token?: string;
        scope?: string;
      };

      if (!tokenRes.ok || !tokenData.access_token) {
        return respond(
          { error: tokenData.error_description || tokenData.error || 'แลกสิทธิ์ Google OAuth Token ไม่สำเร็จ' },
          400,
        );
      }

      let refreshTokenToSave = tokenData.refresh_token || '';
      if (!refreshTokenToSave) {
        const { data: existingToken } = await serviceClient
          .from('workspace_drive_tokens')
          .select('encrypted_refresh_token')
          .eq('workspace_id', workspaceId)
          .maybeSingle();
        if (existingToken?.encrypted_refresh_token) {
          refreshTokenToSave = await decryptSecret(existingToken.encrypted_refresh_token);
        }
      }

      if (!refreshTokenToSave) {
        return respond(
          { error: 'Google ไม่ได้ส่ง Refresh Token กลับมา กรุณาลองกดเชื่อมต่อและกดยินยอมสิทธิ์ใหม่อีกครั้ง' },
          400,
        );
      }

      const accessToken = tokenData.access_token;
      const [{ data: wsRow }, about] = await Promise.all([
        serviceClient.from('workspaces').select('name').eq('id', workspaceId).maybeSingle(),
        fetchDriveAboutQuota(accessToken),
      ]);

      const rootFolderName = `ClassCare 360 - ${wsRow?.name || 'School'}`;
      const rootFolder = await ensureDriveFolder(accessToken, rootFolderName, null);

      const uniqueFolderNames = Array.from(new Set(Object.values(FOLDER_BY_CATEGORY)));
      const subfolderEntries = await Promise.all(
        uniqueFolderNames.map(async (folderName) => {
          const created = await ensureDriveFolder(accessToken, folderName, rootFolder.id);
          return [folderName, created.id] as const;
        }),
      );
      const subfoldersJson = Object.fromEntries(subfolderEntries);

      const nowIso = new Date().toISOString();
      const encryptedRefreshToken = await encryptSecret(refreshTokenToSave);

      const { error: tokenUpsertError } = await serviceClient.from('workspace_drive_tokens').upsert({
        encrypted_refresh_token: encryptedRefreshToken,
        token_scope: tokenData.scope || DRIVE_SCOPE,
        updated_at: nowIso,
        updated_by_profile_id: user.id,
        workspace_id: workspaceId,
      });
      if (tokenUpsertError) throw tokenUpsertError;

      const { error: connUpsertError } = await serviceClient.from('workspace_drive_connections').upsert(
        {
          auto_route_uploads: true,
          connected_at: nowIso,
          connected_by_profile_id: user.id,
          google_email: about?.user?.emailAddress || user.email || null,
          google_user_id: about?.user?.permissionId || null,
          last_error: null,
          last_synced_at: nowIso,
          root_folder_id: rootFolder.id,
          root_folder_name: rootFolderName,
          status: 'connected',
          storage_quota_json: about?.storageQuota || {},
          subfolders_json: subfoldersJson,
          updated_at: nowIso,
          workspace_id: workspaceId,
        },
        { onConflict: 'workspace_id' },
      );
      if (connUpsertError) throw connUpsertError;
      driveAccessCache.delete(workspaceId);

      await serviceClient.from('audit_logs').insert({
        action: 'google_drive_connected',
        actor_profile_id: user.id,
        entity_id: rootFolder.id,
        entity_table: 'workspace_drive_connections',
        metadata: {
          google_email: about?.user?.emailAddress || user.email || null,
          root_folder_name: rootFolderName,
        },
        risk_level: 'normal',
        workspace_id: workspaceId,
      });

      return respond({
        connected: true,
        googleEmail: about?.user?.emailAddress || user.email || null,
        rootFolderId: rootFolder.id,
        rootFolderName,
        subfolders: subfoldersJson,
      });
    }

    // ------------------------------------------------------------------
    // ACTION: UPDATE-SETTINGS
    // ------------------------------------------------------------------
    if (action === 'update-settings') {
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body.autoRouteUploads === 'boolean') updates.auto_route_uploads = body.autoRouteUploads;
      if (typeof body.autoBackupEnabled === 'boolean') updates.auto_backup_enabled = body.autoBackupEnabled;
      if (typeof body.autoReplaceOldFiles === 'boolean') updates.auto_replace_old_files = body.autoReplaceOldFiles;

      let { error } = await serviceClient
        .from('workspace_drive_connections')
        .update(updates)
        .eq('workspace_id', workspaceId);
      if (
        error &&
        typeof body.autoReplaceOldFiles === 'boolean' &&
        /auto_replace_old_files|42703|PGRST204/i.test(`${error.code || ''} ${error.message || ''}`)
      ) {
        const { auto_replace_old_files: _omit, ...fallbackUpdates } = updates;
        ({ error } = await serviceClient
          .from('workspace_drive_connections')
          .update(fallbackUpdates)
          .eq('workspace_id', workspaceId));
      }
      if (error) throw error;
      driveAccessCache.delete(workspaceId);

      return respond({ ok: true });
    }

    // ------------------------------------------------------------------
    // ACTION: DISCONNECT
    // ------------------------------------------------------------------
    if (action === 'disconnect') {
      try {
        const { data: existingTokenRow } = await serviceClient
          .from('workspace_drive_tokens')
          .select('encrypted_refresh_token')
          .eq('workspace_id', workspaceId)
          .maybeSingle();
        if (existingTokenRow?.encrypted_refresh_token) {
          const refreshToken = await decryptSecret(existingTokenRow.encrypted_refresh_token);
          if (refreshToken) {
            await fetch('https://oauth2.googleapis.com/revoke', {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({ token: refreshToken }).toString(),
            }).catch(() => null);
          }
        }
      } catch {
        // Best-effort revocation; proceed with local token purge regardless
      }

      await serviceClient.from('workspace_drive_tokens').delete().eq('workspace_id', workspaceId);
      const { error } = await serviceClient
        .from('workspace_drive_connections')
        .update({
          last_error: null,
          status: 'disconnected',
          updated_at: new Date().toISOString(),
        })
        .eq('workspace_id', workspaceId);
      if (error) throw error;
      driveAccessCache.delete(workspaceId);

      await serviceClient.from('audit_logs').insert({
        action: 'google_drive_disconnected',
        actor_profile_id: user.id,
        entity_table: 'workspace_drive_connections',
        metadata: {},
        risk_level: 'normal',
        workspace_id: workspaceId,
      });

      return respond({ status: 'disconnected' });
    }

    // ------------------------------------------------------------------
    // ACTION: UPLOAD
    // ------------------------------------------------------------------
    if (action === 'upload') {
      const category = (typeof body.category === 'string' ? body.category : 'behavior_portfolio') as DriveFolderCategory;
      const rawFileName = typeof body.fileName === 'string' && body.fileName.trim() ? body.fileName.trim() : `file-${Date.now()}.webp`;
      const fileName = rawFileName.replace(/[\r\n"]/g, '_');
      const rawContentType = typeof body.contentType === 'string' && body.contentType.trim() ? body.contentType.trim() : 'image/webp';
      const contentType = rawContentType.split(';')[0].trim().toLowerCase();
      const base64Data = typeof body.base64Data === 'string' ? body.base64Data : '';
      const fallbackBucket = typeof body.fallbackBucket === 'string' && body.fallbackBucket.trim() ? body.fallbackBucket.trim() : 'evidence-files';
      const rawStoragePath =
        typeof body.storagePath === 'string' && body.storagePath.trim()
          ? body.storagePath.trim()
          : `${workspaceId}/${category}/${crypto.randomUUID()}-${fileName}`;
      const storagePath =
        !rawStoragePath.includes('..') && rawStoragePath.startsWith(`${workspaceId}/`)
          ? rawStoragePath
          : `${workspaceId}/${category}/${crypto.randomUUID()}-${fileName}`;
      const privacyLevel =
        typeof body.privacyLevel === 'string' && ['public', 'private', 'restricted', 'sensitive'].includes(body.privacyLevel)
          ? body.privacyLevel
          : 'sensitive';
      const metadata = body.metadata && typeof body.metadata === 'object' ? (body.metadata as Record<string, unknown>) : {};
      const replaceKey = typeof body.replaceKey === 'string' && body.replaceKey.trim()
        ? body.replaceKey.trim()
        : typeof metadata.replace_key === 'string' && metadata.replace_key.trim()
          ? metadata.replace_key.trim()
          : null;

      if (BLOCKED_UPLOAD_EXTENSIONS.test(fileName) || !ALLOWED_UPLOAD_MIME_TYPES.has(contentType)) {
        return respond({ error: 'ไม่รองรับประเภทไฟล์นี้เพื่อความปลอดภัยของระบบ (อนุญาตเฉพาะรูปภาพ, PDF, JSON, CSV และเอกสารสำนักงาน)' }, 400);
      }

      if (!base64Data) {
        return respond({ error: 'ไม่มีข้อมูลไฟล์สำหรับอัปโหลด' }, 400);
      }

      if (base64Data.length > Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 1024) {
        return respond({ error: `ขนาดไฟล์ต้องไม่เกิน ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB` }, 400);
      }

      const fileBytes = fromBase64(base64Data);
      if (fileBytes.byteLength === 0 || fileBytes.byteLength > MAX_UPLOAD_BYTES) {
        return respond({ error: `ขนาดไฟล์ต้องไม่เกิน ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB` }, 400);
      }

      const { accessToken, conn } = await getValidWorkspaceDriveAccess(serviceClient, workspaceId);
      const { folderId } = await resolveCategoryFolderId(serviceClient, accessToken, conn, workspaceId, category);

      const driveFile = await uploadBinaryToDrive(accessToken, folderId, fileName, contentType, fileBytes);
      const driveWebViewLink =
        driveFile.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(driveFile.id)}/view`;

      const baseAppFileRow = {
        bucket: fallbackBucket,
        content_type: contentType,
        external_file_id: driveFile.id,
        external_folder_id: folderId,
        external_web_view_link: driveWebViewLink,
        folder_category: category,
        metadata: {
          ...metadata,
          drive_folder_name: FOLDER_BY_CATEGORY[category] || FOLDER_BY_CATEGORY.behavior_portfolio,
          ...(replaceKey ? { replace_key: replaceKey } : {}),
          storage_provider: 'google_drive',
        },
        original_filename: fileName,
        owner_profile_id: user.id,
        privacy_level: privacyLevel,
        size_bytes: fileBytes.byteLength,
        storage_path: storagePath,
        storage_provider: 'google_drive',
        workspace_id: workspaceId,
      };

      let insertRes = await serviceClient
        .from('app_files')
        .insert(replaceKey ? { ...baseAppFileRow, replace_key: replaceKey } : baseAppFileRow)
        .select('id,storage_path,external_file_id,external_folder_id,external_web_view_link,size_bytes')
        .single();

      if (
        insertRes.error &&
        replaceKey &&
        /replace_key|42703|PGRST204/i.test(`${insertRes.error.code || ''} ${insertRes.error.message || ''}`)
      ) {
        insertRes = await serviceClient
          .from('app_files')
          .insert(baseAppFileRow)
          .select('id,storage_path,external_file_id,external_folder_id,external_web_view_link,size_bytes')
          .single();
      }

      const fileRow = insertRes.data;
      const insertError = insertRes.error;

      if (insertError) throw insertError;

      return respond({
        contentType,
        externalFileId: fileRow.external_file_id,
        externalFolderId: fileRow.external_folder_id,
        externalWebViewLink: fileRow.external_web_view_link,
        fileId: fileRow.id,
        sizeBytes: fileRow.size_bytes,
        storagePath: fileRow.storage_path,
        storageProvider: 'google_drive',
      });
    }

    // ------------------------------------------------------------------
    // ACTION: DOWNLOAD (Private authenticated stream proxy)
    // ------------------------------------------------------------------
    if (action === 'download') {
      const fileId = typeof body.fileId === 'string' ? body.fileId.trim() : '';
      if (!fileId) return respond({ error: 'ไม่พบรหัสไฟล์ (fileId)' }, 400);

      const { data: fileRow, error: fileError } = await serviceClient
        .from('app_files')
        .select('id,workspace_id,owner_profile_id,folder_category,storage_provider,external_file_id,content_type,original_filename,deleted_at')
        .eq('id', fileId)
        .eq('workspace_id', workspaceId)
        .is('deleted_at', null)
        .maybeSingle();

      if (fileError) throw fileError;
      if (!fileRow || fileRow.storage_provider !== 'google_drive' || !fileRow.external_file_id) {
        return respond({ error: 'ไม่พบไฟล์บน Google Drive ในพื้นที่โรงเรียนนี้' }, 404);
      }

      if (fileRow.folder_category === 'workspace_backup' && !isOwner) {
        return respond({ error: 'เฉพาะเจ้าของพื้นที่โรงเรียนเท่านั้นที่เข้าถึงไฟล์สำรองข้อมูลได้' }, 403);
      }

      const isStaffOrViewer = isTeacher || role === 'viewer';
      if (!isStaffOrViewer && fileRow.owner_profile_id !== user.id) {
        const [{ data: avatarStudents }, { data: evidenceRows }] = await Promise.all([
          serviceClient
            .from('students')
            .select('id')
            .eq('workspace_id', workspaceId)
            .eq('avatar_file_id', fileRow.id)
            .limit(5),
          serviceClient
            .from('student_evidence_files')
            .select('student_id')
            .eq('workspace_id', workspaceId)
            .eq('file_id', fileRow.id)
            .not('student_id', 'is', null)
            .limit(5),
        ]);

        const candidateStudentIds = Array.from(
          new Set([
            ...(avatarStudents || []).map((s) => s.id),
            ...(evidenceRows || []).map((e) => e.student_id).filter(Boolean),
          ]),
        ) as string[];

        if (candidateStudentIds.length === 0) {
          return respond({ error: 'ไม่มีสิทธิ์เข้าถึงไฟล์นี้' }, 403);
        }

        const [{ data: guardianLink }, { data: studentLink }] = await Promise.all([
          serviceClient
            .from('student_guardians')
            .select('id')
            .eq('workspace_id', workspaceId)
            .eq('guardian_profile_id', user.id)
            .in('student_id', candidateStudentIds)
            .limit(1)
            .maybeSingle(),
          serviceClient
            .from('student_profile_links')
            .select('id')
            .eq('workspace_id', workspaceId)
            .eq('profile_id', user.id)
            .eq('status', 'active')
            .in('student_id', candidateStudentIds)
            .limit(1)
            .maybeSingle(),
        ]);

        if (!guardianLink && !studentLink) {
          return respond({ error: 'ไม่มีสิทธิ์เข้าถึงไฟล์ของนักเรียนคนอื่น' }, 403);
        }
      }

      const driveRes = await fetchDriveMediaWithRetry(serviceClient, workspaceId, fileRow.external_file_id);

      if (!driveRes.ok || !driveRes.body) {
        return respond({ error: `ไม่สามารถดึงไฟล์จาก Google Drive (${driveRes.status})` }, driveRes.status === 404 ? 404 : 502);
      }

      const safeName = (fileRow.original_filename || 'file').replace(/["\r\n]/g, '_');
      const normalizedMime = (fileRow.content_type || '').split(';')[0].trim().toLowerCase();
      const isSafeInline = SAFE_INLINE_MIME_TYPES.has(normalizedMime);

      return new Response(driveRes.body, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'private, max-age=1800',
          'Content-Disposition': `${isSafeInline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(safeName)}`,
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Content-Type': isSafeInline ? normalizedMime : 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // ------------------------------------------------------------------
    // ACTION: DOWNLOAD-BATCH (Parallel thumbnails/avatars for teachers)
    // ------------------------------------------------------------------
    if (action === 'download-batch') {
      const isStaffOrViewer = isTeacher || role === 'viewer';
      if (!isStaffOrViewer) {
        return respond({ error: 'โหมดโหลดภาพแบบกลุ่มเปิดให้เฉพาะบุคลากรของโรงเรียนเท่านั้น' }, 403);
      }

      const rawIds = Array.isArray(body.fileIds) ? body.fileIds : [];
      const fileIds = Array.from(
        new Set(rawIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())),
      ).slice(0, 20);

      if (fileIds.length === 0) {
        return respond({ files: {} });
      }

      const { data: fileRows, error: filesError } = await serviceClient
        .from('app_files')
        .select('id,folder_category,storage_provider,external_file_id,content_type,deleted_at')
        .eq('workspace_id', workspaceId)
        .in('id', fileIds)
        .is('deleted_at', null);

      if (filesError) throw filesError;

      const batchImageMimes = new Set(['image/webp', 'image/jpeg', 'image/png', 'image/gif']);
      const candidates = (fileRows || []).filter((row) => {
        const mime = (row.content_type || '').split(';')[0].trim().toLowerCase();
        return (
          row.storage_provider === 'google_drive' &&
          Boolean(row.external_file_id) &&
          row.folder_category !== 'workspace_backup' &&
          batchImageMimes.has(mime)
        );
      });

      if (candidates.length === 0) {
        return respond({ files: {} });
      }

      // Warm token cache once before parallel Drive media requests
      await getValidWorkspaceDriveAccess(serviceClient, workspaceId);

      const results = await Promise.all(
        candidates.map(async (row) => {
          try {
            const driveRes = await fetchDriveMediaWithRetry(serviceClient, workspaceId, String(row.external_file_id));
            if (!driveRes.ok) {
              await driveRes.body?.cancel().catch(() => null);
              return null;
            }
            const lenHeader = Number(driveRes.headers.get('content-length') || 0);
            if (lenHeader > 1_500_000) {
              await driveRes.body?.cancel().catch(() => null);
              return null;
            }
            const buf = await driveRes.arrayBuffer();
            if (buf.byteLength === 0 || buf.byteLength > 1_500_000) return null;
            const mime = (row.content_type || '').split(';')[0].trim().toLowerCase() || 'image/webp';
            return {
              contentType: mime,
              dataBase64: toBase64(new Uint8Array(buf)),
              id: row.id as string,
            };
          } catch {
            return null;
          }
        }),
      );

      const files: Record<string, { contentType: string; dataBase64: string }> = {};
      results.forEach((entry) => {
        if (entry) {
          files[entry.id] = {
            contentType: entry.contentType,
            dataBase64: entry.dataBase64,
          };
        }
      });

      return respond({ files });
    }

    // ------------------------------------------------------------------
    // ACTION: DELETE (Safely remove superseded or deleted file from Drive & Supabase Storage)
    // ------------------------------------------------------------------
    if (action === 'delete') {
      const targetFileId = typeof body.fileId === 'string' && body.fileId.trim() ? body.fileId.trim() : null;
      const keepFileId = typeof body.keepFileId === 'string' && body.keepFileId.trim() ? body.keepFileId.trim() : null;
      const replaceKey = typeof body.replaceKey === 'string' && body.replaceKey.trim() ? body.replaceKey.trim() : null;
      const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : null;
      const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'replaced_or_deleted';

      if (!targetFileId && !replaceKey) {
        return respond({ error: 'ต้องระบุ fileId หรือ replaceKey' }, 400);
      }

      const candidatesMap = new Map<string, PurgableAppFileRow>();

      if (targetFileId && targetFileId !== keepFileId) {
        const { data: exactRow } = await serviceClient
          .from('app_files')
          .select('id,workspace_id,bucket,storage_path,folder_category,storage_provider,external_file_id,size_bytes,metadata')
          .eq('id', targetFileId)
          .eq('workspace_id', workspaceId)
          .is('deleted_at', null)
          .maybeSingle();
        if (exactRow) {
          candidatesMap.set(exactRow.id, exactRow as PurgableAppFileRow);
        }
      }

      if (replaceKey) {
        let byKeyQuery = serviceClient
          .from('app_files')
          .select('id,workspace_id,bucket,storage_path,folder_category,storage_provider,external_file_id,size_bytes,metadata,replace_key')
          .eq('workspace_id', workspaceId)
          .is('deleted_at', null);
        if (category) byKeyQuery = byKeyQuery.eq('folder_category', category);
        const byKeyRes = await byKeyQuery.eq('replace_key', replaceKey).limit(50);

        let keyRows = byKeyRes.data as PurgableAppFileRow[] | null;
        if (byKeyRes.error && /replace_key|42703|PGRST204/i.test(`${byKeyRes.error.code || ''} ${byKeyRes.error.message || ''}`)) {
          let metaQuery = serviceClient
            .from('app_files')
            .select('id,workspace_id,bucket,storage_path,folder_category,storage_provider,external_file_id,size_bytes,metadata')
            .eq('workspace_id', workspaceId)
            .is('deleted_at', null)
            .contains('metadata', { replace_key: replaceKey });
          if (category) metaQuery = metaQuery.eq('folder_category', category);
          const metaRes = await metaQuery.limit(50);
          keyRows = metaRes.data as PurgableAppFileRow[] | null;
        }

        (keyRows || []).forEach((row) => {
          if (row.id !== keepFileId) {
            candidatesMap.set(row.id, row);
          }
        });
      }

      const candidates = Array.from(candidatesMap.values()).filter((row) => {
        if (row.folder_category === 'workspace_backup' && !isOwner) return false;
        return row.id !== keepFileId;
      });

      if (candidates.length === 0) {
        return respond({ deletedCount: 0, bytesFreed: 0 });
      }

      let driveAccessToken: string | null = null;
      if (candidates.some((c) => c.storage_provider === 'google_drive' && c.external_file_id)) {
        try {
          const auth = await getValidWorkspaceDriveAccess(serviceClient, workspaceId);
          driveAccessToken = auth.accessToken;
        } catch {
          driveAccessToken = null;
        }
      }

      let deletedCount = 0;
      let bytesFreed = 0;
      for (const candidate of candidates) {
        try {
          if (candidate.storage_provider === 'google_drive' && candidate.external_file_id && !driveAccessToken) {
            continue;
          }
          bytesFreed += await purgeAppFileRow(serviceClient, driveAccessToken, workspaceId, candidate, reason);
          deletedCount += 1;
        } catch {
          // Best-effort purge per candidate; never break caller UX
        }
      }

      return respond({ deletedCount, bytesFreed });
    }

    // ------------------------------------------------------------------
    // ACTION: CLEANUP-DUPLICATES (Reclaim space from superseded/soft-deleted Drive & Storage files)
    // ------------------------------------------------------------------
    if (action === 'cleanup-duplicates') {
      const limit = Math.max(1, Math.min(50, Number(body.limit) || 25));
      const allReclaimable = await findReclaimableFiles(serviceClient, workspaceId);
      const batch = allReclaimable.slice(0, limit);

      let driveAccessToken: string | null = null;
      if (batch.some((c) => c.storage_provider === 'google_drive' && c.external_file_id)) {
        const auth = await getValidWorkspaceDriveAccess(serviceClient, workspaceId);
        driveAccessToken = auth.accessToken;
      }

      let cleaned = 0;
      let bytesFreed = 0;
      let failed = 0;

      for (const candidate of batch) {
        try {
          bytesFreed += await purgeAppFileRow(
            serviceClient,
            driveAccessToken,
            workspaceId,
            candidate,
            'duplicate_cleanup',
          );
          cleaned += 1;
        } catch {
          failed += 1;
        }
      }

      const remaining = Math.max(0, allReclaimable.length - batch.length);

      if (cleaned > 0) {
        await serviceClient.from('audit_logs').insert({
          action: 'google_drive_duplicates_cleaned',
          actor_profile_id: user.id,
          entity_table: 'app_files',
          metadata: { bytes_freed: bytesFreed, cleaned, failed },
          risk_level: 'normal',
          workspace_id: workspaceId,
        });
      }

      return respond({ cleaned, bytesFreed, failed, remaining });
    }

    // ------------------------------------------------------------------
    // ACTION: LIST-BACKUPS
    // ------------------------------------------------------------------
    if (action === 'list-backups') {
      const { data: backups, error } = await serviceClient
        .from('app_files')
        .select('id,original_filename,size_bytes,storage_provider,external_web_view_link,created_at,metadata')
        .eq('workspace_id', workspaceId)
        .eq('folder_category', 'workspace_backup')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(35);

      if (error) throw error;
      return respond({ backups: backups || [] });
    }

    // ------------------------------------------------------------------
    // ACTION: CREATE-BACKUP (Server-side full snapshot -> Google Drive)
    // ------------------------------------------------------------------
    if (action === 'create-backup') {
      const created = await uploadWorkspaceBackupToDrive(
        serviceClient,
        workspaceId,
        user.id,
        'manual',
        user.email || 'teacher',
        30,
      );
      return respond(created);
    }

    // ------------------------------------------------------------------
    // ACTION: RESTORE-BACKUP (1-click restore from Drive file or JSON snapshot)
    // ------------------------------------------------------------------
    if (action === 'restore-backup') {
      const mode = body.mode === 'overwrite' ? 'overwrite' : 'missing_only';
      const sourceFileId = typeof body.fileId === 'string' && body.fileId.trim() ? body.fileId.trim() : null;
      let parsedSource: Record<string, unknown> | null =
        body.snapshot && typeof body.snapshot === 'object' ? (body.snapshot as Record<string, unknown>) : null;

      if (!parsedSource && sourceFileId) {
        const { data: backupFileRow, error: fileLookupError } = await serviceClient
          .from('app_files')
          .select('id,workspace_id,folder_category,storage_provider,external_file_id,deleted_at')
          .eq('id', sourceFileId)
          .eq('workspace_id', workspaceId)
          .eq('folder_category', 'workspace_backup')
          .is('deleted_at', null)
          .maybeSingle();

        if (fileLookupError) throw fileLookupError;
        if (!backupFileRow || backupFileRow.storage_provider !== 'google_drive' || !backupFileRow.external_file_id) {
          return respond({ error: 'ไม่พบไฟล์สำรองนี้บน Google Drive ของโรงเรียน' }, 404);
        }

        const { accessToken } = await getValidWorkspaceDriveAccess(serviceClient, workspaceId);
        const driveRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(backupFileRow.external_file_id)}?alt=media`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        if (!driveRes.ok) {
          return respond({ error: `ไม่สามารถอ่านไฟล์สำรองจาก Google Drive ได้ (${driveRes.status})` }, 502);
        }
        const jsonText = await driveRes.text();
        parsedSource = JSON.parse(jsonText) as Record<string, unknown>;
      }

      if (!parsedSource || typeof parsedSource !== 'object') {
        return respond({ error: 'ไม่พบข้อมูลสำรองสำหรับการกู้คืน' }, 400);
      }

      const targetSnapshot = Array.isArray(parsedSource.snapshots)
        ? ((parsedSource.snapshots[0] as Record<string, unknown> | undefined) || {})
        : parsedSource;

      if (
        !targetSnapshot.workspace &&
        !Array.isArray(targetSnapshot.students) &&
        !Array.isArray(targetSnapshot.classrooms)
      ) {
        return respond({ error: 'ไฟล์นี้ไม่ใช่ไฟล์สำรองข้อมูลของ ClassCare 360' }, 400);
      }

      const snapWs = (targetSnapshot.workspace as Record<string, unknown> | undefined) || {};
      if (snapWs.id && String(snapWs.id) !== workspaceId) {
        return respond({ error: 'ไฟล์สำรองนี้เป็นของโรงเรียนอื่น ไม่สามารถกู้คืนข้ามโรงเรียนได้' }, 403);
      }

      // Always take a pre-restore safety snapshot on Drive before overwrite mode
      let safetyBackupFileName: string | null = null;
      let safetyBackupFileId: string | null = null;
      if (mode === 'overwrite') {
        try {
          const safety = await uploadWorkspaceBackupToDrive(
            serviceClient,
            workspaceId,
            user.id,
            'pre_restore_safety',
            user.email || 'teacher',
            30,
          );
          safetyBackupFileName = safety.fileName;
          safetyBackupFileId = safety.fileId;
        } catch {
          // Proceed even if Drive snapshot could not be taken (e.g. restoring from local file while Drive disconnected)
        }
      }

      const restoredByTable: Record<string, number> = {};
      let totalRestored = 0;

      for (const def of WORKSPACE_BACKUP_TABLES) {
        const rawRows = targetSnapshot[def.table];
        if (!Array.isArray(rawRows) || rawRows.length === 0) continue;

        const prepared = rawRows
          .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
          .map((row) => sanitizeBackupRecordForWorkspace(row, workspaceId));

        if (prepared.length === 0) continue;

        let tableRestored = 0;
        for (let idx = 0; idx < prepared.length; idx += 250) {
          const chunk = prepared.slice(idx, idx + 250);
          const { error: chunkErr } = await serviceClient
            .from(def.table)
            .upsert(chunk, { onConflict: def.onConflict, ignoreDuplicates: mode !== 'overwrite' });

          if (!chunkErr) {
            tableRestored += chunk.length;
          } else {
            for (const singleRow of chunk) {
              const { error: singleErr } = await serviceClient
                .from(def.table)
                .upsert(singleRow, { onConflict: def.onConflict, ignoreDuplicates: mode !== 'overwrite' });
              if (!singleErr) {
                tableRestored += 1;
              }
            }
          }
        }

        if (tableRestored > 0) {
          restoredByTable[def.table] = tableRestored;
          totalRestored += tableRestored;
        }
      }

      await serviceClient.from('audit_logs').insert({
        action: 'workspace_backup_restored',
        actor_profile_id: user.id,
        entity_id: workspaceId,
        entity_table: 'workspaces',
        metadata: {
          mode,
          restored_by_table: restoredByTable,
          safety_backup_file_id: safetyBackupFileId,
          safety_backup_file_name: safetyBackupFileName,
          source_file_id: sourceFileId,
          total_restored: totalRestored,
        },
        risk_level: mode === 'overwrite' ? 'high' : 'normal',
        workspace_id: workspaceId,
      });

      return respond({
        mode,
        ok: true,
        restoredByTable,
        safetyBackupFileName,
        totalRestored,
      });
    }

    // ------------------------------------------------------------------
    // ACTION: MIGRATE-BATCH (Move old Supabase Storage files to Drive)
    // ------------------------------------------------------------------
    if (action === 'migrate-batch') {
      const requestedLimit = typeof body.limit === 'number' ? Math.floor(body.limit) : 10;
      const batchLimit = Math.max(1, Math.min(20, requestedLimit));

      const { accessToken, conn } = await getValidWorkspaceDriveAccess(serviceClient, workspaceId);

      const { data: candidates, error: fetchError } = await serviceClient
        .from('app_files')
        .select('id,bucket,storage_path,original_filename,content_type,size_bytes,folder_category,metadata')
        .eq('workspace_id', workspaceId)
        .eq('storage_provider', 'supabase')
        .is('deleted_at', null)
        .in('bucket', Array.from(MIGRATABLE_BUCKETS))
        .order('created_at', { ascending: true })
        .limit(batchLimit);

      if (fetchError) throw fetchError;
      if (!candidates || candidates.length === 0) {
        return respond({ bytesFreed: 0, failed: 0, migrated: 0, remaining: 0 });
      }

      let migrated = 0;
      let failed = 0;
      let bytesFreed = 0;

      for (const row of candidates) {
        try {
          if (!row.storage_path || row.storage_path.includes('..') || !row.storage_path.startsWith(`${workspaceId}/`)) {
            failed += 1;
            continue;
          }

          const { data: blob, error: dlError } = await serviceClient.storage
            .from(row.bucket)
            .download(row.storage_path);
          if (dlError || !blob) {
            failed += 1;
            continue;
          }

          const category: DriveFolderCategory =
            (row.folder_category as DriveFolderCategory | null) ||
            (row.bucket === 'student-avatars'
              ? 'student_avatar'
              : row.bucket === 'home-visit-photos'
                ? 'home_visit'
                : row.bucket === 'daily-briefs'
                  ? 'daily_brief'
                  : 'behavior_portfolio');

          const { folderId } = await resolveCategoryFolderId(serviceClient, accessToken, conn, workspaceId, category);
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const fileName = row.original_filename || row.storage_path.split('/').pop() || `${row.id}.webp`;
          const contentType = row.content_type || blob.type || 'application/octet-stream';

          const driveFile = await uploadBinaryToDrive(accessToken, folderId, fileName, contentType, bytes);
          const driveLink =
            driveFile.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(driveFile.id)}/view`;

          const nextMetadata = {
            ...(row.metadata && typeof row.metadata === 'object' ? (row.metadata as Record<string, unknown>) : {}),
            migrated_from_supabase_at: new Date().toISOString(),
            previous_bucket: row.bucket,
          };

          const { error: updateError } = await serviceClient
            .from('app_files')
            .update({
              external_file_id: driveFile.id,
              external_folder_id: folderId,
              external_web_view_link: driveLink,
              folder_category: category,
              metadata: nextMetadata,
              storage_provider: 'google_drive',
            })
            .eq('id', row.id)
            .eq('workspace_id', workspaceId);

          if (updateError) {
            failed += 1;
            continue;
          }

          // Delete old Supabase object only after Drive upload + DB update succeed
          await serviceClient.storage.from(row.bucket).remove([row.storage_path]);
          migrated += 1;
          bytesFreed += row.size_bytes || bytes.byteLength;
        } catch {
          failed += 1;
        }
      }

      const { count: remainingCount } = await serviceClient
        .from('app_files')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspaceId)
        .eq('storage_provider', 'supabase')
        .is('deleted_at', null)
        .in('bucket', Array.from(MIGRATABLE_BUCKETS));

      if (migrated > 0) {
        await serviceClient.from('audit_logs').insert({
          action: 'google_drive_cold_storage_migrated',
          actor_profile_id: user.id,
          entity_table: 'app_files',
          metadata: { bytes_freed: bytesFreed, failed, migrated },
          risk_level: 'normal',
          workspace_id: workspaceId,
        });
      }

      return respond({
        bytesFreed,
        failed,
        migrated,
        remaining: remainingCount || 0,
      });
    }

    return respond({ error: 'ไม่รองรับคำสั่งนี้' }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Google Drive bridge error';
    return respond({ error: message }, 500);
  }
});
