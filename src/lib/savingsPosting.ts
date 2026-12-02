import { supabase } from './supabaseClient';

export interface SavingsPostEntry {
  student_id: string;
  amount: number;
  transaction_type: 'deposit' | 'withdrawal' | 'opening';
  transaction_date: string;
  note?: string | null;
  source_grade?: string;
}

/** Keep the same request ID after a timeout: the server may already have committed it. */
export async function postSavingsEntries<A, T>(workspaceId: string, profileId: string, entries: SavingsPostEntry[]): Promise<{ accounts: A[]; transactions: T[]; replayed?: boolean }> {
  if (!entries.length || entries.some((entry) => !Number.isFinite(entry.amount) || entry.amount < 0 || (entry.transaction_type !== 'opening' && entry.amount === 0))) throw new Error('กรุณาตรวจจำนวนเงินก่อนบันทึก');
  if (!supabase) throw new Error('ยังเชื่อมต่อระบบเงินออมไม่ได้');
  const canonical = JSON.stringify([...entries].sort((a, b) => a.student_id.localeCompare(b.student_id)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const hash = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
  const storageKey = `classcare:savings-post:${workspaceId}:${profileId}:${hash}`;
  // Fail closed if storage is unavailable: retries must not silently use a fresh ID.
  let requestId = localStorage.getItem(storageKey);
  if (!requestId) { requestId = crypto.randomUUID(); localStorage.setItem(storageKey, requestId); }
  const { data, error } = await supabase.rpc('post_savings_entries', { target_workspace_id: workspaceId, request_id: requestId, entries: JSON.parse(canonical) });
  if (error) {
    if (error.code === 'PGRST202') throw new Error('ระบบเงินออมกำลังรออัปเดตฐานข้อมูล กรุณาลองใหม่ภายหลัง ยอดเดิมยังอยู่');
    if (error.message.includes('insufficient_balance')) throw new Error('ยอดเงินล่าสุดไม่พอสำหรับรายการนี้ กรุณารีเฟรชก่อนตรวจสอบ');
    throw new Error(error.message || 'ยังยืนยันการบันทึกไม่ได้ กรุณาลองซ้ำ ระบบจะป้องกันรายการซ้ำให้');
  }
  if (!data || !Array.isArray(data.accounts) || !Array.isArray(data.transactions)) throw new Error('ยังยืนยันผลบันทึกไม่ได้ กรุณาลองซ้ำด้วยรายการเดิม');
  localStorage.removeItem(storageKey);
  return data as { accounts: A[]; transactions: T[]; replayed?: boolean };
}
