import { lessonAttendancePath } from '../../lib/lessonAttendance';
import { useSchoolDay } from '../../hooks/useSchoolDay';
import { SchoolDayNotice } from '../../components/shared/SchoolDayNotice';
import { isDemoSession } from '../../lib/auth';
import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpenCheck,
  Calendar,
  CalendarClock,
  CalendarRange,
  Download,
  FileSpreadsheet,
  GripVertical,
  LayoutGrid,
  Lightbulb,
  Palette,
  Plus,
  Printer,
  Save,
  Settings2,
  Sparkles,
  Trash2,
  Undo2,
  UserRound,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { ContextLink as Link } from '../../components/navigation/ContextLink';
import { SubjectLucideIcon } from '../../components/shared/BotanicalDecor';
import { ScheduleOcrModal } from '../../components/schedule/ScheduleOcrModal';
import { ThaiDatePicker } from '../../components/shared/ThaiDatePicker';
import type { ParsedScheduleResult } from '../../lib/aiVisionService';

import { getBangkokDate } from '../../lib/date';
import { buildOfficialDocumentCode, formatThaiOfficialDate, escapeOfficialHtml } from '../../lib/officialReport';
import {
  buildSchedulePeriods,
  defaultDays,
  exportScheduleCsv,
  getScheduleTheme,
  loadScheduleSettings,
  loadSchoolReportIdentity,
  makeScheduleCellKey,
  saveScheduleSettings,
  saveSchoolReportIdentity,
  thaiDayHeaderStyles,
  thaiDayStyles,
  type DayName,
  type ScheduleCardTheme,
  type ScheduleCell,
  type SchedulePeriod,
  type ScheduleSubjectOption,
  type SchoolReportIdentity,
} from '../../lib/scheduleSettings';
import { supabase } from '../../lib/supabaseClient';
import { saveCloudReportIdentity } from '../../lib/workspaceCloudPrefs';
import type { AppSessionContext } from '../../types/core';

interface SchedulePageProps {
  session: AppSessionContext;
}

type ScheduleColumn =
  | { period: SchedulePeriod; type: 'period' }
  | { end: string; key: 'lunch'; start: string; type: 'lunch' };

interface WorkspaceClassroomRow {
  academic_year: string | null;
  id: string;
  name: string;
  status: string | null;
}

function toScheduleMinutes(time: string) {
  const [hours, minutes] = time.split(':').map((value) => Number(value));
  return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
}

function formatScheduleClassroom(classroom?: string) {
  return classroom?.trim() || '';
}

async function makeDarkLogoBackgroundTransparent(source: string) {
  if (!source || typeof document === 'undefined') return source;

  return new Promise<string>((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const longestEdge = Math.max(image.naturalWidth, image.naturalHeight);
        const scale = longestEdge > 420 ? 420 / longestEdge : 1;
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return resolve(source);

        context.drawImage(image, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height);
        for (let index = 0; index < pixels.data.length; index += 4) {
          const [red, green, blue] = [pixels.data[index], pixels.data[index + 1], pixels.data[index + 2]];
          if (red < 28 && green < 28 && blue < 28) pixels.data[index + 3] = 0;
        }
        context.putImageData(pixels, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(source);
      }
    };
    image.onerror = () => resolve(source);
    image.src = source;
  });
}

export function SchedulePage({ session }: SchedulePageProps) {
  const sharedCalendar = useSchoolDay(session.workspace?.id, getBangkokDate(), isDemoSession(session));
  const [searchParams, setSearchParams] = useSearchParams();
  const workspaceId = session.workspace?.id;
  const [settings, setSettings] = useState(() => loadScheduleSettings(session.workspace?.classroomName || 'ป.5/1', workspaceId));
  const firstSubject = settings.subjects[0];
  const [identity, setIdentity] = useState<SchoolReportIdentity>(() => ({
    ...loadSchoolReportIdentity(workspaceId),
    academicYear: session.workspace?.academicYear || loadSchoolReportIdentity(workspaceId).academicYear,
    classroomName: session.workspace?.classroomName || loadSchoolReportIdentity(workspaceId).classroomName,
    schoolName: session.workspace?.schoolName || loadSchoolReportIdentity(workspaceId).schoolName,
  }));
  const [selectedSubject, setSelectedSubject] = useState(firstSubject?.name || settings.subjectOptions[0] || 'คณิตศาสตร์');
  const [selectedSubjectCode, setSelectedSubjectCode] = useState(firstSubject?.code || 'ค15101');
  const [selectedClassroom, setSelectedClassroom] = useState(session.workspace?.classroomName || settings.classroomOptions[0] || 'ป.5/1');
  const [subjectDraft, setSubjectDraft] = useState<ScheduleSubjectOption>(() => ({
    code: firstSubject?.code || 'ค15101',
    name: firstSubject?.name || settings.subjectOptions[0] || 'คณิตศาสตร์',
    teacherName: firstSubject?.teacherName || '',
  }));
  const [editingCell, setEditingCell] = useState<{ day: DayName; periodIndex: number } | null>(null);
  const [cellDraft, setCellDraft] = useState<ScheduleCell>(() => ({
    classroom: session.workspace?.classroomName || settings.classroomOptions[0] || 'ป.5/1',
    subject: firstSubject?.name || settings.subjectOptions[0] || 'คณิตศาสตร์',
    subjectCode: firstSubject?.code || 'ค15101',
  }));
  const [notice, setNotice] = useState<string | null>(null);
  const [draggedCellKey, setDraggedCellKey] = useState<string | null>(null);
  const [dragOverCellKey, setDragOverCellKey] = useState<string | null>(null);
  const [movingCellKey, setMovingCellKey] = useState<string | null>(null);
  const [isDraggingNow, setIsDraggingNow] = useState(false);
  const [lastActionUndo, setLastActionUndo] = useState<{
    message: string;
    previousCells: Record<string, ScheduleCell>;
  } | null>(null);
  const [quickSubjectName, setQuickSubjectName] = useState('');
  const [workspaceClassrooms, setWorkspaceClassrooms] = useState<WorkspaceClassroomRow[]>([]);
  const [printLogoDataUrl, setPrintLogoDataUrl] = useState('');
  const [isOcrModalOpen, setIsOcrModalOpen] = useState(false);
  const [filterClassroom, setFilterClassroom] = useState<string>('all');
  const [filterTeacher, setFilterTeacher] = useState<string>('all');
  const [mobileDay, setMobileDay] = useState<DayName>(() => {
    const bangkokDays: DayName[] = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
    const todayIndex = new Date().getDay();
    const todayName = bangkokDays[todayIndex];
    if (todayName && settings.activeDays.includes(todayName)) return todayName;
    return settings.activeDays[0] || 'จันทร์';
  });
  const [mobileScheduleMode, setMobileScheduleMode] = useState<'day' | 'grid'>('day');

  useEffect(() => {
    let isMounted = true;

    async function loadSharedSchedule() {
      if (!supabase || !session.workspace) return;
      const [personalRes, sharedRes] = await Promise.all([
        supabase
          .from('teacher_schedule_settings')
          .select('settings')
          .eq('workspace_id', session.workspace.id)
          .eq('profile_id', session.profile.id)
          .maybeSingle(),
        supabase
          .from('workspace_schedule_settings')
          .select('settings')
          .eq('workspace_id', session.workspace.id)
          .maybeSingle(),
      ]);

      const personalSettings =
        !personalRes.error && personalRes.data?.settings && typeof personalRes.data.settings === 'object'
          ? (personalRes.data.settings as typeof settings)
          : null;
      const sharedSettings =
        !sharedRes.error && sharedRes.data?.settings && typeof sharedRes.data.settings === 'object'
          ? (sharedRes.data.settings as typeof settings)
          : null;
      const activeCloudSettings = personalSettings || sharedSettings;

      if (!isMounted || !activeCloudSettings) return;
      const merged = {
        ...loadScheduleSettings(session.workspace.classroomName || 'ป.5/1', session.workspace.id),
        ...activeCloudSettings,
      };
      setSettings(merged);
      setSelectedSubject(merged.subjects[0]?.name || merged.subjectOptions[0] || 'คณิตศาสตร์');
      setSelectedSubjectCode(merged.subjects[0]?.code || '');
      setNotice(
        personalSettings
          ? 'โหลดตารางสอนส่วนตัวของคุณแล้ว'
          : 'โหลดรายวิชาและตารางสอนกลางของ workspace แล้ว',
      );
    }

    void loadSharedSchedule();
    return () => { isMounted = false; };
  }, [session.profile.id, session.workspace]);

  useEffect(() => {
    let isMounted = true;
    void makeDarkLogoBackgroundTransparent(identity.schoolLogoDataUrl).then((nextLogo) => {
      if (isMounted) setPrintLogoDataUrl(nextLogo);
    });
    return () => { isMounted = false; };
  }, [identity.schoolLogoDataUrl]);

  useEffect(() => {
    let isMounted = true;

    async function loadWorkspaceClassrooms() {
      if (!supabase || !session.workspace) return;
      const { data, error } = await supabase
        .from('classrooms')
        .select('id,name,academic_year,status')
        .eq('workspace_id', session.workspace.id)
        .eq('status', 'active')
        .order('name', { ascending: true });

      if (!isMounted || error) return;
      setWorkspaceClassrooms((data || []) as WorkspaceClassroomRow[]);
    }

    void loadWorkspaceClassrooms();
    return () => { isMounted = false; };
  }, [session.workspace]);

  useEffect(() => {
    let isMounted = true;
    async function loadWorkspaceIdentity() {
      if (!supabase || !session.workspace) return;
      const workspace = session.workspace;
      const { data, error } = await supabase
        .from('workspaces')
        .select('school_name,academic_year,settings')
        .eq('id', workspace.id)
        .maybeSingle();
      if (!isMounted || error || !data) return;
      const workspaceSettings = (data.settings || {}) as { classroom_name?: string; report_identity?: Partial<SchoolReportIdentity> };
      const mergedIdentity = {
        ...identity,
        ...(workspaceSettings.report_identity || {}),
        academicYear: data.academic_year || workspace.academicYear,
        classroomName: workspaceSettings.classroom_name || workspace.classroomName,
        schoolName: data.school_name || workspace.schoolName,
      };
      setIdentity(mergedIdentity);
      saveSchoolReportIdentity(mergedIdentity, workspace.id);
    }
    void loadWorkspaceIdentity();
    return () => { isMounted = false; };
  }, [session.workspace]);

  function persistSharedSchedule(nextSettings: typeof settings) {
    if (!supabase || !session.workspace) return;
    const workspaceId = session.workspace.id;
    const canWriteShared = session.profile.role === 'teacher_owner' || session.profile.role === 'superadmin';
    void Promise.all([
      supabase
        .from('teacher_schedule_settings')
        .upsert(
          {
            profile_id: session.profile.id,
            settings: nextSettings,
            workspace_id: workspaceId,
          },
          { onConflict: 'workspace_id,profile_id' },
        ),
      canWriteShared
        ? supabase
            .from('workspace_schedule_settings')
            .upsert({ settings: nextSettings, updated_by: session.profile.id, workspace_id: workspaceId })
        : Promise.resolve({ error: null }),
    ]).then(([personalRes, sharedRes]) => {
      if (personalRes.error && sharedRes.error) {
        setNotice('บันทึกไว้ในเครื่องแล้ว แต่ยัง sync ตารางสอนขึ้นคลาวด์ไม่ได้');
      }
    });
  }

  const activeView = searchParams.get('scheduleView') === 'settings' ? 'settings' : 'table';
  const periods = useMemo(() => buildSchedulePeriods(settings), [settings]);
  const scheduleColumns = useMemo<ScheduleColumn[]>(() => {
    const lunchStartMinutes = toScheduleMinutes(settings.lunchStart);
    const lunchEndMinutes = toScheduleMinutes(settings.lunchEnd);
    const hasLunchBreak = lunchEndMinutes > lunchStartMinutes;
    const hasMorningPeriod = periods.some((period) => toScheduleMinutes(period.end) <= lunchStartMinutes);
    const columns: ScheduleColumn[] = [];
    let lunchInserted = false;

    periods.forEach((period) => {
      if (hasLunchBreak && hasMorningPeriod && !lunchInserted && toScheduleMinutes(period.start) >= lunchEndMinutes) {
        columns.push({
          end: settings.lunchEnd,
          key: 'lunch',
          start: settings.lunchStart,
          type: 'lunch',
        });
        lunchInserted = true;
      }

      columns.push({ period, type: 'period' });
    });

    return columns;
  }, [periods, settings.lunchEnd, settings.lunchStart]);
  const usedCells = Object.keys(settings.cells).length;
  const totalCells = settings.activeDays.length * periods.length;
  const completion = totalCells > 0 ? Math.round((usedCells / totalCells) * 100) : 0;
  const editingPeriod = editingCell ? periods.find((period) => period.index === editingCell.periodIndex) : null;

  const getDayScheduledCount = (day: DayName) => {
    return periods.filter((p) => {
      const cell = settings.cells[makeScheduleCellKey(day, p.index)];
      return Boolean(cell && cell.subject?.trim());
    }).length;
  };

  const workloadSummary = useMemo(() => {
    const map = new Map<string, { code: string; name: string; classrooms: Set<string>; count: number }>();
    for (const day of settings.activeDays) {
      for (const period of periods) {
        const cell = settings.cells[makeScheduleCellKey(day, period.index)];
        if (!cell || !cell.subject.trim()) continue;
        const key = `${cell.subjectCode || ''}___${cell.subject.trim()}`;
        const existing = map.get(key);
        const room = cell.classroom || identity.classroomName || '';
        if (existing) {
          existing.count += 1;
          if (room) existing.classrooms.add(room);
        } else {
          map.set(key, {
            code: cell.subjectCode || '',
            name: cell.subject.trim(),
            classrooms: new Set(room ? [room] : []),
            count: 1,
          });
        }
      }
    }
    const items = Array.from(map.values()).sort((a, b) => b.count - a.count);
    const totalPeriods = items.reduce((acc, it) => acc + it.count, 0);
    const totalHours = Math.round(((totalPeriods * settings.periodMinutes) / 60) * 10) / 10;
    return { items, totalPeriods, totalHours };
  }, [settings, periods, identity.classroomName]);

  const scheduleLegend = useMemo(() => {
    const gradeMap = new Map<string, { count: number; name: string; theme: ScheduleCardTheme }>();
    const activityMap = new Map<string, { count: number; icon: string; label: string; theme: ScheduleCardTheme }>();
    const subjectMap = new Map<string, { count: number; icon: string; label: string; theme: ScheduleCardTheme }>();

    for (const day of settings.activeDays) {
      for (const period of periods) {
        const cell = settings.cells[makeScheduleCellKey(day, period.index)];
        if (!cell || !cell.subject.trim()) continue;
        const sub = cell.subject.trim();
        const room = cell.classroom?.trim() || '';
        const theme = getScheduleTheme(sub, room);

        if (/ลูกเสือ|เนตรนารี|ยุวกาชาด|บำเพ็ญ|ชุมนุม|ชมรม|กิจกรรม|แนะแนว|ซ่อมเสริม|โฮมรูม|สวดมนต์/.test(sub)) {
          const key = theme.categoryLabel || sub;
          const current = activityMap.get(key) || { count: 0, icon: sub, label: key, theme };
          current.count += 1;
          activityMap.set(key, current);
        } else if (room) {
          const current = gradeMap.get(room) || { count: 0, name: room, theme };
          current.count += 1;
          gradeMap.set(room, current);
        } else {
          const key = theme.categoryLabel || sub;
          const current = subjectMap.get(key) || { count: 0, icon: sub, label: key, theme };
          current.count += 1;
          subjectMap.set(key, current);
        }
      }
    }

    const grades = Array.from(gradeMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'th'));
    const activities = Array.from(activityMap.values()).sort((a, b) => b.count - a.count);
    const subjects = Array.from(subjectMap.values()).sort((a, b) => b.count - a.count);

    return { activities, grades, subjects };
  }, [settings, periods]);

  const scheduleClassroomOptions = useMemo(() => {
    const options = new Map<string, { label: string; value: string }>();
    workspaceClassrooms.forEach((classroom) => {
      options.set(classroom.name, {
        label: `${classroom.name}${classroom.academic_year ? ` (${classroom.academic_year})` : ''}`,
        value: classroom.name,
      });
    });
    settings.classroomOptions.forEach((classroom) => {
      if (!options.has(classroom)) options.set(classroom, { label: classroom, value: classroom });
    });
    if (cellDraft.classroom && !options.has(cellDraft.classroom)) {
      options.set(cellDraft.classroom, { label: cellDraft.classroom, value: cellDraft.classroom });
    }
    return Array.from(options.values());
  }, [cellDraft.classroom, settings.classroomOptions, workspaceClassrooms]);

  const classroomFilterOptions = useMemo(() => {
    const names = new Set<string>();
    scheduleClassroomOptions.forEach((opt) => {
      if (opt.value.trim()) names.add(opt.value.trim());
    });
    Object.values(settings.cells).forEach((cell) => {
      if (cell.classroom?.trim()) names.add(cell.classroom.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'th'));
  }, [scheduleClassroomOptions, settings.cells]);

  const teacherFilterOptions = useMemo(() => {
    const names = new Set<string>();
    if (identity.teacherName?.trim()) names.add(identity.teacherName.trim());
    settings.subjects.forEach((s) => {
      if (s.teacherName?.trim()) names.add(s.teacherName.trim());
    });
    Object.values(settings.cells).forEach((cell) => {
      if (cell.teacherName?.trim()) names.add(cell.teacherName.trim());
      if (cell.substituteTeacherName?.trim()) names.add(cell.substituteTeacherName.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'th'));
  }, [identity.teacherName, settings.cells, settings.subjects]);

  const activeSubstituteCount = useMemo(
    () => Object.values(settings.cells).filter((c) => Boolean(c.substituteTeacherName?.trim())).length,
    [settings.cells],
  );

  const hasScheduleFilter = filterClassroom !== 'all' || filterTeacher !== 'all';

  function matchesScheduleCellFilter(cell?: ScheduleCell | null): boolean {
    if (!cell || !cell.subject?.trim()) return !hasScheduleFilter;
    if (filterClassroom !== 'all') {
      const room = cell.classroom?.trim() || '';
      if (filterClassroom === '__shared__') {
        if (room !== '') return false;
      } else if (room !== filterClassroom) {
        return false;
      }
    }
    if (filterTeacher !== 'all') {
      if (filterTeacher === '__substitute__') {
        return Boolean(cell.substituteTeacherName?.trim());
      }
      const subjectTeacher = settings.subjects.find((s) => s.name === cell.subject)?.teacherName?.trim() || '';
      const assignedTeacher = cell.teacherName?.trim() || subjectTeacher || identity.teacherName?.trim() || '';
      const subTeacher = cell.substituteTeacherName?.trim() || '';
      if (assignedTeacher !== filterTeacher && subTeacher !== filterTeacher) {
        return false;
      }
    }
    return true;
  }

  function updateSettings(next: Partial<typeof settings>) {
    setSettings((current) => ({ ...current, ...next }));
  }

  function setScheduleView(nextView: 'table' | 'settings') {
    const next = new URLSearchParams(searchParams);
    next.set('view', 'schedule');
    next.set('scheduleView', nextView);
    setSearchParams(next);
  }

  function toggleDay(day: DayName) {
    const nextDays = settings.activeDays.includes(day)
      ? settings.activeDays.filter((item) => item !== day)
      : defaultDays.filter((item) => [...settings.activeDays, day].includes(item));

    updateSettings({ activeDays: nextDays.length ? nextDays : [day] });
  }

  function saveAll(nextSettings = settings) {
    const subjects = normalizeSubjects([
      ...nextSettings.subjects,
      { code: selectedSubjectCode.trim(), name: selectedSubject.trim() },
      ...Object.values(nextSettings.cells).map((cell) => ({
        code: cell.subjectCode || '',
        name: cell.subject,
      })),
    ]);
    const subjectOptions = Array.from(
      new Set([
        ...nextSettings.subjectOptions,
        ...subjects.map((subject) => subject.name),
        selectedSubject.trim(),
        ...Object.values(nextSettings.cells).map((cell) => cell.subject),
      ].filter(Boolean)),
    );
    const classroomOptions = Array.from(
      new Set([
        ...nextSettings.classroomOptions,
        selectedClassroom.trim(),
        ...Object.values(nextSettings.cells).map((cell) => cell.classroom),
      ].filter(Boolean)),
    );
    const normalizedSettings = { ...nextSettings, classroomOptions, subjects, subjectOptions };

    setSettings(normalizedSettings);
    saveScheduleSettings(normalizedSettings, workspaceId);
    persistSharedSchedule(normalizedSettings);
    setNotice('บันทึกตั้งค่าตารางสอนแล้ว หน้าเช็คเวลาเรียนจะเห็นคาบและรายวิชาจากตารางนี้');
  }

  function handleApplySchedule(result: ParsedScheduleResult, mode: 'replace' | 'merge') {
    const baseCells = mode === 'replace' ? {} : { ...settings.cells };
    const nextCells: Record<string, ScheduleCell> = { ...baseCells };

    result.cells.forEach((c) => {
      const key = makeScheduleCellKey(c.day, c.periodIndex);
      nextCells[key] = {
        classroom: c.classroom?.trim() || selectedClassroom || session.workspace?.classroomName || 'ป.5/1',
        subject: c.subjectName.trim(),
        subjectCode: c.subjectCode?.trim() || undefined,
      };
    });

    const newSubjectsMap = new Map<string, ScheduleSubjectOption>();
    settings.subjects.forEach((s) => newSubjectsMap.set(s.name, s));
    result.subjects.forEach((s) => {
      if (s.name) {
        newSubjectsMap.set(s.name, {
          code: s.code?.trim() || '',
          name: s.name.trim(),
          teacherName: s.teacherName?.trim() || '',
        });
      }
    });

    const subjects = Array.from(newSubjectsMap.values());
    const subjectOptions = Array.from(new Set([...settings.subjectOptions, ...subjects.map((s) => s.name)]));

    const nextSettings: typeof settings = {
      ...settings,
      cells: nextCells,
      subjects,
      subjectOptions,
      courseTitle: result.courseTitle?.trim() || settings.courseTitle,
      periodCount: result.periodCount || settings.periodCount,
      periodMinutes: result.periodMinutes || settings.periodMinutes,
      startTime: result.startTime?.trim() || settings.startTime,
      lunchStart: result.lunchStart?.trim() || settings.lunchStart,
      lunchEnd: result.lunchEnd?.trim() || settings.lunchEnd,
    };

    if (result.teacherName?.trim()) {
      const nextIdentity = { ...identity, teacherName: result.teacherName.trim() };
      setIdentity(nextIdentity);
      void saveCloudReportIdentity(workspaceId || '', nextIdentity);
    }

    saveAll(nextSettings);
    setNotice(`นำเข้าตารางสอนจากภาพถ่ายสำเร็จ! ตรวจพบ ${result.cells.length} คาบ (${result.subjects.length} รายวิชา)`);
  }

  function normalizeSubjects(subjects: ScheduleSubjectOption[]) {
    const subjectMap = new Map<string, ScheduleSubjectOption>();
    subjects.forEach((subject) => {
      const name = subject.name.trim();
      if (!name) return;
      const existing = subjectMap.get(name);
      subjectMap.set(name, {
        code: subject.code.trim() || existing?.code || '',
        name,
        teacherName: subject.teacherName?.trim() || existing?.teacherName || '',
      });
    });
    return Array.from(subjectMap.values());
  }

  function addSubject() {
    const name = subjectDraft.name.trim();
    if (!name) {
      setNotice('กรุณากรอกชื่อรายวิชาก่อนบันทึก');
      return;
    }

    const subjects = normalizeSubjects([...settings.subjects, { ...subjectDraft, name }]);
    const nextSettings = {
      ...settings,
      subjects,
      subjectOptions: Array.from(new Set([...settings.subjectOptions, ...subjects.map((subject) => subject.name)])),
    };
    setSelectedSubject(name);
    setSelectedSubjectCode(subjectDraft.code.trim());
    setSettings(nextSettings);
    saveScheduleSettings(nextSettings, workspaceId);
    persistSharedSchedule(nextSettings);
    setNotice(`เพิ่มรายวิชา ${name} แล้ว`);
  }

  function addQuickSubject() {
    const name = quickSubjectName.trim();
    if (!name) return;
    const subjects = normalizeSubjects([...settings.subjects, { code: '', name }]);
    const nextSettings = { ...settings, subjects, subjectOptions: Array.from(new Set([...settings.subjectOptions, name])) };
    setSettings(nextSettings);
    saveScheduleSettings(nextSettings, workspaceId);
    persistSharedSchedule(nextSettings);
    setSelectedSubject(name);
    setSelectedSubjectCode('');
    setCellDraft((current) => ({ ...current, subject: name, subjectCode: '' }));
    setQuickSubjectName('');
    setNotice(`เพิ่มรายวิชา ${name} แล้ว`);
  }

  function savePeriodSettings() {
    saveAll(settings);
    setNotice('บันทึกตั้งค่าคาบเรียนและวันเรียนแล้ว');
  }

  function saveSubjectSettings() {
    const subjects = normalizeSubjects(settings.subjects);
    const nextSettings = {
      ...settings,
      subjects,
      subjectOptions: subjects.map((subject) => subject.name),
    };
    setSettings(nextSettings);
    saveScheduleSettings(nextSettings, workspaceId);
    persistSharedSchedule(nextSettings);
    setNotice('บันทึกรายวิชาที่ใช้ใน dropdown แล้ว');
  }

  function saveClassroomSettings() {
    const classroom = selectedClassroom.trim();
    const classroomOptions = classroom
      ? Array.from(new Set([...settings.classroomOptions, classroom]))
      : settings.classroomOptions;
    const nextSettings = { ...settings, classroomOptions };
    setSettings(nextSettings);
    saveScheduleSettings(nextSettings, workspaceId);
    persistSharedSchedule(nextSettings);
    setNotice('บันทึกห้องเรียนที่ใช้ในตารางแล้ว');
  }

  function removeSubject(subjectName: string) {
    const subjects = settings.subjects.filter((subject) => subject.name !== subjectName);
    const subjectOptions = settings.subjectOptions.filter((name) => name !== subjectName);
    const nextSettings = { ...settings, subjects, subjectOptions };
    setSettings(nextSettings);
    saveScheduleSettings(nextSettings, workspaceId);
    persistSharedSchedule(nextSettings);
    setNotice(`ลบรายวิชา ${subjectName} ออกจาก dropdown แล้ว ตารางที่เคยกรอกไว้ยังคงข้อมูลเดิมเพื่อไม่ทำรายงานหาย`);
  }

  function updateCellDraftSubject(nextSubjectName: string) {
    const match = settings.subjects.find((subject) => subject.name === nextSubjectName);
    setCellDraft((current) => ({
      ...current,
      subject: nextSubjectName,
      subjectCode: match?.code || current.subjectCode || '',
    }));
  }

  function openCellEditor(day: DayName, periodIndex: number) {
    const key = makeScheduleCellKey(day, periodIndex);
    const current = settings.cells[key];
    const matchedSubject = settings.subjects.find((s) => s.name === (current?.subject || selectedSubject));
    const fallbackCell: ScheduleCell = {
      classroom: selectedClassroom.trim() || identity.classroomName,
      subject: selectedSubject.trim() || 'ไม่ระบุวิชา',
      subjectCode: selectedSubjectCode.trim() || undefined,
      teacherName: matchedSubject?.teacherName?.trim() || identity.teacherName || undefined,
    };
    setCellDraft(current ? { teacherName: matchedSubject?.teacherName?.trim() || identity.teacherName || '', ...current } : fallbackCell);
    setEditingCell({ day, periodIndex });
  }

  function saveEditingCell() {
    if (!editingCell) return;

    const subject = cellDraft.subject.trim();
    if (!subject) {
      setNotice('กรุณาเลือกรายวิชาก่อนบันทึกช่องตาราง');
      return;
    }

    const key = makeScheduleCellKey(editingCell.day, editingCell.periodIndex);
    const nextCell: ScheduleCell = {
      classroom: cellDraft.classroom.trim(),
      subject,
      subjectCode: cellDraft.subjectCode?.trim() || undefined,
      teacherName: cellDraft.teacherName?.trim() || undefined,
      substituteTeacherName: cellDraft.substituteTeacherName?.trim() || undefined,
      substituteDate: cellDraft.substituteDate?.trim() || undefined,
      substituteNote: cellDraft.substituteNote?.trim() || undefined,
    };
    const nextSettings = {
      ...settings,
      cells: {
        ...settings.cells,
        [key]: nextCell,
      },
    };
    saveAll(nextSettings);
    setSelectedSubject(nextCell.subject);
    setSelectedSubjectCode(nextCell.subjectCode || '');
    setSelectedClassroom(nextCell.classroom);
    setEditingCell(null);
    setNotice(`บันทึก ${nextCell.subject} ใน ${editingCell.day} คาบ ${editingCell.periodIndex} แล้ว`);
  }

  function clearEditingCell() {
    if (!editingCell) return;

    const key = makeScheduleCellKey(editingCell.day, editingCell.periodIndex);
    const nextCells = { ...settings.cells };
    delete nextCells[key];
    const nextSettings = { ...settings, cells: nextCells };
    setSettings(nextSettings);
    saveScheduleSettings(nextSettings, workspaceId);
    persistSharedSchedule(nextSettings);
    setEditingCell(null);
    setNotice(`ล้างช่อง ${editingCell.day} คาบ ${editingCell.periodIndex} แล้ว`);
  }

  function moveOrSwapCell(sourceKey: string, targetKey: string) {
    if (sourceKey === targetKey) {
      setMovingCellKey(null);
      return;
    }

    const sourceCell = settings.cells[sourceKey];
    if (!sourceCell) return;

    const targetCell = settings.cells[targetKey];
    const previousCells = { ...settings.cells };
    const nextCells = { ...settings.cells };

    if (targetCell) {
      // สลับตำแหน่งระหว่าง 2 คาบ (Swap)
      nextCells[targetKey] = sourceCell;
      nextCells[sourceKey] = targetCell;
      setLastActionUndo({
        message: `สลับคาบเรียนระหว่าง "${sourceCell.subject}" กับ "${targetCell.subject}" เรียบร้อย`,
        previousCells,
      });
      setNotice(`สลับคาบเรียนระหว่าง "${sourceCell.subject}" กับ "${targetCell.subject}" เรียบร้อย`);
    } else {
      // ย้ายไปยังช่องว่าง (Move to empty)
      delete nextCells[sourceKey];
      nextCells[targetKey] = sourceCell;
      setLastActionUndo({
        message: `ย้าย "${sourceCell.subject}${sourceCell.classroom ? ` (${sourceCell.classroom})` : ''}" ไปยังช่องใหม่เรียบร้อย`,
        previousCells,
      });
      setNotice(`ย้ายคาบ "${sourceCell.subject}${sourceCell.classroom ? ` (${sourceCell.classroom})` : ''}" ไปยังช่องใหม่เรียบร้อย`);
    }

    const nextSettings = { ...settings, cells: nextCells };
    saveAll(nextSettings);
    setDraggedCellKey(null);
    setDragOverCellKey(null);
    setMovingCellKey(null);
    setIsDraggingNow(false);
  }

  function undoLastMove() {
    if (!lastActionUndo) return;
    const nextSettings = { ...settings, cells: lastActionUndo.previousCells };
    saveAll(nextSettings);
    setNotice(`เลิกทำการย้าย/สลับคาบเรียนแล้ว`);
    setLastActionUndo(null);
  }

  function printSchedule() {
    saveAll();

    const documentCode = buildOfficialDocumentCode('CC-SCH', getBangkokDate(), identity.classroomName);
    const thaiDate = formatThaiOfficialDate(getBangkokDate());
    const isSafeLogoUrl =
      typeof printLogoDataUrl === 'string' &&
      /^(data:image\/(png|jpeg|jpg|webp|gif);base64,|https:\/\/)/i.test(printLogoDataUrl.trim());
    const logoHtml = isSafeLogoUrl
      ? `<img class="sch-logo" src="${escapeOfficialHtml(printLogoDataUrl.trim())}" alt="โลโก้โรงเรียน" />`
      : '';

    // Header columns HTML for print window
    const headColumnsHtml = scheduleColumns.map((col) => {
      if (col.type === 'lunch') {
        return `<th style="width: 14mm;">พักกลางวัน<span class="sch-period-time">${escapeOfficialHtml(col.start)}-${escapeOfficialHtml(col.end)} น.</span></th>`;
      }
      return `<th>คาบที่ ${escapeOfficialHtml(String(col.period.index))}<span class="sch-period-time">${escapeOfficialHtml(col.period.start)}-${escapeOfficialHtml(col.period.end)} น.</span></th>`;
    }).join('');

    const dayColorClasses: Record<string, string> = {
      'จันทร์': 'day-mon',
      'อังคาร': 'day-tue',
      'พุธ': 'day-wed',
      'พฤหัสบดี': 'day-thu',
      'ศุกร์': 'day-fri',
      'เสาร์': 'day-sat',
      'อาทิตย์': 'day-sun',
    };

    const bodyRowsHtml = settings.activeDays.map((day, dayIndex) => {
      const dayClass = dayColorClasses[day] || '';
      const cellsHtml = scheduleColumns.map((col) => {
        if (col.type === 'lunch') {
          return dayIndex === 0
            ? `<td class="sch-lunch-cell" rowspan="${settings.activeDays.length}">พักรับประทานอาหารกลางวัน</td>`
            : '';
        }
        const cell = settings.cells[makeScheduleCellKey(day, col.period.index)];
        if (cell && cell.subject.trim()) {
          return `<td class="sch-cell sch-cell-active">
            <div class="sch-cell-code">${escapeOfficialHtml(cell.subjectCode || '')}</div>
            <div class="sch-cell-subject">${escapeOfficialHtml(cell.subject)}</div>
            ${cell.classroom ? `<div class="sch-cell-room">[${escapeOfficialHtml(cell.classroom)}]</div>` : ''}
          </td>`;
        }
        return `<td class="sch-cell"><span style="color:#cbd5e1;">-</span></td>`;
      }).join('');

      return `<tr>
        <th class="sch-day-cell ${dayClass}">${escapeOfficialHtml(day)}</th>
        ${cellsHtml}
      </tr>`;
    }).join('');

    const workloadItemsHtml = workloadSummary.items.map((it, idx) => {
      const rooms = Array.from(it.classrooms).join(', ');
      return `<span class="sch-workload-item">${idx + 1}. <strong>${escapeOfficialHtml(it.code ? `${it.code} ` : '')}${escapeOfficialHtml(it.name)}</strong> ${rooms ? `(${escapeOfficialHtml(rooms)})` : ''} <u>${it.count} คาบ</u></span>`;
    }).join(' &nbsp;•&nbsp; ');

    // 1. Try opening clean, dedicated standalone print window (eliminates all UI clutter)
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.opener = null;
      const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>ตารางสอนครูรายบุคคล - ${escapeOfficialHtml(identity.teacherName || 'ครูผู้สอน')} (ปีการศึกษา ${escapeOfficialHtml(identity.academicYear)})</title>
  <style>
    @font-face {
      font-family: 'TH Sarabun New';
      font-style: normal;
      font-weight: 400;
      src: url('/fonts/THSarabun.ttf') format('truetype');
    }
    @font-face {
      font-family: 'TH Sarabun New';
      font-style: normal;
      font-weight: 700;
      src: url('/fonts/THSarabun-Bold.ttf') format('truetype');
    }
    @page {
      size: A4 landscape;
      margin: 6mm 8mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #0f172a;
      font-family: 'TH Sarabun New', 'TH Sarabun PSK', 'Sarabun', Tahoma, sans-serif;
      font-size: 13pt;
      line-height: 1.15;
    }
    .print-container {
      width: 281mm;
      max-height: 196mm;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .sch-header {
      display: grid;
      grid-template-columns: 20mm 1fr 20mm;
      align-items: center;
      border-bottom: 2px solid #0f2742;
      padding-bottom: 1.5mm;
    }
    .sch-logo-frame {
      width: 20mm;
      height: 20mm;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sch-logo {
      max-width: 19mm;
      max-height: 19mm;
      object-fit: contain;
    }
    .sch-title-block {
      text-align: center;
    }
    .sch-school-name {
      font-size: 17pt;
      font-weight: 700;
      color: #0f2742;
      line-height: 1.08;
      margin: 0;
    }
    .sch-doc-title {
      font-size: 14.5pt;
      font-weight: 700;
      color: #0369a1;
      line-height: 1.12;
      margin-top: 0.5mm;
    }
    .sch-teacher-info {
      font-size: 12.5pt;
      font-weight: 700;
      color: #1e293b;
      line-height: 1.12;
      margin-top: 0.8mm;
    }
    .sch-meta-bar {
      display: flex;
      justify-content: space-between;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 1.5mm;
      padding: 0.8mm 3mm;
      font-size: 10pt;
      color: #334155;
      margin-top: 1.5mm;
    }
    .sch-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-top: 2mm;
      border: 1.5px solid #0f2742;
    }
    .sch-table th, .sch-table td {
      border: 1px solid #94a3b8;
      text-align: center;
      padding: 1mm 0.8mm;
      vertical-align: middle;
      overflow: hidden;
    }
    .sch-table thead th {
      background: #e2e8f0;
      color: #0f2742;
      font-weight: 700;
      font-size: 11.5pt;
      border-bottom: 1.5px solid #0f2742;
      padding: 1.2mm 0.8mm;
      line-height: 1.08;
    }
    .sch-table thead th.day-header {
      width: 22mm;
      background: #cbd5e1;
    }
    .sch-period-time {
      font-size: 9pt;
      font-weight: 400;
      color: #475569;
      display: block;
      margin-top: 0.3mm;
    }
    .sch-day-cell {
      font-size: 13pt;
      font-weight: 700;
      width: 22mm;
      line-height: 1.1;
    }
    .day-mon { background: #fef9c3 !important; color: #713f12 !important; border-left: 3.5mm solid #eab308 !important; }
    .day-tue { background: #fce7f3 !important; color: #831843 !important; border-left: 3.5mm solid #ec4899 !important; }
    .day-wed { background: #dcfce7 !important; color: #14532d !important; border-left: 3.5mm solid #22c55e !important; }
    .day-thu { background: #ffedd5 !important; color: #7c2d12 !important; border-left: 3.5mm solid #f97316 !important; }
    .day-fri { background: #e0f2fe !important; color: #0c4a6e !important; border-left: 3.5mm solid #0ea5e9 !important; }
    .day-sat { background: #f3e8ff !important; color: #581c87 !important; border-left: 3.5mm solid #a855f7 !important; }
    .day-sun { background: #fee2e2 !important; color: #7f1d1d !important; border-left: 3.5mm solid #ef4444 !important; }
    
    .sch-cell {
      height: 13mm;
      background: #ffffff;
      padding: 0.8mm 0.8mm;
      line-height: 1.05;
    }
    .sch-cell-active {
      background: #f0fdfa;
    }
    .sch-cell-code {
      font-size: 10.5pt;
      font-weight: 700;
      color: #0f172a;
    }
    .sch-cell-subject {
      font-size: 12pt;
      font-weight: 700;
      color: #0369a1;
      margin-top: 0.2mm;
      line-height: 1.05;
    }
    .sch-cell-room {
      font-size: 9pt;
      color: #64748b;
      margin-top: 0.2mm;
    }
    .sch-lunch-cell {
      background: #f8fafc;
      color: #334155;
      font-weight: 700;
      font-size: 10.5pt;
      writing-mode: vertical-rl;
      text-orientation: mixed;
      letter-spacing: 0.1em;
      line-height: 1.1;
    }
    
    .sch-workload-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border: 1px solid #94a3b8;
      border-top: none;
      background: #f8fafc;
      padding: 1.2mm 2.5mm;
      font-size: 9.5pt;
    }
    .sch-workload-list {
      display: flex;
      flex-wrap: wrap;
      gap: 1mm 3mm;
      color: #1e293b;
    }
    .sch-workload-item {
      display: inline-flex;
      align-items: center;
      gap: 0.5mm;
    }
    .sch-workload-total {
      font-weight: 700;
      color: #0891b2;
      white-space: nowrap;
      padding-left: 2.5mm;
      border-left: 1px solid #cbd5e1;
    }

    .sch-cert {
      background: #f0fdfa;
      border: 1px solid #99f6e4;
      border-left: 1.2mm solid #0891b2;
      border-radius: 1.5mm;
      color: #134e4a;
      font-size: 9.5pt;
      padding: 1mm 2mm;
      margin-top: 2mm;
      text-align: center;
    }

    .sch-signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4mm;
      text-align: center;
      margin-top: 3.5mm;
      font-size: 11pt;
      line-height: 1.12;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sch-signatures p {
      margin: 0;
    }
    .sch-signatures p + p {
      margin-top: 1mm;
    }

    .sch-footer {
      border-top: 1px solid #94a3b8;
      display: flex;
      justify-content: space-between;
      font-size: 8pt;
      color: #64748b;
      padding-top: 0.8mm;
      margin-top: 1.5mm;
    }
  </style>
</head>
<body>
  <div class="print-container">
    <header class="sch-header">
      <div class="sch-logo-frame">
        ${logoHtml}
      </div>
      <div class="sch-title-block">
        <h1 class="sch-school-name">${escapeOfficialHtml(identity.schoolName || 'โรงเรียน')}</h1>
        <div class="sch-doc-title">ตารางสอนครูรายบุคคล (Teacher's Timetable)</div>
        <div class="sch-teacher-info">
          ครูผู้สอน: ${escapeOfficialHtml(identity.teacherName || '...........................................')} 
          &nbsp;&nbsp;|&nbsp;&nbsp; ตำแหน่ง: ครู 
          &nbsp;&nbsp;|&nbsp;&nbsp; ประจำชั้น: ${escapeOfficialHtml(identity.classroomName || 'ชั้น ป.5')}
          &nbsp;&nbsp;|&nbsp;&nbsp; ภาคเรียนที่ 1 ปีการศึกษา ${escapeOfficialHtml(identity.academicYear || '2569')}
        </div>
      </div>
      <div></div>
    </header>

    <div class="sch-meta-bar">
      <span>รหัสเอกสาร: <strong>${escapeOfficialHtml(documentCode)}</strong></span>
      <span>ตารางสอนประจำสัปดาห์: <strong>${escapeOfficialHtml(settings.courseTitle || 'ตารางสอน')}</strong></span>
      <span>ภาระงานสอน: <strong>${workloadSummary.totalPeriods} คาบ/สัปดาห์ (${workloadSummary.totalHours} ชม.)</strong></span>
      <span>ข้อมูล ณ วันที่: <strong>${escapeOfficialHtml(thaiDate)}</strong></span>
    </div>

    <table class="sch-table">
      <thead>
        <tr>
          <th class="day-header">วัน / เวลา</th>
          ${headColumnsHtml}
        </tr>
      </thead>
      <tbody>
        ${bodyRowsHtml}
      </tbody>
    </table>

    <div class="sch-workload-strip">
      <div class="sch-workload-list">
        <strong>สรุปรายวิชาที่สอน:</strong>
        ${workloadItemsHtml || '<span>ยังไม่มีรายวิชาในตาราง</span>'}
      </div>
      <div class="sch-workload-total">
        รวมทั้งสิ้น ${workloadSummary.totalPeriods} คาบ / สัปดาห์
      </div>
    </div>

    <div class="sch-cert">
      ขอรับรองว่าตารางสอนฉบับนี้ ได้รับการจัดสรรคาบเรียนและรายวิชาถูกต้องตามโครงสร้างหลักสูตรสถานศึกษา และตารางการจัดกิจกรรมการเรียนรู้
    </div>

    <div class="sch-signatures">
      <div>
        <p>ลงชื่อ......................................................ครูผู้สอน</p>
        <p>(${escapeOfficialHtml(identity.teacherName || '......................................................')})</p>
        <p style="font-size:9.5pt; color:#475569;">ครูผู้รับผิดชอบการสอน</p>
      </div>
      <div>
        <p>ลงชื่อ......................................................หัวหน้าวิชาการ</p>
        <p>(${escapeOfficialHtml(identity.academicHeadName || '......................................................')})</p>
        <p style="font-size:9.5pt; color:#475569;">หัวหน้าฝ่ายบริหารงานวิชาการ</p>
      </div>
      <div>
        <p>ลงชื่อ......................................................ผู้อำนวยการโรงเรียน</p>
        <p>(${escapeOfficialHtml(identity.directorName || '......................................................')})</p>
        <p style="font-size:9.5pt; color:#475569;">ผู้อำนวยการ${escapeOfficialHtml(identity.schoolName || 'โรงเรียน')}</p>
      </div>
    </div>

    <div class="sch-footer">
      <span>เอกสารควบคุมภายในสถานศึกษา · จัดทำและพิมพ์จากระบบ ClassCare 360</span>
      <span>${escapeOfficialHtml(documentCode)} · หน้า 1/1</span>
    </div>
  </div>

  <script>
    window.addEventListener('load', () => {
      window.focus();
      window.print();
    });
  </script>
</body>
</html>`;

      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
      return;
    }

    // 2. Fallback if popup blocked: print on current page with upgraded schedule-print-sheet
    window.print();
  }

  const dayColorBadgeClasses: Record<string, string> = {
    'จันทร์': 'bg-amber-100 text-amber-900 border-l-4 border-amber-500',
    'อังคาร': 'bg-pink-100 text-pink-900 border-l-4 border-pink-500',
    'พุธ': 'bg-emerald-100 text-emerald-900 border-l-4 border-emerald-500',
    'พฤหัสบดี': 'bg-orange-100 text-orange-900 border-l-4 border-orange-500',
    'ศุกร์': 'bg-sky-100 text-sky-900 border-l-4 border-sky-500',
    'เสาร์': 'bg-purple-100 text-purple-900 border-l-4 border-purple-500',
    'อาทิตย์': 'bg-rose-100 text-rose-900 border-l-4 border-rose-500',
  };

  const thaiDayPillThemes: Record<DayName, { active: string; idle: string; border: string }> = {
    'จันทร์': { active: 'bg-amber-400 text-amber-950 font-black shadow-sm ring-2 ring-amber-300', idle: 'bg-white text-slate-700 hover:bg-amber-50', border: 'border-amber-300' },
    'อังคาร': { active: 'bg-pink-500 text-white font-black shadow-sm ring-2 ring-pink-300', idle: 'bg-white text-slate-700 hover:bg-pink-50', border: 'border-pink-300' },
    'พุธ': { active: 'bg-emerald-600 text-white font-black shadow-sm ring-2 ring-emerald-300', idle: 'bg-white text-slate-700 hover:bg-emerald-50', border: 'border-emerald-300' },
    'พฤหัสบดี': { active: 'bg-orange-500 text-white font-black shadow-sm ring-2 ring-orange-300', idle: 'bg-white text-slate-700 hover:bg-orange-50', border: 'border-orange-300' },
    'ศุกร์': { active: 'bg-sky-500 text-white font-black shadow-sm ring-2 ring-sky-300', idle: 'bg-white text-slate-700 hover:bg-sky-50', border: 'border-sky-300' },
    'เสาร์': { active: 'bg-purple-600 text-white font-black shadow-sm ring-2 ring-purple-300', idle: 'bg-white text-slate-700 hover:bg-purple-50', border: 'border-purple-300' },
    'อาทิตย์': { active: 'bg-rose-500 text-white font-black shadow-sm ring-2 ring-rose-300', idle: 'bg-white text-slate-700 hover:bg-rose-50', border: 'border-rose-300' },
  };

  const renderMobileDayCards = (targetDay: DayName) => {
    return (
      <div className="space-y-2.5">
        {scheduleColumns.map((column) => {
          if (column.type === 'lunch') {
            return (
              <div
                key={`mobile-lunch-${column.key}`}
                className="flex items-center gap-3 rounded-2xl border border-amber-200/90 bg-gradient-to-r from-amber-50 to-orange-50/70 p-3 sm:p-3.5 text-amber-950 shadow-2xs"
              >
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700 ring-1 ring-amber-200">
                  <Utensils size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-black">พักรับประทานอาหารกลางวัน</p>
                  <p className="text-[11px] font-bold text-amber-700">{column.start} - {column.end} น.</p>
                </div>
              </div>
            );
          }

          const { period } = column;
          const key = makeScheduleCellKey(targetDay, period.index);
          const cell = settings.cells[key];
          const hasContent = Boolean(cell && cell.subject?.trim());
          const theme = hasContent ? getScheduleTheme(cell.subject, cell.classroom) : null;
          const matchesFilter = matchesScheduleCellFilter(cell);

          if (hasContent && theme) {
            return (
              <div
                key={key}
                onClick={() => openCellEditor(targetDay, period.index)}
                role="button"
                tabIndex={0}
                className={`group relative flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-all shadow-sm active:scale-[0.99] cursor-pointer ${theme.card} ${
                  hasScheduleFilter && !matchesFilter ? 'opacity-25 scale-[0.98]' : ''
                } ${cell.substituteTeacherName?.trim() ? 'ring-2 ring-amber-400' : ''}`}
              >
                {/* Left: Period & Time info */}
                <div className="flex flex-col items-center justify-center rounded-xl bg-black/20 px-2.5 py-1.5 min-w-[56px] text-center text-white shrink-0">
                  <span className="text-[10px] font-black uppercase tracking-wider opacity-85">{period.label}</span>
                  <span className="text-[11px] font-black">{period.start}</span>
                  <span className="text-[9.5px] opacity-75">{period.end}</span>
                </div>

                {/* Center: Subject & Class */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`text-[10.5px] font-mono font-black ${theme.codeTag}`}>
                      {cell.subjectCode || '—'}
                    </span>
                    {formatScheduleClassroom(cell.classroom) ? (
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.2 text-[10px] font-black ${theme.badge}`}>
                        <Users size={10} className="opacity-75" />
                        {formatScheduleClassroom(cell.classroom)}
                      </span>
                    ) : (
                      <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[9px] font-bold opacity-80">
                        ทุกห้อง
                      </span>
                    )}
                    {cell.substituteTeacherName?.trim() ? (
                      <span className="rounded-full bg-amber-400 px-2 py-0.2 text-[10px] font-black text-amber-950">
                        สอนแทน: {cell.substituteTeacherName.trim()}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-black truncate">
                    <SubjectLucideIcon subject={cell.subject} size={15} className="shrink-0 opacity-90" />
                    <span className="truncate">{cell.subject}</span>
                  </p>
                  <p className="text-[10.5px] opacity-80 truncate">
                    {cell.teacherName?.trim() ? `ครู${cell.teacherName.trim()} · ` : ''}
                    {theme.categoryLabel}
                  </p>
                </div>

                {/* Right: Edit Button */}
                <div className="shrink-0">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/20 text-white group-hover:bg-white/30 transition shadow-2xs">
                    <Settings2 size={16} />
                  </span>
                </div>
              </div>
            );
          }

          // Empty slot card
          return (
            <div
              key={key}
              onClick={() => openCellEditor(targetDay, period.index)}
              role="button"
              tabIndex={0}
              className="flex items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-slate-200/90 bg-white/90 p-3 text-left transition-all hover:border-sky-400 hover:bg-sky-50/50 active:scale-[0.99] cursor-pointer shadow-2xs"
            >
              <div className="flex flex-col items-center justify-center rounded-xl bg-slate-100 px-2.5 py-1.5 min-w-[56px] text-center text-slate-700 shrink-0">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider">{period.label}</span>
                <span className="text-[11px] font-black text-slate-800">{period.start}</span>
                <span className="text-[9.5px] text-slate-500">{period.end}</span>
              </div>

              <div className="flex-1 flex items-center gap-2 text-slate-400">
                <div className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-slate-500">
                  <Plus size={15} />
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-600 block">ว่าง (ยังไม่มีวิชา)</span>
                  <span className="text-[10.5px] text-slate-400 font-medium">แตะเพื่อกำหนดวิชาในคาบนี้</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <main className="app-page pb-32 sm:pb-12">
      <SchoolDayNotice calendar={sharedCalendar} />
      <style>{`
        @font-face {
          font-family: 'TH Sarabun PSK';
          font-style: normal;
          font-weight: 400;
          src: url('/fonts/THSarabun.ttf') format('truetype');
        }
        @font-face {
          font-family: 'TH Sarabun PSK';
          font-style: normal;
          font-weight: 700;
          src: url('/fonts/THSarabun-Bold.ttf') format('truetype');
        }
        @media print {
          @page { size: A4 landscape; margin: 6mm 8mm; }
          html, body { background: #fff !important; font-family: 'TH Sarabun New', 'TH Sarabun PSK', serif !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; margin: 0 !important; padding: 0 !important; }
          .app-shell, .app-shell.is-sidebar-collapsed, .app-shell-main, #classcare-main-content { display: block !important; width: 100% !important; margin: 0 !important; padding: 0 !important; }
          .app-sidebar, .app-shell-sidebar, .app-topbar, .app-mobile-nav, .print-hidden, .no-print, .cc-skip-link, .system-toast-stack, .system-loading-overlay, .app-context-nav, .support-widget, .app-ambient-background, .app-ambient-snow-overlay, .app-shell-ambient, .system-broadcast-banner { display: none !important; }
          .app-page { padding: 0 !important; margin: 0 !important; background: #fff !important; }
          .app-page > :not(.schedule-print-sheet) { display: none !important; }
          .schedule-screen { display: none !important; }
          .schedule-print-sheet { box-sizing: border-box !important; display: block !important; width: 281mm !important; max-height: 196mm !important; margin: 0 auto !important; padding: 0 !important; color: #0f172a !important; font-size: 13pt !important; line-height: 1.15 !important; page-break-inside: avoid !important; break-inside: avoid !important; }
          .schedule-print-sheet * { font-family: 'TH Sarabun New', 'TH Sarabun PSK', 'Noto Sans Thai', sans-serif !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      {/* Upgraded Authentic Thai Timetable Sheet (Used for in-page fallback print) */}
      <section className="schedule-print-sheet hidden bg-white p-2 text-slate-900">
        <div className="w-full max-h-[196mm] flex flex-col justify-between">
          <header className="grid grid-cols-[20mm_1fr_20mm] items-center border-b-2 border-slate-900 pb-1.5">
            <div className="flex h-16 w-16 items-center justify-center">
              {printLogoDataUrl ? (
                <img alt="school logo" className="max-h-16 max-w-16 object-contain" src={printLogoDataUrl} />
              ) : null}
            </div>
            <div className="text-center">
              <h1 className="text-xl font-bold leading-tight text-slate-900">{identity.schoolName || 'โรงเรียน'}</h1>
              <p className="mt-0.5 text-base font-bold text-sky-800">ตารางสอนครูรายบุคคล (Teacher's Timetable)</p>
              <p className="mt-1 text-sm font-bold text-slate-800">
                ครูผู้สอน: {identity.teacherName || '...........................................'} &nbsp;|&nbsp; 
                ตำแหน่ง: ครู &nbsp;|&nbsp; 
                ประจำชั้น: {identity.classroomName || 'ชั้น ป.5'} &nbsp;|&nbsp; 
                ภาคเรียนที่ 1 ปีการศึกษา {identity.academicYear || '2569'}
              </p>
            </div>
            <div />
          </header>

          <div className="mt-1.5 flex justify-between rounded-md border border-slate-300 bg-slate-50 px-3 py-1 text-xs text-slate-700">
            <span>รหัสเอกสาร: <strong>{buildOfficialDocumentCode('CC-SCH', getBangkokDate(), identity.classroomName)}</strong></span>
            <span>ตารางสอนประจำสัปดาห์: <strong>{settings.courseTitle || 'ตารางสอน'}</strong></span>
            <span>ภาระงานสอน: <strong>{workloadSummary.totalPeriods} คาบ/สัปดาห์ ({workloadSummary.totalHours} ชม.)</strong></span>
            <span>ข้อมูล ณ วันที่: <strong>{formatThaiOfficialDate(getBangkokDate())}</strong></span>
          </div>

          <table className="mt-2 w-full border-collapse border border-slate-900 text-center text-xs">
            <thead>
              <tr className="bg-slate-200 text-slate-900">
                <th className="w-20 border border-slate-400 bg-slate-300 p-1.5 text-sm font-bold">วัน / เวลา</th>
                {scheduleColumns.map((column) =>
                  column.type === 'lunch' ? (
                    <th className="w-14 border border-slate-400 p-1 text-xs font-bold" key={column.key}>
                      พักกลางวัน
                      <span className="block text-[10px] font-normal text-slate-600">{column.start}-{column.end} น.</span>
                    </th>
                  ) : (
                    <th className="border border-slate-400 p-1 text-xs font-bold" key={column.period.index}>
                      คาบที่ {column.period.index}
                      <span className="block text-[10px] font-normal text-slate-600">{column.period.start}-{column.period.end} น.</span>
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {settings.activeDays.map((day, dayIndex) => {
                const dayBadge = dayColorBadgeClasses[day] || 'bg-slate-100 text-slate-900';
                return (
                  <tr key={day}>
                    <th className={`w-20 border border-slate-400 p-1.5 text-sm font-bold ${dayBadge}`}>{day}</th>
                    {scheduleColumns.map((column) => {
                      if (column.type === 'lunch') {
                        return dayIndex === 0 ? (
                          <td
                            className="border border-slate-400 bg-slate-50 p-1 align-middle text-xs font-bold text-slate-700"
                            key={column.key}
                            rowSpan={settings.activeDays.length}
                            style={{ writingMode: 'vertical-rl', letterSpacing: '0.1em' }}
                          >
                            พักรับประทานอาหารกลางวัน
                          </td>
                        ) : null;
                      }

                      const { period } = column;
                      const cell = settings.cells[makeScheduleCellKey(day, period.index)];
                      return (
                        <td className="h-12 border border-slate-400 p-1 align-middle text-xs leading-tight" key={period.index}>
                          {cell && cell.subject.trim() ? (
                            <>
                              <div className="font-bold text-slate-900">{cell.subjectCode || ''}</div>
                              <div className="mt-0.5 font-bold text-sky-700">{cell.subject}</div>
                              {cell.classroom ? (
                                <div className="mt-0.5 text-[10px] text-slate-500">[{cell.classroom}]</div>
                              ) : null}
                            </>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Workload summary strip */}
          <div className="flex items-center justify-between border-x border-b border-slate-400 bg-slate-50 px-3 py-1 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-800">
              <strong>สรุปรายวิชาที่สอน:</strong>
              {workloadSummary.items.map((it, idx) => {
                const rooms = Array.from(it.classrooms).join(', ');
                return (
                  <span key={it.name}>
                    {idx + 1}. <strong>{it.code ? `${it.code} ` : ''}{it.name}</strong> {rooms ? `(${rooms})` : ''} <u>{it.count} คาบ</u>
                  </span>
                );
              })}
            </div>
            <div className="whitespace-nowrap border-l border-slate-300 pl-3 font-bold text-cyan-800">
              รวมทั้งสิ้น {workloadSummary.totalPeriods} คาบ / สัปดาห์
            </div>
          </div>

          <div className="mt-2 rounded-md border border-teal-200 border-l-4 border-l-teal-600 bg-teal-50/80 px-2.5 py-1 text-center text-[11px] text-teal-900">
            ขอรับรองว่าตารางสอนฉบับนี้ ได้รับการจัดสรรคาบเรียนและรายวิชาถูกต้องตามโครงสร้างหลักสูตรสถานศึกษา และตารางการจัดกิจกรรมการเรียนรู้
          </div>

          <div className="mt-3 grid grid-cols-3 gap-6 text-center text-sm leading-normal">
            <div>
              <p>ลงชื่อ......................................................ครูผู้สอน</p>
              <p className="mt-1">({identity.teacherName || '......................................................'})</p>
              <p className="text-xs text-slate-500">ครูผู้รับผิดชอบการสอน</p>
            </div>
            <div>
              <p>ลงชื่อ......................................................หัวหน้าวิชาการ</p>
              <p className="mt-1">({identity.academicHeadName || '......................................................'})</p>
              <p className="text-xs text-slate-500">หัวหน้าฝ่ายบริหารงานวิชาการ</p>
            </div>
            <div>
              <p>ลงชื่อ......................................................ผู้อำนวยการโรงเรียน</p>
              <p className="mt-1">({identity.directorName || '......................................................'})</p>
              <p className="text-xs text-slate-500">ผู้อำนวยการ{identity.schoolName || 'โรงเรียน'}</p>
            </div>
          </div>

          <div className="mt-2 flex justify-between border-t border-slate-400 pt-1 text-[10px] text-slate-500">
            <span>เอกสารควบคุมภายในสถานศึกษา · จัดทำและพิมพ์จากระบบ ClassCare 360</span>
            <span>{buildOfficialDocumentCode('CC-SCH', getBangkokDate(), identity.classroomName)} · หน้า 1/1</span>
          </div>
        </div>
      </section>

      <div className="schedule-screen">
        {/* 📱 Mobile Top Navigation Bar (Visible only on < lg) */}
        <div className="lg:hidden space-y-3 mb-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            {/* View Switcher: ตารางสอน vs ตั้งค่า */}
            <div className="flex items-center p-1 bg-slate-100/90 rounded-2xl border border-slate-200/80">
              <button
                type="button"
                onClick={() => setScheduleView('table')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all ${
                  activeView === 'table'
                    ? 'bg-white text-slate-950 shadow-xs border border-slate-200/60'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarRange size={14} className={activeView === 'table' ? 'text-emerald-700' : ''} />
                <span>ตารางสอน</span>
              </button>
              <button
                type="button"
                onClick={() => setScheduleView('settings')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all ${
                  activeView === 'settings'
                    ? 'bg-white text-slate-950 shadow-xs border border-slate-200/60'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Settings2 size={14} className={activeView === 'settings' ? 'text-amber-600' : ''} />
                <span>ตั้งค่า</span>
              </button>
            </div>

            {/* Quick Mobile Actions */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsOcrModalOpen(true)}
                className="inline-flex h-9 items-center gap-1 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-2.5 text-xs font-black text-white shadow-2xs active:scale-95"
                title="สแกนตารางสอน AI Vision"
              >
                <Sparkles size={14} className="text-amber-300 animate-pulse" />
                <span className="hidden xs:inline">สแกน AI</span>
              </button>
              <button
                type="button"
                onClick={() => saveAll()}
                className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#2F7D5B] text-white px-2.5 text-xs font-black shadow-2xs active:scale-95"
                title="บันทึกตาราง"
              >
                <Save size={14} />
                <span>บันทึก</span>
              </button>
              <button
                type="button"
                onClick={printSchedule}
                className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-2xs active:scale-95"
                title="พิมพ์ A4 แนวนอน"
              >
                <Printer size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* 🖥️ Desktop Executive Command Header (Hidden on Mobile) */}
        <div className="hidden lg:block mb-5">
          <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-4 shadow-[0_10px_30px_rgba(15,23,42,0.04)] backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/90">
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* Left: Title, School Badge, and Context Subtitle */}
              <div className="min-w-0">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 shadow-xs dark:bg-emerald-950/50 dark:text-emerald-400">
                    <CalendarRange size={20} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h1 className="text-xl font-black text-slate-950 dark:text-white">
                        จัดตารางสอนและตารางเรียน
                      </h1>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {identity.schoolName}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                      {identity.teacherName ? `${identity.teacherName} · ` : ''}ปีการศึกษา {identity.academicYear} · {settings.periodCount} คาบ/วัน ({settings.activeDays.length} วันทำการ) · กรอกแล้ว {completion}%
                    </p>
                  </div>
                </div>
              </div>

              {/* Center: Sleek Segmented Switcher */}
              <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
                <button
                  type="button"
                  onClick={() => setScheduleView('table')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                    activeView === 'table'
                      ? 'bg-white text-slate-950 shadow-sm border border-slate-200/60 dark:bg-slate-900 dark:text-white dark:border-slate-700'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Calendar size={14} className={activeView === 'table' ? 'text-emerald-700' : ''} />
                  <span>ตารางสอน</span>
                  <span className="rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5 text-[10.5px] font-black">
                    {usedCells}/{totalCells}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleView('settings')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                    activeView === 'settings'
                      ? 'bg-white text-slate-950 shadow-sm border border-slate-200/60 dark:bg-slate-900 dark:text-white dark:border-slate-700'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Settings2 size={14} className={activeView === 'settings' ? 'text-amber-600' : ''} />
                  <span>ตั้งค่าคาบและวิชา</span>
                </button>
              </div>

              {/* Right: Quick Action Group */}
              <div className="flex items-center gap-2">
                {activeView === 'table' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setIsOcrModalOpen(true)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 px-3.5 text-xs font-black text-white shadow-sm shadow-violet-500/20 hover:scale-[1.02] active:scale-[0.98] transition-all"
                      title="ถ่ายภาพตารางสอนกระดาษเพื่อนำเข้าสู่ระบบด้วย AI Vision"
                    >
                      <Sparkles size={14} className="text-amber-300 animate-pulse" />
                      <span>สแกน AI Vision</span>
                      <span className="rounded bg-white/20 px-1 py-0.2 text-[9px] font-black uppercase">AI</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => saveAll()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#2F7D5B] text-white px-3.5 text-xs font-black shadow-sm hover:bg-[#27684c] active:scale-[0.98] transition-all"
                      title="บันทึกข้อมูลตารางสอนทั้งหมด"
                    >
                      <Save size={14} />
                      <span>บันทึกตาราง</span>
                    </button>

                    <button
                      type="button"
                      onClick={printSchedule}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 text-xs font-black text-slate-700 shadow-2xs hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition-all"
                      title="พิมพ์ตารางสอนขนาด A4 แนวนอน"
                    >
                      <Printer size={14} />
                      <span>พิมพ์ A4</span>
                    </button>

                    <Link
                      to="/app/dashboard?view=reports&reportView=subject-attendance"
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 text-xs font-black text-slate-700 shadow-2xs hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition-all"
                      title="ดูรายงานเวลาเรียนและตารางสอน"
                    >
                      <FileSpreadsheet size={14} />
                      <span>รายงาน</span>
                    </Link>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => exportScheduleCsv(settings)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 text-xs font-black text-slate-700 shadow-2xs hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 transition-all"
                      title="ส่งออกโครงสร้างตารางสอนเป็นไฟล์ CSV"
                    >
                      <Download size={14} />
                      <span>ส่งออก CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setScheduleView('table')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 text-white px-3.5 text-xs font-black shadow-sm hover:bg-slate-800 active:scale-[0.98] transition-all dark:bg-slate-100 dark:text-slate-900"
                    >
                      <Calendar size={14} />
                      <span>กลับไปหน้าตาราง</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {activeView === 'settings' ? (
          <section className="grid gap-5 lg:grid-cols-2 items-start pb-20">
            {/* Column 1: ตั้งค่าโครงสร้าง, เวลา และห้องเรียน */}
            <div className="space-y-5">
              <section className="app-panel-pad">
                <div className="nexus-kicker">
                  <Settings2 size={16} aria-hidden="true" />
                  ตั้งค่าคาบเรียนและเวลา
                </div>
                <div className="mt-4 grid gap-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-2 text-sm font-black text-slate-700">
                      จำนวนคาบ
                      <input className="nexus-field h-11 px-3" min={1} max={12} onChange={(event) => updateSettings({ periodCount: Number(event.target.value) })} type="number" value={settings.periodCount} />
                    </label>
                    <label className="grid gap-2 text-sm font-black text-slate-700">
                      นาทีต่อคาบ
                      <input className="nexus-field h-11 px-3" min={20} max={90} onChange={(event) => updateSettings({ periodMinutes: Number(event.target.value) })} type="number" value={settings.periodMinutes} />
                    </label>
                    <label className="grid gap-2 text-sm font-black text-slate-700 sm:col-span-2">
                      เวลาเริ่มเรียน
                      <input className="nexus-field h-11 px-3" onChange={(event) => updateSettings({ startTime: event.target.value })} type="time" value={settings.startTime} />
                    </label>
                    <label className="grid gap-2 text-sm font-black text-slate-700">
                      เริ่มพักเที่ยง
                      <input className="nexus-field h-11 px-3" onChange={(event) => updateSettings({ lunchStart: event.target.value })} type="time" value={settings.lunchStart} />
                    </label>
                    <label className="grid gap-2 text-sm font-black text-slate-700">
                      จบพักเที่ยง
                      <input className="nexus-field h-11 px-3" onChange={(event) => updateSettings({ lunchEnd: event.target.value })} type="time" value={settings.lunchEnd} />
                    </label>
                  </div>
                  <label className="grid gap-2 text-sm font-black text-slate-700">
                    ชื่อรายงาน / รายวิชาเอกสาร
                    <input className="nexus-field h-11 px-3" onChange={(event) => updateSettings({ courseTitle: event.target.value })} value={settings.courseTitle} />
                  </label>
                  <div>
                    <p className="text-sm font-black text-slate-700">วันเรียนที่เปิดสอน</p>
                    <div className="mt-2 grid grid-cols-4 gap-2">
                      {defaultDays.map((day) => {
                        const isActive = settings.activeDays.includes(day);
                        return (
                          <button
                            className={`h-10 rounded-2xl text-xs font-black ring-1 transition hover:-translate-y-0.5 ${
                              isActive ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-500 ring-slate-200'
                            }`}
                            key={day}
                            onClick={() => toggleDay(day)}
                            type="button"
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <button className="amber-action inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black" onClick={savePeriodSettings} type="button">
                    <Save size={17} aria-hidden="true" />
                    บันทึกตั้งค่าคาบเรียน
                  </button>
                </div>
              </section>

              <section className="app-panel-pad">
                <div className="nexus-kicker">
                  <FileSpreadsheet size={16} aria-hidden="true" />
                  ห้องเรียนและส่งออกข้อมูล
                </div>
                <div className="mt-4 grid gap-3">
                  <label className="grid gap-2 text-sm font-black text-slate-700">
                    ห้องเรียนที่ใช้ในตาราง
                    <input className="nexus-field h-11 px-3" list="schedule-classroom-options" onChange={(event) => setSelectedClassroom(event.target.value)} value={selectedClassroom} />
                    <datalist id="schedule-classroom-options">
                      {settings.classroomOptions.map((classroom) => (
                        <option key={classroom} value={classroom} />
                      ))}
                    </datalist>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button className="amber-action inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black" onClick={saveClassroomSettings} type="button">
                      <Save size={17} aria-hidden="true" />
                      บันทึกห้องเรียน
                    </button>
                    <button className="dark-action inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black" onClick={() => exportScheduleCsv(settings)} type="button">
                      <Download size={17} aria-hidden="true" />
                      ส่งออก CSV
                    </button>
                  </div>
                </div>
              </section>
            </div>

            {/* Column 2: จัดการรายวิชาที่สอน (สัดส่วนสมดุลพอดี ไม่เหลือพื้นที่ว่าง) */}
            <div className="space-y-5">
              <section className="app-panel-pad">
                <div className="nexus-kicker">
                  <BookOpenCheck size={16} aria-hidden="true" />
                  ตั้งค่ารายวิชาที่สอน
                </div>
                <div className="mt-4 grid gap-3">
                  <div className="grid gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
                    <label className="grid gap-2 text-sm font-black text-slate-700">
                      รหัสวิชา
                      <input className="nexus-field h-11 px-3" onChange={(event) => setSubjectDraft((current) => ({ ...current, code: event.target.value }))} placeholder="เช่น ค15101" value={subjectDraft.code} />
                    </label>
                    <label className="grid gap-2 text-sm font-black text-slate-700">
                      ชื่อรายวิชา
                      <input className="nexus-field h-11 px-3" onChange={(event) => setSubjectDraft((current) => ({ ...current, name: event.target.value }))} placeholder="เช่น คณิตศาสตร์" value={subjectDraft.name} />
                    </label>
                  </div>
                  <label className="grid gap-2 text-sm font-black text-slate-700">
                    ครูผู้สอนรายวิชา
                    <input className="nexus-field h-11 px-3" onChange={(event) => setSubjectDraft((current) => ({ ...current, teacherName: event.target.value }))} placeholder="เว้นว่างได้ ถ้าใช้ครูผู้สอนหลัก" value={subjectDraft.teacherName || ''} />
                  </label>
                  <button className="amber-action inline-flex h-11 items-center justify-center gap-2 rounded-2xl px-4 text-sm font-black" onClick={addSubject} type="button">
                    <Plus size={17} aria-hidden="true" />
                    เพิ่มรายวิชาใน dropdown
                  </button>
                  <div className="mt-2 max-h-[420px] overflow-y-auto space-y-2 pr-1">
                    {settings.subjects.map((subject) => (
                      <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 hover:bg-white transition" key={subject.name}>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-black text-slate-950">{subject.name}</p>
                          <p className="text-xs font-bold text-slate-500">{subject.code || 'ยังไม่กรอกรหัส'}{subject.teacherName ? ` | ${subject.teacherName}` : ''}</p>
                        </div>
                        <button className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-200 hover:bg-rose-100" onClick={() => removeSubject(subject.name)} title="ลบรายวิชาออกจาก dropdown" type="button">
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <button className="nexus-pill inline-flex h-11 items-center justify-center gap-2 px-4 text-sm font-black text-slate-700" onClick={saveSubjectSettings} type="button">
                    <Save size={17} aria-hidden="true" />
                    บันทึกรายวิชาทั้งหมด
                  </button>
                </div>
              </section>
            </div>
          </section>
        ) : (
          <section className="schedule-v2">

            {/* 📱 Mobile Schedule Header & Controls (Visible on < lg) */}
            <div className="lg:hidden space-y-3">
              {/* Mode Switcher: รายวัน vs ตารางรวม 5 วัน */}
              <div className="grid grid-cols-2 p-1 bg-slate-100/90 rounded-2xl border border-slate-200/80">
                <button
                  type="button"
                  onClick={() => setMobileScheduleMode('day')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-black transition-all ${
                    mobileScheduleMode === 'day'
                      ? 'bg-white text-slate-900 shadow-sm border border-slate-200/60'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Calendar size={14} className={mobileScheduleMode === 'day' ? 'text-emerald-700' : ''} />
                  <span>มุมมองรายวัน</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileScheduleMode('grid')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-black transition-all ${
                    mobileScheduleMode === 'grid'
                      ? 'bg-white text-slate-900 shadow-sm border border-slate-200/60'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid size={14} className={mobileScheduleMode === 'grid' ? 'text-sky-700' : ''} />
                  <span>ตารางรวม 5 วัน</span>
                </button>
              </div>

              {/* Day Selector Bar (Visible when mobileScheduleMode === 'day') */}
              {mobileScheduleMode === 'day' && (
                <div className="space-y-2 min-w-0 max-w-full">
                  <div className="grid grid-cols-5 gap-1 sm:flex sm:items-center sm:gap-1.5 sm:overflow-x-auto pb-1 [scrollbar-width:none]">
                    {settings.activeDays.map((day) => {
                      const isSelected = mobileDay === day;
                      const pillTheme = thaiDayPillThemes[day] || {
                        active: 'bg-slate-900 text-white shadow-sm',
                        idle: 'bg-white text-slate-700 hover:bg-slate-50',
                        border: 'border-slate-200',
                      };
                      const dayCount = getDayScheduledCount(day);

                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => setMobileDay(day)}
                          className={`flex min-h-10 items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-xs font-black transition-all sm:shrink-0 sm:rounded-2xl sm:px-3 active:scale-95 ${
                            isSelected ? pillTheme.active : `${pillTheme.idle} ${pillTheme.border}`
                          }`}
                        >
                          <span className="truncate">{day.replace('พฤหัสบดี', 'พฤหัส')}</span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[11px] font-black leading-none ${
                              isSelected ? 'bg-black/20 text-current' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {dayCount}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Day Overview Sub-bar */}
                  <div className="flex items-center justify-between rounded-xl bg-slate-100/90 px-3 py-2 text-xs font-bold text-slate-600">
                    <span className="font-black text-slate-900">
                      วัน{mobileDay} · สอน {getDayScheduledCount(mobileDay)} คาบ
                    </span>
                    <span className="text-xs text-slate-600">
                      ว่าง {periods.length - getDayScheduledCount(mobileDay)} คาบ
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Multi-Room / Per-Teacher / Substitute Filter Toolbar (shared Mobile & Desktop) */}
            <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE3D7] bg-[#FAFBF8] p-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 font-black text-[#1C342B]">
                  <Users size={14} className="text-[#2F7D5B]" />
                  กรองตารางสอน:
                </span>
                <select
                  aria-label="กรองตามห้องเรียน"
                  value={filterClassroom}
                  onChange={(e) => setFilterClassroom(e.target.value)}
                  className="rounded-xl border border-[#DCE3D7] bg-white px-2.5 py-1.5 text-xs font-bold text-[#1C342B] outline-none focus:ring-2 focus:ring-[#2F7D5B]"
                >
                  <option value="all">ทุกห้องเรียน</option>
                  {classroomFilterOptions.map((room) => (
                    <option key={room} value={room}>ห้อง {room}</option>
                  ))}
                  <option value="__shared__">กิจกรรมรวม / ไม่ระบุห้อง</option>
                </select>
                <select
                  aria-label="กรองตามครูผู้สอนหรือคาบสอนแทน"
                  value={filterTeacher}
                  onChange={(e) => setFilterTeacher(e.target.value)}
                  className="rounded-xl border border-[#DCE3D7] bg-white px-2.5 py-1.5 text-xs font-bold text-[#1C342B] outline-none focus:ring-2 focus:ring-[#2F7D5B]"
                >
                  <option value="all">ครูผู้สอนทุกคน</option>
                  {teacherFilterOptions.map((tName) => (
                    <option key={tName} value={tName}>ครู{tName}</option>
                  ))}
                  <option value="__substitute__">เฉพาะคาบมีครูสอนแทน ({activeSubstituteCount})</option>
                </select>
                {hasScheduleFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterClassroom('all');
                      setFilterTeacher('all');
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                  >
                    ล้างตัวกรอง
                  </button>
                )}
              </div>
              {activeSubstituteCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[11px] font-black text-amber-900">
                  <UserRound size={12} />
                  มีสอนแทน {activeSubstituteCount} คาบ
                </span>
              )}
            </div>

            {/* 📱 Mobile Day View: Chronological Period Cards */}
            {mobileScheduleMode === 'day' && (
              <div className="lg:hidden space-y-2.5">
                {renderMobileDayCards(mobileDay)}
              </div>
            )}

            <div className={mobileScheduleMode === 'day' ? 'hidden lg:block' : 'block'}>
              <p className="mt-2 rounded-xl bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 lg:hidden">
                ← เลื่อนซ้าย–ขวาเพื่อดูตารางรวม 5 วันครบทุกคาบ →
              </p>
              <div className="mt-2 lg:mt-0 w-full max-w-full overflow-x-auto">
                <div className="min-w-[980px] rounded-[2.5rem] border border-slate-200/90 bg-white/95 p-5 shadow-[0_20px_50px_rgba(15,23,42,0.06)] backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
                {/* School & Teacher Header Banner */}
                <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/60">
                  <div className="flex items-center gap-3">
                    {printLogoDataUrl ? <img alt="โลโก้โรงเรียน" className="h-12 w-12 object-contain" src={printLogoDataUrl} /> : null}
                    <div>
                      <p className="text-base font-black text-slate-950 dark:text-white">{settings.courseTitle}</p>
                      <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        {identity.teacherName || 'ยังไม่กรอกครูผู้สอน'} | ปีการศึกษา {identity.academicYear} | รวม {workloadSummary.totalPeriods} คาบ ({workloadSummary.totalHours} ชม./สัปดาห์)
                      </p>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-black text-slate-700 shadow-xs border border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                    <UserRound size={15} aria-hidden="true" className="text-amber-500" />
                    <span>{selectedSubjectCode || 'รหัสวิชา'} / {selectedSubject}</span>
                  </div>
                </div>

                {/* 🎨 Color Legend Strip: แถบอธิบายสีวิชาและระดับชั้น */}
                {(scheduleLegend.grades.length > 0 || scheduleLegend.activities.length > 0 || scheduleLegend.subjects.length > 0) ? (
                  <div className="mb-4 rounded-2xl border border-slate-200/80 bg-gradient-to-r from-slate-50 via-white to-amber-50/40 p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-800/40">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-black text-slate-700 dark:text-slate-200 mr-1">
                          <Palette size={15} className="text-amber-500" />
                          <span>แยกสีตาราง:</span>
                        </span>

                        {/* Grade color pills */}
                        {scheduleLegend.grades.map((grade) => (
                          <span
                            key={grade.name}
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-black shadow-2xs border ${grade.theme.card}`}
                            title={`ชั้น ${grade.name} มีการสอน ${grade.count} คาบ`}
                          >
                            <span className="inline-block rounded-full bg-white/20 px-1.5 py-0.5 text-[10px]">
                              {grade.name}
                            </span>
                            <span className="text-[10.5px] opacity-90 font-bold">{grade.count} คาบ</span>
                          </span>
                        ))}

                        {/* Activity color pills */}
                        {scheduleLegend.activities.map((act) => (
                          <span
                            key={act.label}
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-black shadow-2xs border ${act.theme.card}`}
                            title={`${act.label} (${act.count} คาบ)`}
                          >
                            <SubjectLucideIcon subject={act.icon} size={13} />
                            <span>{act.label}</span>
                            <span className="text-[10.5px] opacity-90 font-bold">({act.count})</span>
                          </span>
                        ))}

                        {/* Subject color pills (if subjects without classroom) */}
                        {scheduleLegend.subjects.map((subj) => (
                          <span
                            key={subj.label}
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-black shadow-2xs border ${subj.theme.card}`}
                            title={`${subj.label} (${subj.count} คาบ)`}
                          >
                            <SubjectLucideIcon subject={subj.icon} size={13} />
                            <span>{subj.label}</span>
                            <span className="text-[10.5px] opacity-90 font-bold">({subj.count})</span>
                          </span>
                        ))}
                      </div>

                      {/* Day color guide pills */}
                      <div className="hidden xl:flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        <span className="text-slate-400 mr-1">สีประจำวัน:</span>
                        <span className="rounded-md bg-amber-400 px-1.5 py-0.5 text-amber-950 font-black text-[10px] shadow-2xs">จ.</span>
                        <span className="rounded-md bg-pink-500 px-1.5 py-0.5 text-white font-black text-[10px] shadow-2xs">อ.</span>
                        <span className="rounded-md bg-emerald-500 px-1.5 py-0.5 text-white font-black text-[10px] shadow-2xs">พ.</span>
                        <span className="rounded-md bg-orange-500 px-1.5 py-0.5 text-white font-black text-[10px] shadow-2xs">พฤ.</span>
                        <span className="rounded-md bg-sky-500 px-1.5 py-0.5 text-white font-black text-[10px] shadow-2xs">ศ.</span>
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Tips & Guidance bar */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#5A6F64]">
                  <span className="flex items-center gap-1.5 text-[#1C342B]">
                    <Lightbulb size={15} className="text-[#D98B26] shrink-0" aria-hidden="true" />
                    <span>สามารถ<strong>คลิกลาก (Drag & Drop)</strong> การ์ดวิชาเพื่อย้ายคาบ หรือสลับช่องได้ทันที หรือกด &quot;ย้าย&quot; ที่มุมการ์ด</span>
                  </span>
                  {workloadSummary.totalPeriods > 0 ? (
                    <span className="rounded-lg bg-[#E9F0EA] px-2.5 py-1 text-[11px] font-black text-[#1C342B]">
                      รวมทั้งหมด {workloadSummary.totalPeriods} คาบ
                    </span>
                  ) : null}
                </div>

                {/* Moving Mode Banner */}
                {movingCellKey && settings.cells[movingCellKey] ? (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-3.5 shadow-md">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-black text-amber-950">
                      <ArrowLeftRight size={18} className="text-amber-700 animate-spin" />
                      <span>กำลังย้ายคาบ:</span>
                      <span className="rounded-lg bg-amber-200/90 px-2 py-0.5 text-amber-950 shadow-2xs">
                        {settings.cells[movingCellKey]?.subject} {settings.cells[movingCellKey]?.classroom ? `[${settings.cells[movingCellKey]?.classroom}]` : ''}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800">
                        <ArrowRight size={14} aria-hidden="true" /> คลิกที่ช่องปลายทางใดก็ได้ในตารางเพื่อ &quot;วาง&quot; หรือ &quot;สลับคาบ&quot;
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMovingCellKey(null)}
                      className="rounded-xl bg-white px-3 py-1.5 text-xs font-black text-slate-700 shadow-2xs border border-amber-300 hover:bg-amber-100"
                    >
                      ยกเลิกการย้าย
                    </button>
                  </div>
                ) : null}

                {/* Undo Banner */}
                {lastActionUndo ? (
                  <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-[#DCE3D7] bg-[#E9F0EA] px-4 py-2.5 text-xs font-bold text-[#1C342B] shadow-sm">
                    <div className="flex items-center gap-2">
                      <Sparkles size={15} className="text-[#2F7D5B] shrink-0" aria-hidden="true" />
                      <span className="font-black">{lastActionUndo.message}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={undoLastMove}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1 text-xs font-black text-[#2F7D5B] shadow-2xs border border-[#DCE3D7] hover:bg-[#F6F7F3]"
                      >
                        <Undo2 size={13} />
                        เลิกทำ (Undo)
                      </button>
                      <button
                        type="button"
                        onClick={() => setLastActionUndo(null)}
                        className="text-[#5A6F64] hover:text-[#1C342B] px-1 font-bold"
                        aria-label="ปิดแถบแจ้งเตือน"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Timetable Grid */}
                <div className="grid gap-2.5" style={{ gridTemplateColumns: `100px repeat(${scheduleColumns.length}, minmax(96px, 1fr))` }}>
                  {/* Top-Left Header: Day / Period */}
                  <div className="grid min-h-[82px] place-items-center rounded-2xl bg-gradient-to-br from-[#1C342B] via-[#234136] to-[#152821] p-2 text-center text-white shadow-sm ring-1 ring-white/10">
                    <div className="flex flex-col items-center gap-1">
                      <CalendarClock size={19} className="text-emerald-300" />
                      <span className="text-sm font-black">วัน / คาบ</span>
                    </div>
                  </div>

                  {/* Period Headers */}
                  {scheduleColumns.map((column) =>
                    column.type === 'lunch' ? (
                      <div
                        className="grid min-h-[82px] place-items-center rounded-2xl bg-gradient-to-br from-amber-100 via-orange-50 to-amber-100 p-2 text-center font-black text-amber-950 ring-1 ring-amber-300/80 shadow-sm"
                        key={column.key}
                      >
                        <span className="flex items-center gap-1 text-xs font-black">
                          <Utensils size={13} className="text-amber-700" /> พักเที่ยง
                        </span>
                        <span className="rounded-md bg-white/85 px-2 py-0.5 text-[11px] font-bold text-amber-900 shadow-2xs mt-1">
                          {column.start} - {column.end}
                        </span>
                      </div>
                    ) : (
                      <div
                        className="grid min-h-[82px] place-items-center rounded-2xl bg-gradient-to-br from-[#1C342B] to-[#152821] p-2 text-center font-black text-white shadow-sm ring-1 ring-white/10"
                        key={column.period.index}
                      >
                        <span className="text-xs font-black text-emerald-200">{column.period.label}</span>
                        <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white/80 mt-1">
                          {column.period.start} - {column.period.end}
                        </span>
                      </div>
                    ),
                  )}

                  {/* Day Rows */}
                  {settings.activeDays.map((day) => {
                    const dayStyle = thaiDayHeaderStyles[day] || {
                      headerBg: 'bg-gradient-to-br from-slate-700 to-slate-800 text-white',
                    };

                    return (
                      <Fragment key={day}>
                        {/* Day Header Cell with official Thai Day Color */}
                        <div className={`grid min-h-[88px] place-items-center rounded-2xl p-2 text-center text-lg font-black tracking-tight ${dayStyle.headerBg}`}>
                          <span>{day}</span>
                        </div>

                        {/* Period Columns for this Day */}
                        {scheduleColumns.map((column) => {
                          if (column.type === 'lunch') {
                            return (
                              <div
                                className="grid min-h-[88px] place-items-center rounded-2xl border border-amber-200/90 bg-gradient-to-b from-amber-50/90 via-orange-50/50 to-amber-100/70 p-2 text-center shadow-2xs"
                                key={`${day}-${column.key}`}
                              >
                                <div className="flex flex-col items-center gap-1">
                                  <Utensils size={15} className="text-amber-600 opacity-80" />
                                  <span className="text-xs font-black text-amber-950">พักกลางวัน</span>
                                </div>
                              </div>
                            );
                          }

                          const { period } = column;
                          const key = makeScheduleCellKey(day, period.index);
                          const cell = settings.cells[key];
                          const hasContent = Boolean(cell && cell.subject?.trim());
                          const theme = hasContent ? getScheduleTheme(cell.subject, cell.classroom) : null;
                          const isDragged = draggedCellKey === key;
                          const isDragOver = dragOverCellKey === key && draggedCellKey !== key;
                          const isMovingSource = movingCellKey === key;
                          const isMoveTargetMode = Boolean(movingCellKey && movingCellKey !== key);
                          const matchesFilter = matchesScheduleCellFilter(cell);

                          return (
                            <div
                              key={key}
                              role="button"
                              tabIndex={0}
                              draggable={hasContent}
                              onDragStart={(e) => {
                                if (!hasContent) return;
                                setDraggedCellKey(key);
                                setIsDraggingNow(true);
                                e.dataTransfer.setData('text/plain', key);
                                e.dataTransfer.effectAllowed = 'move';
                              }}
                              onDragEnd={() => {
                                setDraggedCellKey(null);
                                setDragOverCellKey(null);
                                setTimeout(() => setIsDraggingNow(false), 150);
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                e.dataTransfer.dropEffect = 'move';
                                if (draggedCellKey && draggedCellKey !== key && dragOverCellKey !== key) {
                                  setDragOverCellKey(key);
                                }
                              }}
                              onDragLeave={(e) => {
                                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                                if (dragOverCellKey === key) {
                                  setDragOverCellKey(null);
                                }
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                const sourceKey = e.dataTransfer.getData('text/plain') || draggedCellKey;
                                if (sourceKey && sourceKey !== key) {
                                  moveOrSwapCell(sourceKey, key);
                                }
                                setDraggedCellKey(null);
                                setDragOverCellKey(null);
                                setIsDraggingNow(false);
                              }}
                              onClick={() => {
                                if (isDraggingNow) return;
                                if (movingCellKey) {
                                  moveOrSwapCell(movingCellKey, key);
                                  return;
                                }
                                openCellEditor(day, period.index);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  if (movingCellKey) {
                                    moveOrSwapCell(movingCellKey, key);
                                  } else {
                                    openCellEditor(day, period.index);
                                  }
                                }
                              }}
                              className={`group relative flex min-h-[88px] flex-col justify-between rounded-2xl border p-2.5 text-left transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-sky-400 select-none ${
                                isDragged
                                  ? 'opacity-30 scale-95 border-dashed border-sky-400 ring-2 ring-sky-400'
                                  : isDragOver
                                  ? hasContent
                                    ? 'ring-4 ring-amber-400 scale-[1.04] shadow-2xl brightness-110 z-10'
                                    : 'ring-4 ring-emerald-400 bg-emerald-50/90 border-emerald-400 scale-[1.04] shadow-2xl z-10'
                                  : isMovingSource
                                  ? 'ring-4 ring-amber-400 animate-pulse'
                                  : isMoveTargetMode
                                  ? hasContent
                                    ? 'hover:ring-4 hover:ring-amber-400 hover:scale-[1.02] cursor-pointer'
                                    : 'hover:ring-4 hover:ring-emerald-400 hover:bg-emerald-50 cursor-pointer'
                                  : hasContent && theme
                                  ? `${theme.card} hover:-translate-y-1 hover:shadow-lg cursor-grab active:cursor-grabbing ${
                                      hasScheduleFilter && !matchesFilter ? 'opacity-20' : ''
                                    } ${cell.substituteTeacherName?.trim() ? 'ring-2 ring-amber-400' : ''}`
                                  : `border-dashed border-slate-300/80 bg-white/75 text-slate-400 hover:border-sky-400 hover:bg-sky-50/60 hover:text-sky-600 hover:shadow-sm cursor-pointer ${
                                      hasScheduleFilter ? 'opacity-40' : ''
                                    }`
                              }`}
                            >
                              {/* Drag over overlay indicators */}
                              {isDragOver ? (
                                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center rounded-2xl bg-black/45 p-2 text-center text-white backdrop-blur-[2px]">
                                  {hasContent ? (
                                    <div className="flex flex-col items-center gap-1 font-black">
                                      <ArrowLeftRight size={20} className="text-amber-300 animate-bounce" />
                                      <span className="text-[11px] text-amber-200">สลับตำแหน่งกับคาบนี้</span>
                                    </div>
                                  ) : (
                                    <div className="flex flex-col items-center gap-1 font-black">
                                      <Plus size={20} className="text-emerald-300 animate-bounce" />
                                      <span className="text-[11px] text-emerald-200">วางที่นี่ (ย้ายมาช่องนี้)</span>
                                    </div>
                                  )}
                                </div>
                              ) : null}

                              {hasContent && theme ? (
                                <>
                                  {/* Upper row: Subject Code + Classroom Pill + Drag Handle */}
                                  <div className="flex items-center justify-between gap-1 w-full">
                                    <div className="flex items-center gap-1">
                                      <span
                                        className="cursor-grab active:cursor-grabbing text-white/50 group-hover:text-white transition-colors"
                                        title="คลิกลากเพื่อย้ายหรือสลับคาบ"
                                      >
                                        <GripVertical size={13} />
                                      </span>
                                      <span className={`text-[10px] font-mono tracking-tight ${theme.codeTag}`}>
                                        {cell.subjectCode || '—'}
                                      </span>
                                    </div>
                                    {formatScheduleClassroom(cell.classroom) ? (
                                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black tracking-tight ${theme.badge}`}>
                                        <Users size={10} className="opacity-75" />
                                        {formatScheduleClassroom(cell.classroom)}
                                      </span>
                                    ) : (
                                      <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[9px] font-bold opacity-80">
                                        ทุกห้อง
                                      </span>
                                    )}
                                  </div>

                                  {/* Middle row: Subject name with category icon + teacher / substitute badge */}
                                  <div className="my-1">
                                    <p className="flex items-start gap-1 text-[12px] font-black leading-tight line-clamp-2">
                                      <SubjectLucideIcon subject={cell.subject} size={13} className="mt-0.5 shrink-0 opacity-90" />
                                      <span>{cell.subject}</span>
                                    </p>
                                    {cell.substituteTeacherName?.trim() ? (
                                      <span className="mt-1 inline-flex max-w-full items-center truncate rounded-md bg-amber-400 px-1.5 py-0.5 text-[9.5px] font-black text-amber-950 shadow-2xs">
                                        สอนแทน: {cell.substituteTeacherName.trim()}
                                      </span>
                                    ) : cell.teacherName?.trim() ? (
                                      <p className="mt-0.5 truncate text-[10px] font-semibold opacity-80">
                                        ครู{cell.teacherName.trim()}
                                      </p>
                                    ) : null}
                                  </div>

                                  {/* Bottom row: Category badge + Quick Actions (Move & Edit) */}
                                  <div className="flex items-center justify-between text-[10px] font-bold opacity-85">
                                    <span className="truncate text-[9.5px] opacity-90">{theme.categoryLabel}</span>
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setMovingCellKey(movingCellKey === key ? null : key);
                                        }}
                                        className="text-[9px] underline opacity-75 hover:opacity-100 hover:text-amber-200 cursor-pointer"
                                        title="ย้ายคาบนี้ไปยังช่องอื่น"
                                      >
                                        {movingCellKey === key ? 'ยกเลิก' : 'ย้าย'}
                                      </span>
                                      <span className="text-[9px] opacity-60">•</span>
                                      <span className="text-[9px] opacity-75 group-hover:opacity-100">แก้ไข</span>
                                    </div>
                                  </div>
                                </>
                              ) : (
                                <div className="grid h-full w-full place-items-center py-2 text-center">
                                  {isMoveTargetMode ? (
                                    <div className="flex flex-col items-center gap-1 text-emerald-600 animate-pulse font-black">
                                      <Plus size={18} />
                                      <span className="text-[11px]">คลิกวางที่นี่</span>
                                    </div>
                                  ) : (
                                    <div className="flex flex-col items-center gap-1 text-slate-400 transition-colors group-hover:text-sky-600">
                                      <Plus size={17} className="transition-transform duration-200 group-hover:scale-125" />
                                      <span className="text-[11px] font-black">เพิ่มคาบ</span>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </Fragment>
                    );
                  })}
                </div>
              </div>
            </div>
            </div>

            {/* 📱 Mobile Summary & Controls (Visible only on < lg) */}
            <div className="lg:hidden mt-4 space-y-3.5">
              {/* 3 Metric cards */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: 'คาบ/วัน', value: settings.periodCount },
                  { label: 'วันเปิดใช้', value: settings.activeDays.length },
                  { label: 'กรอกแล้ว', value: `${completion}%` },
                ].map((metric) => (
                  <div className="rounded-2xl bg-white p-2.5 text-center font-black text-slate-950 shadow-2xs border border-slate-200/80" key={metric.label}>
                    <p className="text-xl">{metric.value}</p>
                    <p className="mt-0.5 text-[10.5px] text-slate-500">{metric.label}</p>
                  </div>
                ))}
              </div>

              {/* Workload Pill */}
              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/80 p-3 text-xs font-bold text-emerald-950 flex items-center justify-between">
                <span className="font-black">ภาระงานสอนทั้งสัปดาห์</span>
                <span className="rounded-lg bg-emerald-100 px-2 py-0.5 font-black text-emerald-800">
                  {workloadSummary.totalPeriods} คาบ ({workloadSummary.totalHours} ชม.)
                </span>
              </div>

              {/* Legend for grades and activities */}
              {(scheduleLegend.grades.length > 0 || scheduleLegend.activities.length > 0) && (
                <div className="rounded-2xl border border-slate-200 bg-white p-3 space-y-2">
                  <p className="text-xs font-black text-slate-700 flex items-center gap-1.5">
                    <Palette size={14} className="text-amber-500" />
                    <span>ระดับชั้นและกิจกรรมที่สอน</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {scheduleLegend.grades.map((grade) => (
                      <span
                        key={grade.name}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-black border ${grade.theme.card}`}
                      >
                        <span>{grade.name}</span>
                        <span className="opacity-80">({grade.count} คาบ)</span>
                      </span>
                    ))}
                    {scheduleLegend.activities.map((act) => (
                      <span
                        key={act.label}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-black border ${act.theme.card}`}
                      >
                        <span>{act.label}</span>
                        <span className="opacity-80">({act.count})</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Action buttons */}
              <div className="space-y-2 pt-1">
                <button
                  className="w-full inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 px-4 text-xs font-black text-white shadow-md active:scale-98"
                  onClick={() => setIsOcrModalOpen(true)}
                  type="button"
                >
                  <Sparkles size={15} className="text-amber-300 animate-pulse" />
                  <span>สแกนตารางสอน AI Vision</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 active:scale-98"
                    onClick={printSchedule}
                    type="button"
                  >
                    <Printer size={15} />
                    <span>พิมพ์ A4 แนวนอน</span>
                  </button>
                  <Link
                    className="inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 active:scale-98 text-center"
                    to="/app/dashboard?view=reports&reportView=subject-attendance"
                  >
                    <FileSpreadsheet size={15} />
                    <span>รายงานตารางสอน</span>
                  </Link>
                </div>
              </div>
            </div>

            {editingCell ? (
              <div
                aria-modal="true"
                className="no-print fixed inset-0 z-50 grid place-items-center bg-slate-950/45 px-4 py-6 backdrop-blur-sm"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) setEditingCell(null);
                }}
                role="dialog"
              >
                <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-[2rem] border border-[#e6bd70] bg-white p-5 shadow-[0_28px_80px_rgba(15,23,42,0.28)]">
                  <div className="flex flex-col gap-3 border-b border-[#ead8bd] pb-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-black uppercase tracking-[0.18em] text-[#b46a00]">เลือกวิชาในตาราง</p>
                      <h3 className="mt-1 text-2xl font-black text-slate-950">
                        {editingCell.day} / {editingPeriod?.label || `คาบ ${editingCell.periodIndex}`}
                      </h3>
                      <p className="mt-1 text-sm font-bold text-slate-500">
                        {editingPeriod ? `${editingPeriod.start} - ${editingPeriod.end} น.` : 'เลือกวิชาและห้องเรียนสำหรับช่องนี้'}
                      </p>
                    </div>
                    <button className="nexus-pill h-10 px-4 text-sm font-black text-slate-600" onClick={() => setEditingCell(null)} type="button">
                      ปิด
                    </button>
                  </div>

                  {settings.cells[makeScheduleCellKey(editingCell.day, editingCell.periodIndex)]?.subject && <Link className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2 text-sm font-bold text-white" to={lessonAttendancePath(editingCell.day, settings.cells[makeScheduleCellKey(editingCell.day, editingCell.periodIndex)].classroom || '', settings.cells[makeScheduleCellKey(editingCell.day, editingCell.periodIndex)].subject, editingPeriod?.label || `คาบ ${editingCell.periodIndex}`)}>เช็คชื่อคาบนี้ <ArrowRight size={16} /></Link>}
                  <div className="mt-5 grid gap-4">
                    <label className="grid gap-2 text-sm font-black text-slate-700">
                      รายวิชา
                      <select className="nexus-field h-12 px-3" onChange={(event) => updateCellDraftSubject(event.target.value)} value={cellDraft.subject}>
                        {settings.subjects.length ? null : <option value={cellDraft.subject}>{cellDraft.subject || 'ไม่ระบุวิชา'}</option>}
                        {settings.subjects.map((subject) => (
                          <option key={subject.name} value={subject.name}>
                            {subject.code ? `${subject.code} - ${subject.name}` : subject.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3">
                      <p className="text-sm font-black text-sky-950">ยังไม่มีวิชาที่ต้องการ?</p>
                      <div className="mt-2 flex gap-2">
                        <input className="nexus-field h-10 flex-1 bg-white px-3" onChange={(event) => setQuickSubjectName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addQuickSubject(); } }} placeholder="พิมพ์ชื่อวิชา แล้วกดเพิ่ม" value={quickSubjectName} />
                        <button className="amber-action inline-flex h-10 shrink-0 items-center gap-1 rounded-xl px-3 text-sm font-black" onClick={addQuickSubject} type="button"><Plus size={16} /> เพิ่ม</button>
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="grid gap-2 text-sm font-black text-slate-700">
                        รหัสวิชา
                        <input
                          className="nexus-field h-12 px-3"
                          onChange={(event) => setCellDraft((current) => ({ ...current, subjectCode: event.target.value }))}
                          placeholder="เช่น ค15101"
                          value={cellDraft.subjectCode || ''}
                        />
                      </label>
                      <label className="grid gap-2 text-sm font-black text-slate-700">
                        ห้องเรียนที่สอนคาบนี้
                        <select className="nexus-field h-12 px-3" onChange={(event) => setCellDraft((current) => ({ ...current, classroom: event.target.value }))} value={cellDraft.classroom}>
                          <option value="">ไม่ระบุห้องเรียน / ทุกห้อง (กิจกรรมรวม)</option>
                          {scheduleClassroomOptions.map((classroom) => (
                            <option key={classroom.value} value={classroom.value}>
                              {classroom.label}
                            </option>
                          ))}
                        </select>
                        <span className="text-xs font-bold leading-5 text-slate-500">
                          เลือกห้องที่สอน หรือเลือก “ไม่ระบุห้องเรียน / ทุกห้อง” สำหรับชุมนุม สวดมนต์ และกิจกรรมรวม
                        </span>
                        <Link className="text-xs font-black text-sky-700 hover:text-sky-900" to="/app/dashboard?view=workspace-settings#workspace-classrooms">
                          + เพิ่มห้องเรียน/ชั้นอื่นก่อนจัดตาราง
                        </Link>
                      </label>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="grid gap-2 text-sm font-black text-slate-700">
                        ครูผู้สอนประจำคาบ (ถ้ามีหลายครูในตาราง)
                        <input
                          className="nexus-field h-11 px-3"
                          list="schedule-teacher-suggestions"
                          onChange={(event) => setCellDraft((current) => ({ ...current, teacherName: event.target.value }))}
                          placeholder={identity.teacherName || 'เช่น ครูสมศรี'}
                          value={cellDraft.teacherName || ''}
                        />
                        <datalist id="schedule-teacher-suggestions">
                          {teacherFilterOptions.map((tName) => (
                            <option key={tName} value={tName} />
                          ))}
                        </datalist>
                      </label>
                      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-amber-950">มอบหมายครูสอนแทน (ชั่วคราว)</span>
                          {cellDraft.substituteTeacherName?.trim() ? (
                            <button
                              type="button"
                              onClick={() =>
                                setCellDraft((current) => ({
                                  ...current,
                                  substituteTeacherName: '',
                                  substituteDate: '',
                                  substituteNote: '',
                                }))
                              }
                              className="text-[11px] font-black text-rose-700 hover:underline"
                            >
                              ล้างสถานะสอนแทน
                            </button>
                          ) : null}
                        </div>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <input
                            className="nexus-field h-10 bg-white px-2.5 text-xs"
                            onChange={(event) => setCellDraft((current) => ({ ...current, substituteTeacherName: event.target.value }))}
                            placeholder="ชื่อครูสอนแทน"
                            value={cellDraft.substituteTeacherName || ''}
                          />
                          <ThaiDatePicker
                            className="h-10 bg-white px-2.5 text-xs"
                            onValueChange={(value) => setCellDraft((current) => ({ ...current, substituteDate: value }))}
                            value={cellDraft.substituteDate || ''}
                          />
                        </div>
                        <input
                          className="nexus-field mt-2 h-9 w-full bg-white px-2.5 text-xs"
                          onChange={(event) => setCellDraft((current) => ({ ...current, substituteNote: event.target.value }))}
                          placeholder="หมายเหตุ เช่น ลาไปอบรม / แลกคาบ"
                          value={cellDraft.substituteNote || ''}
                        />
                      </div>
                    </div>

                    <div className="rounded-3xl border border-slate-200 bg-slate-50/80 p-4">
                      {(() => {
                        const draftTheme = getScheduleTheme(cellDraft.subject, cellDraft.classroom);
                        return (
                          <>
                            <div className="flex items-center justify-between">
                              <p className="text-xs font-black uppercase tracking-wider text-slate-500">ตัวอย่างการแสดงผลในตาราง</p>
                              <span className="text-xs font-bold text-slate-500">{draftTheme.categoryLabel}</span>
                            </div>
                            <div className={`mt-3 rounded-2xl border p-4 shadow-md ${draftTheme.card}`}>
                              <div className="flex items-center justify-between gap-2">
                                <span className={`text-xs font-mono font-black ${draftTheme.codeTag}`}>
                                  {cellDraft.subjectCode || '— รหัสวิชา —'}
                                </span>
                                {formatScheduleClassroom(cellDraft.classroom) ? (
                                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-black shadow-xs ${draftTheme.badge}`}>
                                    <Users size={11} className="opacity-75" />
                                    {formatScheduleClassroom(cellDraft.classroom)}
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold opacity-80">
                                    ทุกห้อง / กิจกรรมรวม
                                  </span>
                                )}
                              </div>
                              <p className="mt-2 flex items-center gap-1.5 text-lg font-black leading-snug">
                                <SubjectLucideIcon subject={cellDraft.subject || ''} size={17} className="shrink-0 opacity-90" />
                                <span>{cellDraft.subject || 'ยังไม่ได้เลือกวิชา'}</span>
                              </p>
                            </div>
                          </>
                        );
                      })()}
                    </div>

                    <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                      <button className="amber-action inline-flex h-12 items-center justify-center gap-2 rounded-2xl px-5 text-sm font-black" onClick={saveEditingCell} type="button">
                        <Save size={17} aria-hidden="true" />
                        บันทึกช่องนี้
                      </button>
                      <button className="nexus-pill inline-flex h-12 items-center justify-center gap-2 px-5 text-sm font-black text-rose-600 ring-rose-200" onClick={clearEditingCell} type="button">
                        <Trash2 size={17} aria-hidden="true" />
                        ล้างช่อง
                      </button>
                      <button className="nexus-pill h-12 px-5 text-sm font-black text-slate-600" onClick={() => setEditingCell(null)} type="button">
                        ยกเลิก
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        )}
      </div>

      <ScheduleOcrModal
        classroomOptions={settings.classroomOptions}
        defaultClassroom={selectedClassroom || session.workspace?.classroomName || 'ป.5/1'}
        defaultTeacherName={identity.teacherName || session.profile?.displayName || ''}
        isOpen={isOcrModalOpen}
        onApplySchedule={handleApplySchedule}
        onClose={() => setIsOcrModalOpen(false)}
        session={session}
      />
    </main>
  );
}
