import { type ElementType, type FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Eye,
  FileText,
  GraduationCap,
  HeartHandshake,
  Lightbulb,
  LockKeyhole,
  Printer,
  Search,
  Shield,
  UserRound,
  WalletCards,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import { AppLogo } from '../../components/brand/AppLogo';
import { ThaiDatePicker } from '../../components/shared/ThaiDatePicker';
import { NexusAuroraInline } from '../../components/system/NexusAuroraLoader';
import { isSupabaseReady, supabase } from '../../lib/supabaseClient';

interface PublicReportSchool {
  academic_year: string | null;
  enabled: boolean;
  school_name: string;
  workspace_id: string;
}

interface PublicReportPayload {
  attendance?: {
    absent: number;
    latest: Array<{ date: string; note: string | null; period: string | null; status: string; subject: string | null }>;
    late: number;
    leave: number;
    present: number;
    total: number;
  } | null;
  behavior?: {
    concern: number;
    follow_up: number;
    positive: number;
    records: number;
  } | null;
  guardians?: Array<{ display_name: string | null; is_primary: boolean; relation: string | null }> | null;
  home_visit?: {
    completion_percent: number;
    status: string | null;
    updated_at: string | null;
  } | null;
  ok: boolean;
  reason?: string;
  savings?: {
    balance: number;
    status: string | null;
  } | null;
  scores?: {
    average_percent: number | null;
    entries: number;
    latest: Array<{ max_score: number; score: number; subject: string | null; title: string }>;
  } | null;
  student?: {
    classroom_name: string | null;
    first_name: string;
    last_name: string;
    nickname: string | null;
    status: string;
    student_code: string | null;
  };
  workspace?: {
    academic_year: string | null;
    id: string;
    name: string;
    school_name: string;
  };
}

const demoSchools: PublicReportSchool[] = [
  {
    academic_year: '2569',
    enabled: true,
    school_name: 'โรงเรียนตัวอย่าง ClassCare',
    workspace_id: 'demo-public-workspace',
  },
];

const initialSchools = isSupabaseReady ? [] : demoSchools;

const reasonCopy: Record<string, string> = {
  invalid_identity: 'กรุณากรอกเลขบัตรประชาชน 13 หลัก และวันเกิดให้ถูกต้อง',
  public_report_disabled: 'โรงเรียนนี้ยังไม่ได้เปิดระบบดูรายงานหน้าแรก',
  rate_limited: 'มีการตรวจสอบข้อมูลผิดพลาดเกินจำนวนครั้งที่กำหนด กรุณารอ 15 นาทีแล้วลองใหม่อีกครั้ง',
  student_not_found: 'ไม่พบข้อมูลนักเรียนที่ตรงกับเลขบัตรและวันเกิดนี้',
  workspace_not_found: 'ไม่พบโรงเรียนที่เลือก หรือโรงเรียนยังไม่เปิดเผยรายงาน',
};

function onlyDigits(value: string) {
  return value.replace(/\D/g, '').slice(0, 13);
}

function publicReportErrorCopy(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes('get_public_report_schools') || normalized.includes('schema cache')) {
    return 'ระบบรายงานกำลังปรับปรุงการเชื่อมต่อ กรุณาลองใหม่อีกครั้งในภายหลัง';
  }

  if (normalized.includes('failed to fetch') || normalized.includes('network')) {
    return 'เชื่อมต่อระบบรายงานไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง';
  }

  return 'ไม่สามารถโหลดข้อมูลรายงานได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง';
}

function formatCitizenId(raw: string): string {
  const parts = [raw.slice(0, 1), raw.slice(1, 5), raw.slice(5, 10), raw.slice(10, 12), raw.slice(12, 13)];
  return parts.filter(Boolean).join('-');
}

function formatAttendanceStatus(status: string): string {
  const map: Record<string, string> = {
    present: 'มาเรียน',
    absent: 'ขาดเรียน',
    late: 'มาสาย',
    leave: 'ลา',
  };
  return map[status] || status;
}

function formatSavingsStatus(status: string | null): string {
  if (!status) return 'บัญชีออมทรัพย์';
  const map: Record<string, string> = {
    active: 'บัญชีปกติ',
    closed: 'ปิดบัญชี',
    suspended: 'ระงับชั่วคราว',
  };
  return map[status] || status;
}

function formatHomeVisitStatus(status: string | null): string {
  if (!status) return 'ยังไม่บันทึก';
  const map: Record<string, string> = {
    completed: 'บันทึกเสร็จสิ้น',
    done: 'บันทึกเสร็จสิ้น',
    submitted: 'บันทึกเสร็จสิ้น',
    draft: 'ฉบับร่าง',
    in_progress: 'กำลังดำเนินการ',
    pending: 'รอดำเนินการ',
  };
  return map[status] || status;
}

function formatThaiDate(iso: string | null): string {
  if (!iso) return '-';
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '-';
    return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium' }).format(date);
  } catch {
    return '-';
  }
}

function getGridClass(count: number): string {
  if (count === 1) return 'grid grid-cols-1 max-w-2xl';
  if (count === 3 || count === 6) return 'grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3';
  return 'grid grid-cols-1 gap-5 md:grid-cols-2';
}

function StatTile({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  tone?: 'emerald' | 'rose' | 'amber' | 'neutral';
}) {
  const styles: Record<string, string> = {
    emerald: 'border-[#CFE5D6] bg-[#F4FAF6] text-[#1E6345]',
    rose: 'border-rose-200 bg-rose-50/70 text-rose-800',
    amber: 'border-amber-200 bg-amber-50/70 text-amber-800',
    neutral: 'border-[#E3E8DF] bg-[#FAFBF8] text-[#1C342B]',
  };
  return (
    <div className={`rounded-xl border px-3.5 py-3 ${styles[tone]}`}>
      <p className="text-xs font-medium text-[#5A6F64]">{label}</p>
      <p className="mt-1 text-xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

function CardHeader({
  icon,
  title,
  badge,
}: {
  icon: ReactNode;
  title: string;
  badge?: string;
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#EDF3EE] text-[#2F7D5B]">
          {icon}
        </span>
        <h2 className="truncate text-base font-bold text-[#1C342B]">{title}</h2>
      </div>
      {badge ? (
        <span className="shrink-0 rounded-full border border-[#DCE3D7] bg-[#FAFBF8] px-2.5 py-1 text-xs font-semibold text-[#4E6257] tabular-nums">
          {badge}
        </span>
      ) : null}
    </div>
  );
}

function GuidanceItem({ icon: Icon, title, body }: { icon: ElementType; title: string; body: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#E9F0EA] text-[#2F7D5B]">
        <Icon size={16} aria-hidden="true" />
      </span>
      <div>
        <p className="text-sm font-semibold text-[#1C342B]">{title}</p>
        <p className="mt-0.5 text-xs leading-5 text-[#4E6257]">{body}</p>
      </div>
    </div>
  );
}

export function PublicReportLookupPage() {
  const [schools, setSchools] = useState<PublicReportSchool[]>(initialSchools);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState(initialSchools[0]?.workspace_id || '');
  const [citizenId, setCitizenId] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [result, setResult] = useState<PublicReportPayload | null>(null);
  const [showSearchForm, setShowSearchForm] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    isSupabaseReady ? null : 'โหมดตัวอย่าง: ยังไม่ได้เชื่อม Supabase จริงใน browser นี้',
  );

  useEffect(() => {
    let isMounted = true;

    async function loadSchools() {
      if (!supabase) return;
      const { data, error: rpcError } = await supabase.rpc('get_public_report_schools');
      if (!isMounted) return;

      if (rpcError) {
        setError(publicReportErrorCopy(rpcError.message));
        setSchools([]);
        setSelectedWorkspaceId('');
        return;
      }

      const nextSchools = ((data || []) as PublicReportSchool[]).filter((school) => school.enabled);
      setSchools(nextSchools.length ? nextSchools : []);
      setSelectedWorkspaceId(nextSchools[0]?.workspace_id || '');
    }

    void loadSchools();

    return () => {
      isMounted = false;
    };
  }, []);

  const selectedSchool = useMemo(
    () => schools.find((school) => school.workspace_id === selectedWorkspaceId) || null,
    [schools, selectedWorkspaceId],
  );

  async function submitLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!selectedWorkspaceId || citizenId.length !== 13 || !birthDate) {
      setError(reasonCopy.invalid_identity);
      return;
    }

    if (!supabase) {
      setResult({
        attendance: { absent: 1, late: 0, leave: 0, latest: [], present: 18, total: 19 },
        behavior: { concern: 0, follow_up: 1, positive: 2, records: 3 },
        guardians: [{ display_name: 'ผู้ปกครองตัวอย่าง', is_primary: true, relation: 'มารดา' }],
        home_visit: { completion_percent: 80, status: 'draft', updated_at: new Date().toISOString() },
        ok: true,
        savings: { balance: 120, status: 'active' },
        scores: { average_percent: 82, entries: 4, latest: [] },
        student: {
          classroom_name: 'ป.5/1',
          first_name: 'นักเรียน',
          last_name: 'ตัวอย่าง',
          nickname: 'มิกซ์',
          status: 'active',
          student_code: 'DEMO-001',
        },
        workspace: {
          academic_year: selectedSchool?.academic_year || '2569',
          id: selectedWorkspaceId,
          name: 'ห้องเรียนตัวอย่าง',
          school_name: selectedSchool?.school_name || 'โรงเรียนตัวอย่าง ClassCare',
        },
      });
      setShowSearchForm(false);
      return;
    }

    setIsLoading(true);
    const { data, error: rpcError } = await supabase.rpc('lookup_public_student_report', {
      citizen_id: citizenId,
      target_birth_date: birthDate,
      target_workspace_id: selectedWorkspaceId,
    });
    setIsLoading(false);

    if (rpcError) {
      setError(publicReportErrorCopy(rpcError.message));
      return;
    }

    const payload = data as PublicReportPayload;
    if (!payload?.ok) {
      setError(reasonCopy[payload?.reason || ''] || 'ไม่พบข้อมูลตามเงื่อนไขนี้');
      setResult(payload);
      return;
    }

    setResult(payload);
    setShowSearchForm(false);
  }

  function handleOpenSearch() {
    setError(null);
    setShowSearchForm(true);
  }

  const canSubmit = !isLoading && !!schools.length && citizenId.length === 13 && !!birthDate;
  const hasReport = Boolean(result?.ok && result.student);

  const activeSectionCount = result
    ? [
        result.attendance,
        result.scores,
        result.savings,
        result.behavior,
        result.home_visit,
        result.guardians,
      ].filter(Boolean).length
    : 0;

  const attendanceTotal = result?.attendance
    ? result.attendance.total ||
      result.attendance.present + result.attendance.absent + result.attendance.late + result.attendance.leave
    : 0;
  const attendanceRate =
    result?.attendance && attendanceTotal > 0
      ? ((result.attendance.present / attendanceTotal) * 100).toFixed(1)
      : '0.0';

  return (
    <main className="min-h-screen bg-[#F6F7F3] text-[#1C342B] print:bg-white">
      {/* Top header */}
      <header className="border-b border-[#E3E8DF] bg-white print:hidden">
        <nav className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link className="flex min-w-0 items-center gap-2.5 sm:gap-3" to="/">
            <AppLogo className="h-9 w-9 shrink-0 rounded-lg border border-[#E3E8DF] bg-[#FAFBF8] object-contain p-1" />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#1C342B]">ClassCare 360</p>
              <p className="hidden truncate text-xs text-[#5A6F64] sm:block">ระบบตรวจสอบรายงานนักเรียน</p>
            </div>
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              className="inline-flex h-9 items-center gap-1 rounded-xl px-3 text-xs font-semibold text-[#4D6056] transition hover:bg-[#F2F5F0] hover:text-[#1C342B]"
              to="/"
            >
              <ChevronLeft size={15} aria-hidden="true" />
              <span>หน้าแรก</span>
            </Link>
            <Link
              className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#1C342B] px-3 sm:px-3.5 text-xs font-semibold text-white transition hover:bg-[#244236]"
              to="/login"
            >
              <span className="hidden sm:inline">เข้าสู่ระบบครู</span>
              <span className="sm:hidden">เข้าสู่ระบบ</span>
              <ChevronRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </nav>
      </header>

      {/* State A: Lookup Form View */}
      {!hasReport || showSearchForm ? (
        <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1C342B] sm:text-3xl">
              ตรวจสอบรายงานนักเรียน
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5A6F64]">
              เลือกโรงเรียนและระบุเลขบัตรประชาชน 13 หลัก พร้อมวันเดือนปีเกิด เพื่อดูรายงานที่โรงเรียนอนุญาตให้เปิดเผย
            </p>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
            {/* Form Card */}
            <div className="rounded-2xl border border-[#DCE3D7] bg-white p-6 shadow-xs sm:p-7">
              <form className="grid gap-5" onSubmit={(event) => void submitLookup(event)}>
                {/* School */}
                <div className="grid gap-1.5">
                  <label className="text-sm font-semibold text-[#1C342B]" htmlFor="school-select">
                    โรงเรียน
                  </label>
                  <div className="relative">
                    <select
                      className="h-11 w-full appearance-none rounded-xl border border-[#D3DCD0] bg-white pl-3.5 pr-10 text-sm font-medium text-[#1C342B] outline-none transition focus:border-[#2F7D5B] focus:ring-2 focus:ring-[#2F7D5B]/15"
                      id="school-select"
                      onChange={(event) => setSelectedWorkspaceId(event.target.value)}
                      value={selectedWorkspaceId}
                    >
                      {schools.length ? (
                        schools.map((school) => (
                          <option key={school.workspace_id} value={school.workspace_id}>
                            {school.school_name} {school.academic_year ? `ปี ${school.academic_year}` : ''}
                          </option>
                        ))
                      ) : (
                        <option value="">ยังไม่มีโรงเรียนที่เปิดรายงานหน้าแรก</option>
                      )}
                    </select>
                    <ChevronRight
                      size={15}
                      className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rotate-90 text-[#5A6F64]"
                      aria-hidden="true"
                    />
                  </div>
                </div>

                {/* Citizen ID */}
                <div className="grid gap-1.5">
                  <label className="text-sm font-semibold text-[#1C342B]" htmlFor="citizen-id">
                    เลขบัตรประชาชนนักเรียน
                  </label>
                  <input
                    autoComplete="off"
                    className="h-11 w-full rounded-xl border border-[#D3DCD0] bg-white px-3.5 font-mono text-sm font-medium tracking-wider text-[#1C342B] tabular-nums outline-none transition focus:border-[#2F7D5B] focus:ring-2 focus:ring-[#2F7D5B]/15"
                    id="citizen-id"
                    inputMode="numeric"
                    maxLength={13}
                    onChange={(event) => setCitizenId(onlyDigits(event.target.value))}
                    placeholder="กรอกเลข 13 หลัก"
                    value={citizenId}
                  />
                  {citizenId.length > 0 && citizenId.length < 13 && (
                    <p className="text-xs font-medium text-amber-700">
                      กรอกแล้ว {citizenId.length}/13 หลัก
                    </p>
                  )}
                  {citizenId.length === 13 && (
                    <p className="text-xs font-semibold text-[#2F7D5B]">✓ {formatCitizenId(citizenId)}</p>
                  )}
                </div>

                {/* Birthdate */}
                <div className="grid gap-1.5">
                  <label className="text-sm font-semibold text-[#1C342B]" htmlFor="birth-date">
                    วันเดือนปีเกิด
                  </label>
                  <ThaiDatePicker
                    appearance="light"
                    className="h-11 text-sm"
                    id="birth-date"
                    onValueChange={setBirthDate}
                    value={birthDate}
                    variant="birthdate"
                  />
                </div>

                {/* Actions */}
                <div className="mt-1 flex flex-col gap-2.5">
                  <button
                    className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition ${
                      canSubmit
                        ? 'cursor-pointer bg-[#1C342B] text-white hover:bg-[#244236] active:scale-[0.99]'
                        : 'cursor-not-allowed bg-[#E5EAE2] text-[#7D8F85]'
                    }`}
                    disabled={!canSubmit}
                    type="submit"
                  >
                    {isLoading ? (
                      <NexusAuroraInline label="กำลังค้นหา..." />
                    ) : (
                      <>
                        <Search size={17} aria-hidden="true" />
                        <span>ดูรายงานนักเรียน</span>
                      </>
                    )}
                  </button>

                  {hasReport && showSearchForm ? (
                    <button
                      className="inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-xl border border-[#DCE3D7] bg-[#FAFBF8] px-4 text-sm font-semibold text-[#4E6257] transition hover:bg-[#F1F4EE] hover:text-[#1C342B]"
                      onClick={() => setShowSearchForm(false)}
                      type="button"
                    >
                      กลับไปดูรายงานที่เปิดไว้
                    </button>
                  ) : null}
                </div>
              </form>

              {error ? (
                <div
                  className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium leading-6 text-rose-800"
                  role="alert"
                >
                  <AlertTriangle className="mt-0.5 shrink-0 text-rose-600" size={17} aria-hidden="true" />
                  <span>{error}</span>
                </div>
              ) : null}
            </div>

            {/* Privacy & Guidance Card */}
            <aside className="rounded-2xl border border-[#DCE3D7] bg-[#FAFBF8] p-5">
              <div className="flex items-center gap-2">
                <Shield size={17} className="shrink-0 text-[#2F7D5B]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[#1C342B]">ความเป็นส่วนตัวและการใช้งาน</h2>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-[#4E6257]">
                เข้าถึงรายงานได้เฉพาะผู้ที่ยืนยันเลขบัตรประชาชนและวันเกิดตรงกับทะเบียนนักเรียนของโรงเรียนเท่านั้น
              </p>

              <div className="mt-5 grid gap-4">
                <GuidanceItem
                  icon={LockKeyhole}
                  title="เข้ารหัสและยืนยันตัวตน"
                  body="ไม่แสดงเลขบัตรประชาชนจริงบนหน้าเว็บหลังตรวจสอบ"
                />
                <GuidanceItem
                  icon={Eye}
                  title="แสดงเฉพาะหัวข้อที่โรงเรียนเปิด"
                  body="ข้อมูลแต่ละหมวดขึ้นอยู่กับสิทธิ์ที่โรงเรียนอนุญาต"
                />
                <GuidanceItem
                  icon={CalendarDays}
                  title="ข้อมูลอ้างอิงจากระบบโรงเรียน"
                  body="อัปเดตตามการบันทึกข้อมูลล่าสุดของครูประจำชั้น"
                />
              </div>

              <div className="my-5 border-t border-[#E3E8DF]" />

              <div>
                <p className="flex items-center gap-1.5 text-xs font-bold text-[#1C342B]">
                  <Lightbulb size={14} className="shrink-0 text-[#2F7D5B]" aria-hidden="true" />
                  <span>สำหรับผู้ปกครอง</span>
                </p>
                <p className="mt-1.5 text-xs leading-5 text-[#4E6257]">
                  หากไม่พบข้อมูล กรุณาติดต่อครูประจำชั้นเพื่อตรวจสอบเลขบัตรประชาชน วันเกิด หรือสถานะการเปิดระบบรายงานของโรงเรียน
                </p>
              </div>
            </aside>
          </div>
        </div>
      ) : null}

      {/* State B: Official Student Report View */}
      {hasReport && !showSearchForm && result?.student ? (
        <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8 print:max-w-none print:px-0 print:py-0">
          {/* Top Utility Bar */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
            <button
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE3D7] bg-white px-3.5 py-2 text-sm font-semibold text-[#1C342B] transition hover:bg-[#FAFBF8]"
              onClick={handleOpenSearch}
              type="button"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>ค้นหานักเรียนคนอื่น</span>
            </button>
            <button
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE3D7] bg-white px-3.5 py-2 text-sm font-semibold text-[#1C342B] transition hover:bg-[#FAFBF8]"
              onClick={() => window.print()}
              type="button"
            >
              <Printer size={16} aria-hidden="true" />
              <span>พิมพ์รายงาน</span>
            </button>
          </div>

          <div className="grid gap-6">
            {/* Official Student Summary Card */}
            <section className="overflow-hidden rounded-2xl border border-[#DCE3D7] bg-white shadow-xs print:shadow-none">
              <div className="bg-[#1C342B] px-6 py-5 text-white sm:px-8 sm:py-6">
                <p className="text-xs font-medium text-[#B8D0C3]">
                  {result.workspace?.school_name || selectedSchool?.school_name || 'รายงานข้อมูลนักเรียน'}
                </p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  {result.student.first_name} {result.student.last_name}
                  {result.student.nickname ? (
                    <span className="ml-2 text-lg font-medium text-[#B8D0C3]">({result.student.nickname})</span>
                  ) : null}
                </h1>
              </div>

              <div className="grid grid-cols-2 divide-y divide-[#E8EDE5] bg-[#FAFBF8] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                <div className="px-5 py-3.5">
                  <p className="text-xs text-[#5A6F64]">รหัสนักเรียน</p>
                  <p className="mt-0.5 text-sm font-bold text-[#1C342B] tabular-nums">
                    {result.student.student_code || '-'}
                  </p>
                </div>
                <div className="px-5 py-3.5">
                  <p className="text-xs text-[#5A6F64]">ชั้นเรียน</p>
                  <p className="mt-0.5 text-sm font-bold text-[#1C342B]">
                    {result.student.classroom_name || '-'}
                  </p>
                </div>
                <div className="px-5 py-3.5">
                  <p className="text-xs text-[#5A6F64]">ปีการศึกษา</p>
                  <p className="mt-0.5 text-sm font-bold text-[#1C342B] tabular-nums">
                    {result.workspace?.academic_year || '-'}
                  </p>
                </div>
                <div className="px-5 py-3.5">
                  <p className="text-xs text-[#5A6F64]">ข้อมูลที่เปิดแสดง</p>
                  <p className="mt-0.5 text-sm font-bold text-[#2F7D5B] tabular-nums">
                    {activeSectionCount} หมวด
                  </p>
                </div>
              </div>
            </section>

            {/* Adaptive Report Cards Grid */}
            {activeSectionCount === 0 ? (
              <div className="rounded-2xl border border-[#DCE3D7] bg-white p-8 text-center text-sm font-medium text-[#5A6F64]">
                โรงเรียนยังไม่ได้เปิดเผยหมวดข้อมูลย่อยในรายงานนี้
              </div>
            ) : (
              <div className={getGridClass(activeSectionCount)}>
                {/* Attendance */}
                {result.attendance ? (
                  <section className="flex flex-col rounded-2xl border border-[#DCE3D7] bg-white p-6">
                    <CardHeader
                      icon={<Clock3 size={18} aria-hidden="true" />}
                      title="เวลาเรียน"
                      badge={`รวม ${attendanceTotal.toLocaleString('th-TH')} วัน`}
                    />

                    <div className="mb-4 rounded-xl border border-[#E5ECE3] bg-[#FAFBF8] p-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-[#5A6F64]">อัตราการมาเรียน</span>
                        <span className="text-lg font-bold text-[#1C342B] tabular-nums">{attendanceRate}%</span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E9EFE7]">
                        <div
                          className="h-full rounded-full bg-[#2F7D5B]"
                          style={{ width: `${Math.min(100, Math.max(0, Number(attendanceRate)))}%` }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <StatTile label="มาเรียน" value={`${result.attendance.present} วัน`} tone="emerald" />
                      <StatTile label="ขาดเรียน" value={`${result.attendance.absent} วัน`} tone="rose" />
                      <StatTile label="มาสาย" value={`${result.attendance.late} วัน`} tone="amber" />
                      <StatTile label="ลา" value={`${result.attendance.leave} วัน`} tone="neutral" />
                    </div>

                    {result.attendance.latest?.length ? (
                      <div className="mt-4 border-t border-[#EDF1EA] pt-3.5">
                        <p className="mb-2 text-xs font-semibold text-[#5A6F64]">บันทึกล่าสุด</p>
                        <ul className="divide-y divide-[#EDF1EA]">
                          {result.attendance.latest.slice(0, 3).map((item, idx) => (
                            <li
                              className="flex items-center justify-between gap-3 py-1.5 text-xs"
                              key={`${item.date}-${idx}`}
                            >
                              <span className="text-[#4E6257]">{formatThaiDate(item.date)}</span>
                              <span className="font-semibold text-[#1C342B]">
                                {formatAttendanceStatus(item.status)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                {/* Savings */}
                {result.savings ? (
                  <section className="flex flex-col rounded-2xl border border-[#DCE3D7] bg-white p-6">
                    <CardHeader
                      icon={<WalletCards size={18} aria-hidden="true" />}
                      title="เงินออมนักเรียน"
                      badge={formatSavingsStatus(result.savings.status)}
                    />

                    <div className="rounded-xl border border-[#D8E7DD] bg-[#F4F9F5] p-5">
                      <p className="text-xs font-semibold text-[#4E6257]">ยอดเงินออมคงเหลือ</p>
                      <div className="mt-2 flex items-baseline gap-2">
                        <span className="text-3xl font-bold tracking-tight text-[#1C342B] tabular-nums sm:text-4xl">
                          ฿{result.savings.balance.toLocaleString('th-TH')}
                        </span>
                        <span className="text-sm font-medium text-[#5A6F64]">บาท</span>
                      </div>
                    </div>

                    <p className="mt-auto border-t border-[#EDF1EA] pt-4 text-xs text-[#5A6F64]">
                      ยอดคงเหลืออ้างอิงจากทะเบียนออมทรัพย์ล่าสุดของโรงเรียน
                    </p>
                  </section>
                ) : null}

                {/* Scores */}
                {result.scores ? (
                  <section className="flex flex-col rounded-2xl border border-[#DCE3D7] bg-white p-6">
                    <CardHeader
                      icon={<GraduationCap size={18} aria-hidden="true" />}
                      title="ผลการเรียน"
                      badge={`${result.scores.entries.toLocaleString('th-TH')} รายการ`}
                    />

                    <div className="rounded-xl border border-[#E5ECE3] bg-[#FAFBF8] p-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-[#5A6F64]">คะแนนเฉลี่ยรวม</span>
                        <span className="text-2xl font-bold text-[#1C342B] tabular-nums">
                          {result.scores.average_percent === null
                            ? 'ยังไม่มีข้อมูล'
                            : `${result.scores.average_percent}%`}
                        </span>
                      </div>
                      {result.scores.average_percent !== null ? (
                        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#E9EFE7]">
                          <div
                            className="h-full rounded-full bg-[#2F7D5B]"
                            style={{ width: `${Math.min(100, Math.max(0, result.scores.average_percent))}%` }}
                          />
                        </div>
                      ) : null}
                    </div>

                    {result.scores.latest?.length ? (
                      <div className="mt-4 border-t border-[#EDF1EA] pt-3.5">
                        <p className="mb-2 text-xs font-semibold text-[#5A6F64]">คะแนนล่าสุด</p>
                        <ul className="divide-y divide-[#EDF1EA]">
                          {result.scores.latest.slice(0, 4).map((entry, idx) => (
                            <li
                              className="flex items-center justify-between gap-3 py-2 text-xs"
                              key={`${entry.title}-${idx}`}
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-[#1C342B]">{entry.title}</p>
                                {entry.subject ? (
                                  <p className="truncate text-[11px] text-[#5A6F64]">{entry.subject}</p>
                                ) : null}
                              </div>
                              <span className="shrink-0 font-bold text-[#1C342B] tabular-nums">
                                {entry.score}/{entry.max_score}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                {/* Behavior */}
                {result.behavior ? (
                  <section className="flex flex-col rounded-2xl border border-[#DCE3D7] bg-white p-6">
                    <CardHeader
                      icon={<HeartHandshake size={18} aria-hidden="true" />}
                      title="พฤติกรรมและการดูแล"
                      badge={`รวม ${result.behavior.records.toLocaleString('th-TH')} รายการ`}
                    />

                    <div className="grid grid-cols-3 gap-2.5">
                      <StatTile label="เชิงบวก" value={result.behavior.positive} tone="emerald" />
                      <StatTile label="ข้อห่วงใย" value={result.behavior.concern} tone="rose" />
                      <StatTile label="ต้องติดตาม" value={result.behavior.follow_up} tone="amber" />
                    </div>
                  </section>
                ) : null}

                {/* Home Visit */}
                {result.home_visit ? (
                  <section className="flex flex-col rounded-2xl border border-[#DCE3D7] bg-white p-6">
                    <CardHeader
                      icon={<FileText size={18} aria-hidden="true" />}
                      title="แบบเยี่ยมบ้าน"
                      badge={formatHomeVisitStatus(result.home_visit.status)}
                    />

                    <div className="rounded-xl border border-[#E5ECE3] bg-[#FAFBF8] p-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-[#5A6F64]">ความครบถ้วนของข้อมูล</span>
                        <span className="text-2xl font-bold text-[#1C342B] tabular-nums">
                          {result.home_visit.completion_percent || 0}%
                        </span>
                      </div>
                      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#E9EFE7]">
                        <div
                          className="h-full rounded-full bg-[#2F7D5B]"
                          style={{
                            width: `${Math.min(100, Math.max(0, result.home_visit.completion_percent || 0))}%`,
                          }}
                        />
                      </div>
                    </div>

                    {result.home_visit.updated_at ? (
                      <p className="mt-auto border-t border-[#EDF1EA] pt-4 text-xs text-[#5A6F64]">
                        อัปเดตล่าสุด {formatThaiDate(result.home_visit.updated_at)}
                      </p>
                    ) : null}
                  </section>
                ) : null}

                {/* Guardians */}
                {result.guardians ? (
                  <section className="flex flex-col rounded-2xl border border-[#DCE3D7] bg-white p-6">
                    <CardHeader
                      icon={<UserRound size={18} aria-hidden="true" />}
                      title="ผู้ปกครอง"
                      badge={`${result.guardians.length} คน`}
                    />

                    {result.guardians.length ? (
                      <ul className="divide-y divide-[#EDF1EA]">
                        {result.guardians.map((guardian, index) => (
                          <li
                            className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                            key={`${guardian.display_name}-${index}`}
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#1C342B]">
                                {guardian.display_name || 'ไม่ระบุชื่อ'}
                              </p>
                              <p className="text-xs text-[#5A6F64]">{guardian.relation || '-'}</p>
                            </div>
                            {guardian.is_primary ? (
                              <span className="shrink-0 rounded-full border border-[#CFE5D6] bg-[#F4FAF6] px-2.5 py-0.5 text-[11px] font-semibold text-[#1E6345]">
                                ผู้ปกครองหลัก
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="rounded-xl border border-[#E5ECE3] bg-[#FAFBF8] px-4 py-3 text-sm text-[#5A6F64]">
                        ยังไม่มีข้อมูลผู้ปกครองที่เปิดเผย
                      </div>
                    )}
                  </section>
                ) : null}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </main>
  );
}
