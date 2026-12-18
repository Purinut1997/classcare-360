export type AttendanceDetailLevel = 'summary_only' | 'absent_late_names' | 'full_roster';

export function formatReportDate(date: string) {
  return new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok',
  }).format(new Date(`${date}T12:00:00+07:00`));
}

export interface AttendanceReportDetails {
  date: string;
  school: string;
  classroom: string;
  subject?: string | null;
  period?: string;
  students: Array<{ name: string; status: string }>;
}

export function formatAttendanceReport(
  details: AttendanceReportDetails,
  detailMode: boolean | AttendanceDetailLevel = 'absent_late_names',
) {
  const mode: AttendanceDetailLevel =
    typeof detailMode === 'boolean'
      ? (detailMode ? 'summary_only' : 'full_roster')
      : detailMode;

  const groups = [
    { status: 'present', label: 'มาเรียน' },
    { status: 'late', label: 'มาสาย' },
    { status: 'leave', label: 'ลา' },
    { status: 'sick', label: 'ลาป่วย' },
    { status: 'absent', label: 'ขาดเรียน' },
  ];

  const presentCount = details.students.filter((s) => s.status === 'present').length;
  const lateCount = details.students.filter((s) => s.status === 'late').length;
  const leaveCount = details.students.filter((s) => s.status === 'leave').length;
  const sickCount = details.students.filter((s) => s.status === 'sick').length;
  const absentCount = details.students.filter((s) => s.status === 'absent').length;

  if (mode === 'summary_only' || mode === 'absent_late_names') {
    const contextLabel = details.subject
      ? `วิชา ${details.subject} (${details.period || 'ไม่ระบุคาบ'})`
      : 'เช็กชื่อประจำชั้น';
    const lines = [
      `${details.school} · ชั้น ${details.classroom}`,
      `${contextLabel} · ${formatReportDate(details.date)}`,
      `ทั้งหมด ${details.students.length} คน · มา ${presentCount} · สาย ${lateCount} · ลา ${leaveCount + sickCount} · ขาด ${absentCount}`,
    ];

    if (mode === 'absent_late_names') {
      const followUpGroups = [
        { status: 'absent', label: '❌ ขาดเรียน' },
        { status: 'late', label: '⏰ มาสาย' },
        { status: 'sick', label: '🤒 ลาป่วย' },
        { status: 'leave', label: '📝 ลากิจ' },
      ];
      const hasFollowUp = followUpGroups.some(({ status }) => details.students.some((s) => s.status === status));
      if (hasFollowUp) {
        for (const { status, label } of followUpGroups) {
          const members = details.students.filter((s) => s.status === status);
          if (!members.length) continue;
          lines.push(`${label} (${members.length}): ${members.map((m) => m.name).join(', ')}`);
        }
      } else {
        lines.push('✅ มาเรียนครบทุกคน');
      }
    }

    return lines.join('\n');
  }

  const lines = [
    details.school,
    `ชั้น ${details.classroom}`,
    `ประจำวันที่ ${formatReportDate(details.date)}`,
    ...(details.subject ? [`วิชา ${details.subject}`, `คาบเรียน ${details.period || 'ไม่ระบุ'}`] : ['การมาเรียนประจำชั้น']),
    '',
    'เรียน ผู้ปกครองนักเรียน',
    'ขอแจ้งผลการมาเรียน ดังนี้',
    `นักเรียนทั้งหมด ${details.students.length} คน`,
    ...groups.map(({ status, label }) => `${label} ${details.students.filter((student) => student.status === status).length} คน`),
  ];
  for (const { status, label } of groups) {
    const members = details.students.filter((student) => student.status === status);
    if (!members.length) continue;
    lines.push('', `รายชื่อนักเรียน${label} (${members.length} คน)`);
    members.forEach((student, index) => lines.push(`${index + 1}. ${student.name}`));
  }
  lines.push('', 'จึงเรียนมาเพื่อทราบ', 'ครูผู้บันทึกการมาเรียน');
  return lines.join('\n');
}
