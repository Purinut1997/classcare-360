import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ChevronRight,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCheck,
  FileSpreadsheet,
  FileText,
  Filter,
  GraduationCap,
  HelpCircle,
  Lock,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';

import { AcademicSubjectsModal } from '../../components/academic/AcademicSubjectsModal';
import { OfficialAcademicDocumentsModal } from '../../components/academic/OfficialAcademicDocumentsModal';
import { TermClosingWizardModal } from '../../components/academic/TermClosingWizardModal';
import {
  P5_MASTER_DATA,
  getPrimaryMasterData,
  syncGradeMasterDataToWorkspace,
  syncP5MasterDataToWorkspace,
  autoRealignAllStudentsToCorrectRooms,
} from '../../data/p5MasterTemplate';
import { copyTableToExcelClipboard, exportTableToXlsxFile } from '../../lib/excelClipboard';
import { isDemoSession } from '../../lib/auth';
import {
  OBECSchoolHeader,
  fetchRealAcademicDataForClassroom,
} from '../../lib/obecAcademicEngine';
import { isSupabaseReady, supabase } from '../../lib/supabaseClient';
import { loadSchoolReportIdentity } from '../../lib/scheduleSettings';
import { getTeacherClassroomScope } from '../../lib/teacherClassrooms';
import type { AppSessionContext } from '../../types/core';

interface AcademicHubPageProps {
  session: AppSessionContext;
}

interface ClassroomItem {
  id: string;
  name: string;
  academic_year?: string;
  student_count?: number;
}

interface StudentAcademicSummary {
  id: string;
  student_code: string;
  first_name: string;
  last_name: string;
  number: number;
  attendance_rate: number;
  gpa: number;
  traits_passed: boolean;
  activities_passed: boolean;
  promotion_status: 'ready' | 'warning' | 'remedial';
}

type TabKey = 'overview' | 'subjects' | 'documents' | 'closing';

export function AcademicHubPage({ session }: AcademicHubPageProps) {
  const isDemo = isDemoSession(session);
  const workspaceId = session.workspace?.id;

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [classrooms, setClassrooms] = useState<ClassroomItem[]>([]);
  const [selectedClassroomId, setSelectedClassroomId] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>(session.workspace?.academicYear || '2568');
  const [selectedTerm, setSelectedTerm] = useState<'1' | '2' | 'yearly'>('1');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ready' | 'attention'>('all');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modals state
  const [isSubjectsModalOpen, setIsSubjectsModalOpen] = useState(false);
  const [isOfficialDocsModalOpen, setIsOfficialDocsModalOpen] = useState(false);
  const [docsModalCategory, setDocsModalCategory] = useState<'pp6_individual' | 'pp5_suite' | 'certificates' | 'settings'>('pp6_individual');
  const [docsModalStudentId, setDocsModalStudentId] = useState<string | undefined>(undefined);
  const [isTermClosingModalOpen, setIsTermClosingModalOpen] = useState(false);

  const openDocsModal = (category: 'pp6_individual' | 'pp5_suite' | 'certificates' | 'settings', studentId?: string) => {
    setDocsModalCategory(category);
    setDocsModalStudentId(studentId);
    setIsOfficialDocsModalOpen(true);
  };

  // Student summary state
  const [students, setStudents] = useState<StudentAcademicSummary[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  // 1. Load classrooms on mount
  useEffect(() => {
    const loadClassrooms = async () => {
      if (isDemo || !isSupabaseReady || !workspaceId) {
        const demoClassrooms: ClassroomItem[] = [
          { id: 'demo-cls-p4', name: 'ประถมศึกษาปีที่ 4', academic_year: '2568', student_count: 16 },
          { id: 'demo-cls-p5', name: 'ประถมศึกษาปีที่ 5', academic_year: '2568', student_count: 20 },
          { id: 'demo-cls-p6', name: 'ประถมศึกษาปีที่ 6', academic_year: '2568', student_count: 16 },
        ];
        setClassrooms(demoClassrooms);
        setSelectedClassroomId(demoClassrooms[1].id);
        return;
      }

      if (!supabase) return;

      try {
        const { data, error } = await supabase
          .from('classrooms')
          .select('id, name, academic_year')
          .eq('workspace_id', workspaceId)
          .order('name', { ascending: true });

        if (error) throw error;

        if (data && data.length > 0) {
          const rawRooms = data as ClassroomItem[];
          const scope = getTeacherClassroomScope(session, rawRooms);
          const filtered = scope.allClassrooms.length > 0 ? scope.allClassrooms : rawRooms;
          setClassrooms(filtered);
          setSelectedClassroomId(scope.defaultClassroomId || filtered[0]?.id || rawRooms[0].id);
        }
      } catch (err) {
        console.error('Failed to load classrooms', err);
      }
    };

    loadClassrooms();
  }, [workspaceId, isDemo, session]);

  // 2. Load students & grades for selected classroom
  const loadClassroomStudents = async () => {
    if (!selectedClassroomId) return;

    if (isDemo || !isSupabaseReady || !workspaceId) {
      // Map from genuine Master Data according to selected classroom (P.4: 16 คน, P.5: 20 คน, P.6: 16 คน)
      const activeRoom = classrooms.find((c) => c.id === selectedClassroomId);
      const master = getPrimaryMasterData(activeRoom?.name || 'ป.5');
      const mappedStudents: StudentAcademicSummary[] = master.students.map((st, idx) => {
        const seed = (st.student_code.charCodeAt(0) * 17 + idx * 31) % 100;
        const attRate = 78 + (seed % 22);
        const gpaVal = Number((2.4 + (seed % 16) * 0.1).toFixed(2));
        const passed = attRate >= 80 && gpaVal >= 1.5;
        return {
          id: `st-${st.student_code}`,
          student_code: st.student_code,
          first_name: st.first_name,
          last_name: st.last_name,
          number: idx + 1,
          attendance_rate: attRate,
          gpa: gpaVal,
          traits_passed: true,
          activities_passed: attRate >= 80,
          promotion_status: passed ? 'ready' : attRate < 80 ? 'warning' : 'remedial',
        };
      });
      setStudents(mappedStudents);
      return;
    }

    if (!supabase) return;

    try {
      const activeRoom = classrooms.find((c) => c.id === selectedClassroomId);
      const roomName = activeRoom?.name || 'ประถมศึกษาปีที่ 5';
      const master = getPrimaryMasterData(roomName);

      const identity = loadSchoolReportIdentity(session.workspace?.id);
      const schoolHeader: OBECSchoolHeader = {
        schoolName: identity.schoolName || session.workspace?.schoolName || session.workspace?.name || '',
        district: identity.district || '',
        province: identity.province || '',
        jurisdiction: identity.jurisdiction || '',
        directorName: identity.directorName || '',
        directorPosition: identity.directorPosition || 'ผู้อำนวยการสถานศึกษา',
        academicHeadName: identity.academicHeadName || '',
        registrarName: identity.registrarName || '',
        homeroomTeacherName: identity.teacherName || session.profile?.displayName || 'ครูประจำชั้น',
        schoolLogoDataUrl: identity.useGarudaInsteadOfLogo ? '' : identity.schoolLogoDataUrl,
        useGarudaInsteadOfLogo: identity.useGarudaInsteadOfLogo,
      };

      const realData = await fetchRealAcademicDataForClassroom(
        supabase,
        workspaceId,
        selectedClassroomId,
        roomName,
        roomName,
        selectedYear,
        schoolHeader,
        selectedTerm === '1' || selectedTerm === '2' ? selectedTerm : 'yearly'
      );

      if (realData && realData.students.length > 0) {
        const mapped: StudentAcademicSummary[] = realData.students.map((s, idx) => {
          const summary = realData.classSummaryScores.find((cs) => cs.studentId === s.id);
          const report = realData.studentReports[s.id];
          const attRate = summary ? summary.attendancePercent : 100;
          const gpaVal = summary ? summary.gpa : 0;
          const traitsPassed = report ? report.evaluations.characteristicsOverall !== 'ไม่ผ่าน' : true;
          const activitiesPassed = report ? report.evaluations.activitiesOverall !== 'ไม่ผ่าน' : true;
          const isPassed = summary?.isPassed ?? (attRate >= 80 && (gpaVal === 0 || gpaVal >= 1.0));

          return {
            id: s.id,
            student_code: s.student_code || String(2400 + idx + 1),
            first_name: s.first_name,
            last_name: s.last_name,
            number: idx + 1,
            attendance_rate: attRate,
            gpa: gpaVal,
            traits_passed: traitsPassed,
            activities_passed: activitiesPassed,
            promotion_status: isPassed ? 'ready' : attRate < 80 ? 'warning' : 'remedial',
          };
        });
        setStudents(mapped);
      } else {
        const { data: rawData, error } = await supabase
          .from('students')
          .select('id, student_code, first_name, last_name')
          .eq('classroom_id', selectedClassroomId)
          .eq('workspace_id', workspaceId)
          .order('student_code', { ascending: true });

        if (error) throw error;

        const cleanData = rawData || [];
        if (cleanData.length > 0) {
          const mapped: StudentAcademicSummary[] = cleanData.map((s, idx) => ({
            id: s.id,
            student_code: s.student_code || String(2400 + idx + 1),
            first_name: s.first_name,
            last_name: s.last_name,
            number: idx + 1,
            attendance_rate: 100,
            gpa: 0,
            traits_passed: true,
            activities_passed: true,
            promotion_status: 'ready',
          }));
          setStudents(mapped);
        } else if (isDemo || !workspaceId) {
          // Fallback to genuine Master Data for this room ONLY in demo mode
          const mappedStudents: StudentAcademicSummary[] = master.students.map((st, idx) => {
            const seed = (st.student_code.charCodeAt(0) * 17 + idx * 31) % 100;
            const attRate = 78 + (seed % 22);
            const gpaVal = Number((2.4 + (seed % 16) * 0.1).toFixed(2));
            const passed = attRate >= 80 && gpaVal >= 1.5;
            return {
              id: `st-${st.student_code}`,
              student_code: st.student_code,
              first_name: st.first_name,
              last_name: st.last_name,
              number: idx + 1,
              attendance_rate: attRate,
              gpa: gpaVal,
              traits_passed: true,
              activities_passed: attRate >= 80,
              promotion_status: passed ? 'ready' : attRate < 80 ? 'warning' : 'remedial',
            };
          });
          setStudents(mappedStudents);
        } else {
          // Real school workspace has 0 students in this room
          setStudents([]);
        }
      }
    } catch (err) {
      console.error('Failed to load students', err);
    }
  };

  useEffect(() => {
    loadClassroomStudents();
  }, [selectedClassroomId, selectedTerm, selectedYear, workspaceId, isDemo]);

  // 1-Click Sync from genuine master template for selected classroom
  const handleSyncGradeMaster = async () => {
    setIsSyncing(true);
    try {
      const roomName = selectedClassroom?.name || 'ป.5';
      const res = await syncGradeMasterDataToWorkspace(session, selectedClassroomId, roomName);
      setToastMessage(res.message);
      await loadClassroomStudents();
    } catch (err: any) {
      setToastMessage('เกิดข้อผิดพลาดในการโหลดข้อมูล: ' + (err.message || ''));
    } finally {
      setIsSyncing(false);
      setTimeout(() => setToastMessage(null), 5000);
    }
  };

  // One-click Re-align and fix students in wrong rooms
  const handleAutoRealign = async () => {
    setIsSyncing(true);
    try {
      const res = await autoRealignAllStudentsToCorrectRooms(session);
      setToastMessage(res.message);
      await loadClassroomStudents();
    } catch (err: any) {
      setToastMessage('เกิดข้อผิดพลาดในการจัดระเบียบห้อง: ' + (err.message || ''));
    } finally {
      setIsSyncing(false);
      setTimeout(() => setToastMessage(null), 6000);
    }
  };

  // Copy Roster to Excel Clipboard
  const handleCopyRosterToExcel = async () => {
    const headers = [
      'ที่',
      'เลขประจำตัว',
      'ชื่อ',
      'นามสกุล',
      'เวลาเรียน (%)',
      'เกรดเฉลี่ย (GPA)',
      'คุณลักษณะอันพึงประสงค์',
      'กิจกรรมพัฒนาผู้เรียน',
      'สถานะการตัดสินเลื่อนชั้น',
    ];
    const rows = filteredStudents.map((st) => [
      st.number,
      st.student_code,
      st.first_name,
      st.last_name,
      `${st.attendance_rate.toFixed(1)}%`,
      st.gpa > 0 ? st.gpa.toFixed(2) : '-',
      st.traits_passed ? 'ผ่าน (ดีเยี่ยม)' : 'ไม่ผ่าน',
      st.activities_passed ? 'ผ่าน' : 'ไม่ผ่าน',
      st.promotion_status === 'ready'
        ? 'พร้อมเลื่อนชั้น'
        : st.promotion_status === 'warning'
        ? 'เวลาเรียนไม่ถึง 80%'
        : 'มีวิชาต้องซ่อมเสริม',
    ]);

    const success = await copyTableToExcelClipboard({
      title: `สรุปผลการเรียนรู้และทะเบียนนักเรียน ชั้น ${selectedClassroom?.name || 'ป.5/1'} ภาคเรียนที่ ${selectedTerm} ปีการศึกษา ${selectedYear}`,
      headers,
      rows,
    });

    if (success) {
      setToastMessage('คัดลอกข้อมูลตารางสำหรับ Excel เรียบร้อยแล้ว! สามารถเปิด Excel แล้วกด Ctrl+V เพื่อวางได้ทันที');
      setTimeout(() => setToastMessage(null), 6000);
    }
  };

  // Download Roster as .xlsx
  const handleDownloadRosterXlsx = async () => {
    const headers = [
      'ที่',
      'เลขประจำตัว',
      'ชื่อ',
      'นามสกุล',
      'เวลาเรียน (%)',
      'เกรดเฉลี่ย (GPA)',
      'คุณลักษณะอันพึงประสงค์',
      'กิจกรรมพัฒนาผู้เรียน',
      'สถานะการตัดสินเลื่อนชั้น',
    ];
    const rows = filteredStudents.map((st) => [
      st.number,
      st.student_code,
      st.first_name,
      st.last_name,
      `${st.attendance_rate.toFixed(1)}%`,
      st.gpa > 0 ? st.gpa.toFixed(2) : '-',
      st.traits_passed ? 'ผ่าน (ดีเยี่ยม)' : 'ไม่ผ่าน',
      st.activities_passed ? 'ผ่าน' : 'ไม่ผ่าน',
      st.promotion_status === 'ready'
        ? 'พร้อมเลื่อนชั้น'
        : st.promotion_status === 'warning'
        ? 'เวลาเรียนไม่ถึง 80%'
        : 'มีวิชาต้องซ่อมเสริม',
    ]);

    await exportTableToXlsxFile({
      filename: `ทะเบียนนักเรียนและผลการเรียน_${selectedClassroom?.name || 'ป.5'}_ปี_${selectedYear}`,
      sheetName: 'ผลการเรียนรายชั้น',
      title: `สรุปผลการเรียนรู้และทะเบียนนักเรียน ชั้น ${selectedClassroom?.name || 'ป.5/1'} ภาคเรียนที่ ${selectedTerm} ปีการศึกษา ${selectedYear}`,
      headers,
      rows,
    });

    setToastMessage('ดาวน์โหลดไฟล์ Excel (.xlsx) สำเร็จ');
    setTimeout(() => setToastMessage(null), 5000);
  };

  // Copy Subjects to Excel
  const handleCopySubjectsToExcel = async () => {
    const currentMaster = getPrimaryMasterData(selectedClassroom?.name || 'ป.5');
    const headers = ['ที่', 'รหัสวิชา', 'รายวิชา', 'เวลาเรียน (ชม./ปี)', 'หน่วยกิต', 'กลุ่มสาระการเรียนรู้', 'ประเภทวิชา'];
    const rows = currentMaster.subjects.map((sub, idx) => [
      idx + 1,
      sub.subject_code,
      sub.subject_name,
      sub.total_hours,
      sub.credit,
      sub.learning_area,
      sub.is_basic ? 'วิชาพื้นฐาน' : 'วิชาเพิ่มเติม',
    ]);

    const schoolLabel = session.workspace?.name || 'โรงเรียน';
    const success = await copyTableToExcelClipboard({
      title: `โครงสร้าง 10 รายวิชา ${selectedClassroom?.name || 'ประถมศึกษาปีที่ 5'} ${schoolLabel} ปีการศึกษา ${selectedYear}`,
      headers,
      rows,
    });

    if (success) {
      setToastMessage('คัดลอกโครงสร้างรายวิชาสำหรับ Excel เรียบร้อยแล้ว! เปิด Excel แล้วกด Ctrl+V เพื่อวางได้ทันที');
      setTimeout(() => setToastMessage(null), 6000);
    }
  };

  // Download Subjects as .xlsx
  const handleDownloadSubjectsXlsx = async () => {
    const currentMaster = getPrimaryMasterData(selectedClassroom?.name || 'ป.5');
    const headers = ['ที่', 'รหัสวิชา', 'รายวิชา', 'เวลาเรียน (ชม./ปี)', 'หน่วยกิต', 'กลุ่มสาระการเรียนรู้', 'ประเภทวิชา'];
    const rows = currentMaster.subjects.map((sub, idx) => [
      idx + 1,
      sub.subject_code,
      sub.subject_name,
      sub.total_hours,
      sub.credit,
      sub.learning_area,
      sub.is_basic ? 'วิชาพื้นฐาน' : 'วิชาเพิ่มเติม',
    ]);

    const schoolLabel = session.workspace?.name || 'โรงเรียน';
    await exportTableToXlsxFile({
      filename: `โครงสร้างรายวิชา_${selectedClassroom?.name || 'ป.5'}_${schoolLabel}`,
      sheetName: `รายวิชา ${selectedClassroom?.name || 'ป.5'}`,
      title: `โครงสร้าง 10 รายวิชา ${selectedClassroom?.name || 'ประถมศึกษาปีที่ 5'} ${schoolLabel} ปีการศึกษา ${selectedYear}`,
      headers,
      rows,
    });

    setToastMessage('ดาวน์โหลดไฟล์โครงสร้างรายวิชา (.xlsx) สำเร็จ');
    setTimeout(() => setToastMessage(null), 5000);
  };

  const selectedClassroom = useMemo(() => {
    return classrooms.find((c) => c.id === selectedClassroomId) || classrooms[0];
  }, [classrooms, selectedClassroomId]);

  // Filtered students list
  const filteredStudents = useMemo(() => {
    let list = students;
    if (statusFilter === 'ready') {
      list = list.filter((s) => s.promotion_status === 'ready');
    } else if (statusFilter === 'attention') {
      list = list.filter((s) => s.promotion_status !== 'ready');
    }

    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter(
      (s) =>
        s.student_code.includes(q) ||
        s.first_name.toLowerCase().includes(q) ||
        s.last_name.toLowerCase().includes(q),
    );
  }, [students, searchQuery, statusFilter]);

  // Computed statistics
  const stats = useMemo(() => {
    const total = students.length;
    if (total === 0) return { ready: 0, warning: 0, remedial: 0, avgGpa: 0, avgAttendance: 0 };
    const ready = students.filter((s) => s.promotion_status === 'ready').length;
    const warning = students.filter((s) => s.promotion_status === 'warning').length;
    const remedial = students.filter((s) => s.promotion_status === 'remedial').length;
    const studentsWithGpa = students.filter((s) => s.gpa > 0);
    const avgGpa = studentsWithGpa.length > 0
      ? Number((studentsWithGpa.reduce((acc, s) => acc + s.gpa, 0) / studentsWithGpa.length).toFixed(2))
      : 0;
    const avgAttendance = Number((students.reduce((acc, s) => acc + s.attendance_rate, 0) / total).toFixed(1));
    return { ready, warning, remedial, avgGpa, avgAttendance };
  }, [students]);

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-6 right-6 z-50 flex items-center gap-3 rounded-2xl bg-emerald-900/95 px-5 py-3.5 text-sm font-bold text-white shadow-2xl backdrop-blur-md border border-emerald-500/30 animate-in fade-in slide-in-from-top-4 duration-300">
          <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Hero Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1C342B] via-[#234136] to-[#152821] p-6 sm:p-8 text-white shadow-xl mb-8 border border-[#2F7D5B]/30">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-emerald-200 backdrop-blur-md mb-3 border border-white/15">
              <ShieldCheck size={13} className="text-emerald-300" />
              <span>ศูนย์งานทะเบียนและวิชาการ สพฐ. (มาตรฐานกระทรวงศึกษาธิการ)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
              <BookOpen size={26} className="text-emerald-300 shrink-0" aria-hidden="true" />
              <span>งานวิชาการ &amp; ทะเบียนกลาง</span>
              <span className="rounded-xl bg-amber-400/20 px-2.5 py-0.5 text-xs font-bold text-amber-200 border border-amber-300/30">
                สพฐ.
              </span>
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-emerald-100/80 max-w-2xl leading-relaxed">
              รองรับ 8 กลุ่มสาระ 10 รายวิชา ป.5 ตัดเกรด 8 ระดับ (0 - 4) อัตโนมัติ พิมพ์แบบ ปพ.๕, ปพ.๖ และหนังสือรับรองทางการ พร้อมตัวช่วยปิดเทอมและเลื่อนชั้น
            </p>
          </div>

          {/* Controls: Classroom & Term + 1-Click Sync */}
          <div className="flex flex-wrap items-center gap-3 bg-white/10 backdrop-blur-md p-3 rounded-2xl border border-white/10 shadow-inner">
            <div className="flex flex-col">
              <label className="text-[10px] uppercase font-bold text-emerald-200 ml-1">ห้องเรียน</label>
              <select
                value={selectedClassroomId}
                onChange={(e) => setSelectedClassroomId(e.target.value)}
                className="rounded-xl border border-white/20 bg-[#152821] px-3 py-1.5 text-xs font-bold text-white focus:border-emerald-400 focus:outline-none"
              >
                {classrooms.map((c) => (
                  <option key={c.id} value={c.id} className="bg-[#152821] text-white">
                    {c.name} {c.academic_year ? `(${c.academic_year})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col">
              <label className="text-[10px] uppercase font-bold text-emerald-200 ml-1">ภาคเรียน</label>
              <select
                value={selectedTerm}
                onChange={(e) => setSelectedTerm(e.target.value as '1' | '2' | 'yearly')}
                className="rounded-xl border border-white/20 bg-[#152821] px-3 py-1.5 text-xs font-bold text-white focus:border-emerald-400 focus:outline-none"
              >
                <option value="1" className="bg-[#152821] text-white">ภาคเรียนที่ 1</option>
                <option value="2" className="bg-[#152821] text-white">ภาคเรียนที่ 2</option>
                <option value="yearly" className="bg-[#152821] text-white">ตลอดปีการศึกษา</option>
              </select>
            </div>

            {isDemo && (
              <>
                <button
                  onClick={handleSyncGradeMaster}
                  disabled={isSyncing}
                  title={`โหลดข้อมูลตัวอย่าง ${selectedClassroom?.name || 'ป.5'} (${getPrimaryMasterData(selectedClassroom?.name || 'ป.5').students.length} คน 10 วิชา)`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 text-xs font-black text-white shadow-lg shadow-orange-500/25 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 self-end"
                >
                  <Zap size={13} className={isSyncing ? 'animate-spin' : ''} />
                  <span>{isSyncing ? 'กำลังโหลด...' : `โหลดข้อมูลจริง ${selectedClassroom?.name || 'ป.5'}`}</span>
                </button>

                <button
                  onClick={handleAutoRealign}
                  disabled={isSyncing}
                  title="จัดระเบียบและย้ายนักเรียนเข้าห้องที่ถูกต้องโดยอัตโนมัติ (ป.4 = 16 คน, ป.5 = 20 คน, ป.6 = 16 คน)"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#2F7D5B] hover:bg-[#256549] px-3 text-xs font-black text-white shadow-lg transition-all disabled:opacity-50 self-end"
                >
                  <RefreshCw size={13} className={isSyncing ? 'animate-spin' : ''} />
                  <span>{isSyncing ? 'กำลังจัดระเบียบ...' : 'จัดระเบียบห้องนักเรียนอัตโนมัติ'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 4 Interactive Navigation Tabs */}
      <div className="mb-8 flex w-full max-w-full min-w-0 flex-nowrap items-center gap-2 overflow-x-auto border-b border-slate-200 pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button
          onClick={() => setActiveTab('overview')}
          className={`flex min-h-10 shrink-0 whitespace-nowrap items-center gap-2 rounded-2xl px-4 py-2 text-xs font-bold transition-all ${
            activeTab === 'overview'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Users size={15} />
          <span>ภาพรวม & ทะเบียนนักเรียน</span>
        </button>

        <button
          onClick={() => setActiveTab('subjects')}
          className={`flex min-h-10 shrink-0 whitespace-nowrap items-center gap-2 rounded-2xl px-4 py-2 text-xs font-bold transition-all ${
            activeTab === 'subjects'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <BookOpen size={15} />
          <span>10 รายวิชา ป.5 & เกณฑ์ตัดเกรด</span>
        </button>

        <button
          onClick={() => setActiveTab('documents')}
          className={`flex min-h-10 shrink-0 whitespace-nowrap items-center gap-2 rounded-2xl px-4 py-2 text-xs font-bold transition-all ${
            activeTab === 'documents'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Printer size={15} />
          <span>ศูนย์พิมพ์ ปพ.๕ / ปพ.๖ / ใบรับรอง</span>
        </button>

        <button
          onClick={() => setActiveTab('closing')}
          className={`flex min-h-10 shrink-0 whitespace-nowrap items-center gap-2 rounded-2xl px-4 py-2 text-xs font-bold transition-all ${
            activeTab === 'closing'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Lock size={15} />
          <span>ปิดเทอม & ตัดสินเลื่อนชั้น</span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: OVERVIEW & ROSTER */}
      {/* ======================================================== */}
      {activeTab === 'overview' && (
        <section className="space-y-8 animate-in fade-in duration-200">
          {/* Quick Action Cards (4 Big Buttons) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div
              onClick={() => setIsSubjectsModalOpen(true)}
              className="cursor-pointer rounded-3xl border border-blue-100 bg-gradient-to-br from-blue-50/60 to-indigo-50/60 p-6 shadow-sm hover:shadow-xl hover:border-blue-300 hover:-translate-y-1 transition-all group"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-md shadow-blue-500/20">
                  <BookOpen size={22} />
                </span>
                <span className="text-[11px] font-bold text-blue-700 bg-blue-100 px-2.5 py-0.5 rounded-full">
                  10 วิชา ป.5
                </span>
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-800 group-hover:text-blue-600 transition-colors">
                จัดการวิชา & ตัดเกรด
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                ตั้งค่า 8 กลุ่มสาระ ตัวชี้วัด และรันตัดเกรด 8 ระดับอัตโนมัติ
              </p>
            </div>

            <div
              onClick={() => openDocsModal('pp6_individual')}
              className="cursor-pointer rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50/60 to-teal-50/60 p-6 shadow-sm hover:shadow-xl hover:border-emerald-300 hover:-translate-y-1 transition-all group"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-500/20">
                  <Printer size={22} />
                </span>
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                  พิมพ์ A4 สพฐ.
                </span>
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-800 group-hover:text-emerald-600 transition-colors">
                พิมพ์ ปพ.๕ / ปพ.๖
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                พิมพ์แบบ ปพ.๕ รายชั้น, ปพ.๕ รายวิชา และสมุดรายงาน ปพ.๖
              </p>
            </div>

            <div
              onClick={() => setIsTermClosingModalOpen(true)}
              className="cursor-pointer rounded-3xl border border-amber-100 bg-gradient-to-br from-amber-50/60 to-orange-50/60 p-6 shadow-sm hover:shadow-xl hover:border-amber-300 hover:-translate-y-1 transition-all group"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-600 text-white shadow-md shadow-amber-500/20">
                  <Lock size={22} />
                </span>
                <span className="text-[11px] font-bold text-amber-700 bg-amber-100 px-2.5 py-0.5 rounded-full">
                  3 ขั้นตอน
                </span>
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-800 group-hover:text-amber-600 transition-colors">
                ปิดเทอม & เลื่อนชั้น
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Pre-closing audit ตรวจสอบความพร้อม 4 ด้าน และล็อคผลการเรียน
              </p>
            </div>

            <div
              onClick={() => (window.location.href = '/app/dashboard?view=desirable-characteristics')}
              className="cursor-pointer rounded-3xl border border-purple-100 bg-gradient-to-br from-purple-50/60 to-pink-50/60 p-6 shadow-sm hover:shadow-xl hover:border-purple-300 hover:-translate-y-1 transition-all group"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-600 text-white shadow-md shadow-purple-500/20">
                  <Award size={22} />
                </span>
                <span className="text-[11px] font-bold text-purple-700 bg-purple-100 px-2.5 py-0.5 rounded-full">
                  8 คุณลักษณะ
                </span>
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-800 group-hover:text-purple-600 transition-colors">
                คุณลักษณะ & อ่านเขียน
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                ประเมินคุณลักษณะ 8 ประการ และการอ่าน คิดวิเคราะห์ เขียน
              </p>
            </div>
          </div>

          {/* Metric Badges Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="text-xs font-semibold text-slate-500">นักเรียนทั้งหมด</span>
              <p className="mt-1 text-2xl font-black text-slate-800">{students.length} <span className="text-xs font-normal text-slate-400">คน</span></p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="text-xs font-semibold text-slate-500">เกรดเฉลี่ยห้อง (GPA)</span>
              <p className="mt-1 text-2xl font-black text-blue-600">{stats.avgGpa > 0 ? stats.avgGpa.toFixed(2) : '-'}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="text-xs font-semibold text-slate-500">เวลาเรียนเฉลี่ย</span>
              <p className="mt-1 text-2xl font-black text-emerald-600">{stats.avgAttendance}%</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="text-xs font-semibold text-slate-500">พร้อมเลื่อนชั้น</span>
              <p className="mt-1 text-2xl font-black text-emerald-600">{stats.ready} <span className="text-xs font-normal text-slate-400">คน</span></p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm col-span-2 sm:col-span-1">
              <span className="text-xs font-semibold text-slate-500">ต้องติดตามเร่งด่วน</span>
              <p className="mt-1 text-2xl font-black text-amber-600">{stats.warning + stats.remedial} <span className="text-xs font-normal text-slate-400">คน</span></p>
            </div>
          </div>

          {/* Student Roster Table */}
          <div className="rounded-3xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 p-5 gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <span>รายชื่อนักเรียนและผลการเรียนรู้ทางการ</span>
                  <span className="rounded-lg bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-700">
                    {selectedClassroom?.name || 'ป.5/1'}
                  </span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  คำนวณและประเมินผลตามเกณฑ์ สพฐ. 4 ด้าน (เวลาเรียน, 10 วิชา, คุณลักษณะ, กิจกรรม)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Status Filter */}
                <div className="flex flex-wrap items-center rounded-xl bg-slate-100 p-1 text-xs font-bold">
                  <button
                    onClick={() => setStatusFilter('all')}
                    className={`min-h-9 rounded-lg px-3 py-1.5 transition ${
                      statusFilter === 'all' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    ทั้งหมด ({students.length})
                  </button>
                  <button
                    onClick={() => setStatusFilter('ready')}
                    className={`min-h-9 rounded-lg px-3 py-1.5 transition ${
                      statusFilter === 'ready' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    พร้อมเลื่อนชั้น ({stats.ready})
                  </button>
                  <button
                    onClick={() => setStatusFilter('attention')}
                    className={`min-h-9 rounded-lg px-3 py-1.5 transition ${
                      statusFilter === 'attention' ? 'bg-white text-amber-700 shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    ต้องดูแล ({stats.warning + stats.remedial})
                  </button>
                </div>

                {/* Search */}
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="ค้นหาชื่อ หรือรหัส..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-10 w-44 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-700 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                {/* Copy To Excel Button */}
                <button
                  onClick={handleCopyRosterToExcel}
                  title="คัดลอกตารางนี้ลง Clipboard (เปิด Excel แล้วกด Ctrl+V ได้ทันที ทุกคอลัมน์จะแยกช่องสวยงาม)"
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 hover:border-emerald-400 transition shadow-sm"
                >
                  <Copy size={13} className="text-emerald-700" />
                  <span>คัดลอกลง Excel</span>
                </button>

                {/* Download Excel Button */}
                <button
                  onClick={handleDownloadRosterXlsx}
                  title="ดาวน์โหลดข้อมูลเป็นไฟล์ Excel (.xlsx) พร้อมจัดหน้า"
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 transition shadow-sm"
                >
                  <Download size={13} />
                  <span>Excel (.xlsx)</span>
                </button>

                <button
                  onClick={() => openDocsModal('pp5_suite')}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-bold text-white hover:bg-slate-800 transition shadow-sm"
                >
                  <Printer size={13} />
                  <span>พิมพ์ ปพ.๕ ทั้งห้อง</span>
                </button>
              </div>
            </div>

            <p className="border-b border-slate-100 bg-blue-50/70 px-4 py-2 text-xs font-bold text-blue-700 md:hidden">
              ← เลื่อนตารางซ้าย–ขวาเพื่อดู GPA และปุ่ม ปพ.๖ →
            </p>
            <div className="w-full max-w-full overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold text-slate-500 uppercase">
                    <th className="py-3 px-4 w-12 text-center">ที่</th>
                    <th className="py-3 px-4 w-28">เลขประจำตัว</th>
                    <th className="py-3 px-4">ชื่อ - นามสกุล</th>
                    <th className="py-3 px-4 text-center">เวลาเรียน</th>
                    <th className="py-3 px-4 text-center">GPA</th>
                    <th className="py-3 px-4 text-center">คุณลักษณะ</th>
                    <th className="py-3 px-4 text-center">กิจกรรม</th>
                    <th className="py-3 px-4 text-center">สถานะเลื่อนชั้น</th>
                    <th className="py-3 px-4 text-right">ดำเนินการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400">
                        ไม่พบข้อมูลนักเรียน
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((st) => (
                      <tr key={st.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 text-center text-slate-400 font-bold">{st.number}</td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-800">{st.student_code}</td>
                        <td className="py-3 px-4 font-bold text-slate-900">
                          {st.first_name} {st.last_name}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              st.attendance_rate >= 80
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700 font-black'
                            }`}
                          >
                            {st.attendance_rate.toFixed(1)}%
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center font-bold text-slate-800">
                          {st.gpa > 0 ? st.gpa.toFixed(2) : '-'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                              st.traits_passed ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            <CheckCircle2
                              size={12}
                              className={st.traits_passed ? 'text-emerald-500' : 'text-rose-500'}
                            />
                            {st.traits_passed ? 'ผ่านเกณฑ์' : 'ไม่ผ่าน'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              st.activities_passed ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {st.activities_passed ? 'ผ่าน' : 'ไม่ผ่าน'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          {st.promotion_status === 'ready' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/80 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                              พร้อมเลื่อนชั้น
                            </span>
                          )}
                          {st.promotion_status === 'warning' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/80 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                              เวลาเรียนไม่ถึง 80%
                            </span>
                          )}
                          {st.promotion_status === 'remedial' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100/80 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                              มีวิชาต้องซ่อมเสริม
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => openDocsModal('pp6_individual', st.id)}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-50 transition"
                          >
                            <FileText size={12} className="text-slate-500" />
                            <span>ปพ.๖</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* ======================================================== */}
      {/* TAB 2: 10 SUBJECTS CATALOG & GRADING RULES */}
      {/* ======================================================== */}
      {activeTab === 'subjects' && (
        <section className="space-y-6 animate-in fade-in duration-200">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <div>
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <span>โครงสร้าง 10 รายวิชา {selectedClassroom?.name || 'ประถมศึกษาปีที่ 5'}</span>
                {session.workspace?.schoolName && (
                  <span className="rounded-lg bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-700">
                    {session.workspace.schoolName}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                รายวิชาพื้นฐาน 9 วิชา และรายวิชาเพิ่มเติม 1 วิชา ตามหลักสูตรแกนกลางการศึกษาขั้นพื้นฐาน พ.ศ. 2551
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleCopySubjectsToExcel}
                title="คัดลอกรายวิชาลง Clipboard สำหรับวางใน Excel (Ctrl+V)"
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition"
              >
                <Copy size={13} className="text-emerald-700" />
                <span>คัดลอกลง Excel</span>
              </button>

              <button
                onClick={handleDownloadSubjectsXlsx}
                title="ดาวน์โหลดโครงสร้าง 10 รายวิชาเป็นไฟล์ .xlsx"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 transition"
              >
                <Download size={13} />
                <span>ดาวน์โหลด .xlsx</span>
              </button>

              <button
                onClick={() => setIsSubjectsModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 transition"
              >
                <BookOpen size={14} />
                <span>เปิดระบบจัดการรายวิชาเต็มรูปแบบ</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Subjects Table */}
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2">
                <BookOpen size={16} className="text-blue-600" />
                <span>รายวิชาที่เปิดสอนในระดับชั้น ({selectedClassroom?.name || 'ป.5'})</span>
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {getPrimaryMasterData(selectedClassroom?.name || 'ป.5').subjects.map((sub, idx) => (
                  <div key={sub.subject_code} className="py-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 font-mono text-[11px] font-bold text-slate-600">
                        {idx + 1}
                      </span>
                      <div>
                        <p className="font-bold text-slate-900 flex items-center gap-1.5">
                          <span className="font-mono text-blue-700">{sub.subject_code}</span>
                          <span>{sub.subject_name}</span>
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {sub.learning_area} • {sub.is_basic ? 'วิชาพื้นฐาน' : 'วิชาเพิ่มเติม'}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="font-bold text-slate-700">{sub.total_hours} ชม./ปี</span>
                      <p className="text-[10px] text-slate-400">{sub.credit} หน่วยกิต</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Grading Rules Table */}
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-bold text-slate-800 mb-3 flex items-center gap-2">
                <GraduationCap size={16} className="text-emerald-600" />
                <span>เกณฑ์การตัดเกรดทางการ 8 ระดับ (สพฐ.)</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-400 font-bold">
                      <th className="py-2 px-3">ช่วงคะแนน</th>
                      <th className="py-2 px-3 text-center">ระดับผลการเรียน</th>
                      <th className="py-2 px-3">ความหมาย</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    <tr className="hover:bg-slate-50"><td className="py-2 px-3 font-mono">80 - 100</td><td className="py-2 px-3 text-center font-bold text-emerald-700">4.0</td><td className="py-2 px-3 text-slate-600">ดีเยี่ยม</td></tr>
                    <tr className="hover:bg-slate-50"><td className="py-2 px-3 font-mono">75 - 79</td><td className="py-2 px-3 text-center font-bold text-emerald-600">3.5</td><td className="py-2 px-3 text-slate-600">ดีมาก</td></tr>
                    <tr className="hover:bg-slate-50"><td className="py-2 px-3 font-mono">70 - 74</td><td className="py-2 px-3 text-center font-bold text-blue-700">3.0</td><td className="py-2 px-3 text-slate-600">ดี</td></tr>
                    <tr className="hover:bg-slate-50"><td className="py-2 px-3 font-mono">65 - 69</td><td className="py-2 px-3 text-center font-bold text-blue-600">2.5</td><td className="py-2 px-3 text-slate-600">ค่อนข้างดี</td></tr>
                    <tr className="hover:bg-slate-50"><td className="py-2 px-3 font-mono">60 - 64</td><td className="py-2 px-3 text-center font-bold text-amber-700">2.0</td><td className="py-2 px-3 text-slate-600">ปานกลาง</td></tr>
                    <tr className="hover:bg-slate-50"><td className="py-2 px-3 font-mono">55 - 59</td><td className="py-2 px-3 text-center font-bold text-amber-600">1.5</td><td className="py-2 px-3 text-slate-600">พอใช้</td></tr>
                    <tr className="hover:bg-slate-50"><td className="py-2 px-3 font-mono">50 - 54</td><td className="py-2 px-3 text-center font-bold text-orange-600">1.0</td><td className="py-2 px-3 text-slate-600">ผ่านเกณฑ์ขั้นต่ำ</td></tr>
                    <tr className="hover:bg-slate-50"><td className="py-2 px-3 font-mono">0 - 49</td><td className="py-2 px-3 text-center font-bold text-rose-600">0</td><td className="py-2 px-3 text-slate-600">ต่ำกว่าเกณฑ์ (ต้องซ่อมเสริม)</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ======================================================== */}
      {/* TAB 3: OFFICIAL DOCUMENTS PRINTING */}
      {/* ======================================================== */}
      {activeTab === 'documents' && (
        <section className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <span>ศูนย์พิมพ์เอกสารทางการศึกษา สพฐ. (Official Academic Documents)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              สร้างและพิมพ์เอกสารมาตรฐานกระทรวงศึกษาธิการในรูปแบบ A4 โดยดึงข้อมูลผลการเรียนและทะเบียนล่าสุดโดยอัตโนมัติ
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Card: ปพ.5 รายชั้น */}
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm hover:shadow-lg transition">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-100 text-blue-700">
                <FileSpreadsheet size={24} />
              </span>
              <h3 className="mt-4 text-base font-bold text-slate-900">แบบ ปพ.๕ รายชั้น</h3>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                สมุดประเมินพัฒนาการและผลสัมฤทธิ์ประจำชั้น รวมผลทุกรายวิชา เวลาเรียน คุณลักษณะ และผลการตัดสินเลื่อนชั้น
              </p>
              <button
                onClick={() => openDocsModal('pp5_suite')}
                className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-xs font-bold text-white hover:bg-blue-700 transition"
              >
                <Printer size={14} />
                <span>พิมพ์ ปพ.๕ รายชั้น</span>
              </button>
            </div>

            {/* Card: ปพ.6 รายบุคคล */}
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm hover:shadow-lg transition">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
                <FileText size={24} />
              </span>
              <h3 className="mt-4 text-base font-bold text-slate-900">แบบ ปพ.๖ (สมุดรายงานรายบุคคล)</h3>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                รายงานผลการพัฒนาคุณภาพผู้เรียนรายบุคคล สำหรับส่งมอบให้นักเรียนและผู้ปกครองลงนามรับทราบผล
              </p>
              <button
                onClick={() => openDocsModal('pp6_individual')}
                className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 transition"
              >
                <Printer size={14} />
                <span>พิมพ์ ปพ.๖ รายบุคคล</span>
              </button>
            </div>

            {/* Card: ใบรับรองทางการ */}
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm hover:shadow-lg transition">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-100 text-purple-700">
                <Award size={24} />
              </span>
              <h3 className="mt-4 text-base font-bold text-slate-900">หนังสือรับรองทางการ</h3>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                หนังสือรับรองการเป็นนักเรียน (ปพ.๗ จำลอง), ใบรับรองผลการเรียน (Transcript) และใบรับรองจบหลักสูตรพร้อมตราครุฑ
              </p>
              <button
                onClick={() => openDocsModal('certificates')}
                className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-purple-600 py-2.5 text-xs font-bold text-white hover:bg-purple-700 transition"
              >
                <Printer size={14} />
                <span>ออกหนังสือรับรอง</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ======================================================== */}
      {/* TAB 4: TERM CLOSING & PROMOTION */}
      {/* ======================================================== */}
      {activeTab === 'closing' && (
        <section className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <span>กระบวนการปิดภาคเรียนและตัดสินการเลื่อนชั้น (Term Closing & Promotion)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                ตรวจสอบความครบถ้วนตามเกณฑ์ สพฐ. 4 ด้าน และทำการล็อคผลการเรียนเพื่อป้องกันการแก้ไขย้อนหลัง
              </p>
            </div>

            <button
              onClick={() => setIsTermClosingModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-amber-500/20 hover:bg-amber-700 transition"
            >
              <Lock size={14} />
              <span>เริ่มตัวช่วยปิดเทอม (3 ขั้นตอน)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-bold text-slate-500">1. เวลาเรียน ≥ 80%</span>
              <p className="mt-2 text-xl font-black text-emerald-600">{stats.avgAttendance}%</p>
              <p className="text-[11px] text-slate-400 mt-0.5">เกณฑ์สิทธิ์เข้าสอบตาม สพฐ.</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-bold text-slate-500">2. ผ่านรายวิชาพื้นฐาน</span>
              <p className="mt-2 text-xl font-black text-blue-600">{stats.ready} / {students.length}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">พร้อมตัดสินผลการเรียน</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-bold text-slate-500">3. คุณลักษณะอันพึงประสงค์</span>
              <p className="mt-2 text-xl font-black text-purple-600">
                ผ่าน{' '}
                {students.length > 0
                  ? Math.round((students.filter((s) => s.traits_passed).length / students.length) * 100)
                  : 0}
                %
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">ประเมินจริงรายบุคคล</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <span className="text-xs font-bold text-slate-500">4. กิจกรรมพัฒนาผู้เรียน</span>
              <p className="mt-2 text-xl font-black text-emerald-600">
                ผ่าน{' '}
                {students.length > 0
                  ? Math.round((students.filter((s) => s.activities_passed).length / students.length) * 100)
                  : 0}
                %
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">แนะแนว, ลูกเสือ, ชุมนุม</p>
            </div>
          </div>
        </section>
      )}

      {/* Modals */}
      <AcademicSubjectsModal
        academicYear={selectedYear}
        currentClassroomId={selectedClassroomId}
        currentClassroomName={selectedClassroom?.name}
        isOpen={isSubjectsModalOpen}
        onClose={() => setIsSubjectsModalOpen(false)}
        session={session}
        term={selectedTerm === 'yearly' ? '1' : selectedTerm}
      />

      <OfficialAcademicDocumentsModal
        academicYear={selectedYear}
        currentClassroomId={selectedClassroomId}
        currentClassroomName={selectedClassroom?.name}
        isOpen={isOfficialDocsModalOpen}
        onClose={() => setIsOfficialDocsModalOpen(false)}
        session={session}
        term={selectedTerm === 'yearly' ? '1' : selectedTerm}
        initialCategory={docsModalCategory}
        initialStudentId={docsModalStudentId}
      />

      <TermClosingWizardModal
        academicYear={selectedYear}
        currentClassroomId={selectedClassroomId}
        currentClassroomName={selectedClassroom?.name}
        isOpen={isTermClosingModalOpen}
        onClose={() => setIsTermClosingModalOpen(false)}
        session={session}
        term={selectedTerm === 'yearly' ? '1' : selectedTerm}
      />
    </main>
  );
}
