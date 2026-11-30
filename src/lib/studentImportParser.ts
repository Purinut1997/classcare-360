export type ImportGender = 'male' | 'female' | 'other' | 'unspecified';

export interface ImportPreviewRow {
  birthDate?: string | null;
  careFlags?: Record<string, unknown>;
  classroomName: string;
  dmcGrade?: string;
  dmcRoom?: string;
  errors: string[];
  firstName: string;
  gender?: ImportGender;
  hasExplicitClassroom?: boolean;
  healthFlags?: Record<string, unknown>;
  lastName: string;
  metadata?: Record<string, unknown>;
  nickname: string;
  populatedFieldCount?: number;
  rowNumber: number;
  sheetName?: string;
  source?: 'csv' | 'dmc' | 'manual';
  sourceColumnCount?: number;
  studentCode: string;
  warnings: string[];
}

export interface ImportDmcClassOption {
  classroomName: string;
  count: number;
  grade: string;
  key: string;
  room: string;
}

export interface ClassroomDescriptor {
  grade: number;
  levelType: 'kindergarten' | 'primary' | 'secondary';
  normalized: string;
  room: number | null;
}

export interface WorkbookSheetInput {
  data: unknown[][];
  sheet: string;
}

export interface ParsedWorkbookResult {
  dmcClassOptions: ImportDmcClassOption[];
  dmcRows: ImportPreviewRow[];
  hasExplicitClassroom: boolean;
  isDmc: boolean;
  previewRows: ImportPreviewRow[];
  sheetsRead: string[];
}

const THAI_TO_ARABIC_DIGITS: Record<string, string> = {
  '๐': '0',
  '๑': '1',
  '๒': '2',
  '๓': '3',
  '๔': '4',
  '๕': '5',
  '๖': '6',
  '๗': '7',
  '๘': '8',
  '๙': '9',
};

const THAI_NAME_PREFIX_RE = /^(เด็กชาย|เด็กหญิง|ด\.ช\.?|ด\.ญ\.?|นาย|นางสาว|น\.ส\.?|นาง)\s*(.+)$/;
const GUIDE_SHEET_NAME_RE = /^(?:คู่มือ|คำแนะนำ|วิธีใช้|วิธีกรอก|guide|readme|instructions?|template\s*guide)/i;

/**
 * Converts Thai numerals (๐-๙) into Arabic digits (0-9).
 */
export function thaiDigitsToArabic(text: string): string {
  return text.replace(/[๐-๙]/g, (digit) => THAI_TO_ARABIC_DIGITS[digit] ?? digit);
}

/**
 * Trims and converts an arbitrary spreadsheet cell value to string.
 */
export function normalizeCell(value: unknown): string {
  return String(value ?? '').trim();
}

/**
 * Normalizes a header string for case-insensitive, whitespace-free matching.
 */
export function normalizeHeaderKey(value: unknown): string {
  return thaiDigitsToArabic(normalizeCell(value)).replace(/\s+/g, '').toLowerCase();
}

/**
 * Returns null for empty or placeholder "-" values.
 */
export function nullableText(value: unknown): string | null {
  const text = normalizeCell(value);
  return text && text !== '-' ? text : null;
}

/**
 * Normalizes Thai/English gender words and honorific prefixes into canonical values.
 */
export function normalizeGender(value: unknown): ImportGender {
  const text = normalizeCell(value).toLowerCase().replace(/\.$/, '');
  if (['ช', 'ชาย', 'เด็กชาย', 'ด.ช', 'ดช', 'นาย', 'male', 'm', 'boy'].includes(text)) return 'male';
  if (['ญ', 'หญิง', 'เด็กหญิง', 'ด.ญ', 'ดญ', 'นางสาว', 'น.ส', 'นส', 'นาง', 'female', 'f', 'girl'].includes(text)) return 'female';
  if (!text || text === '-') return 'unspecified';
  return 'other';
}

/**
 * Converts spreadsheet dates (Date objects, ISO strings, DD/MM/YYYY with BE years) to YYYY-MM-DD.
 */
export function normalizeImportBirthDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const isUtcMidnight =
      value.getUTCHours() === 0 &&
      value.getUTCMinutes() === 0 &&
      value.getUTCSeconds() === 0 &&
      value.getUTCMilliseconds() === 0;
    const rawYear = isUtcMidnight ? value.getUTCFullYear() : value.getFullYear();
    const month = (isUtcMidnight ? value.getUTCMonth() : value.getMonth()) + 1;
    const day = isUtcMidnight ? value.getUTCDate() : value.getDate();
    const year = rawYear > 2400 ? rawYear - 543 : rawYear;
    if (year < 1900 || year > 2100) return null;
    return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
  }

  const text = thaiDigitsToArabic(normalizeCell(value));
  if (!text || text === '-') return null;

  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const rawYear = Number(isoMatch[1]);
    const year = rawYear > 2400 ? rawYear - 543 : rawYear;
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900 && year <= 2100) {
      return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
    }
    return null;
  }

  const dmyMatch = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!dmyMatch) return null;

  const day = Number(dmyMatch[1]);
  const month = Number(dmyMatch[2]);
  const rawYear = Number(dmyMatch[3]);
  const year = rawYear > 2400 ? rawYear - 543 : rawYear;
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2100) return null;

  return `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
}

/**
 * Strips numeric formatting artifacts and extracts digits from a 13-digit Thai Citizen ID cell.
 */
export function normalizeCitizenIdCell(value: unknown): string | null {
  let raw = thaiDigitsToArabic(normalizeCell(value));
  if (!raw || raw === '-') return null;
  if (raw.endsWith('.0')) raw = raw.slice(0, -2);
  const digits = raw.replace(/\D/g, '');
  return digits || null;
}

/**
 * Normalizes Thai phone numbers from spreadsheets and restores missing leading zero on 9-digit numbers.
 */
export function normalizeThaiPhoneCell(value: unknown): string | null {
  let raw = thaiDigitsToArabic(normalizeCell(value));
  if (!raw || raw === '-') return null;
  if (raw.endsWith('.0')) raw = raw.slice(0, -2);
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 9 && /^[689]/.test(digits)) {
    return `0${digits}`;
  }
  if (/^66[689]\d{8}$/.test(digits)) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

/**
 * Parses Thai kindergarten, primary, and secondary classroom names into structured descriptors.
 */
export function parseClassroomDescriptor(raw: string): ClassroomDescriptor | null {
  const cleaned = thaiDigitsToArabic(raw)
    .trim()
    .replace(/^(?:ระดับชั้น|ชั้นเรียน|ชั้น)\s*/, '')
    .replace(/\s+/g, ' ');

  if (!cleaned) return null;

  const parseMatch = (
    pattern: RegExp,
    levelType: ClassroomDescriptor['levelType'],
    prefix: string,
  ): ClassroomDescriptor | null => {
    const match = cleaned.match(pattern);
    if (!match) return null;
    const grade = Number(match[1]);
    const room = match[2] ? Number(match[2]) : null;
    return {
      grade,
      levelType,
      normalized: room ? `${prefix}.${grade}/${room}` : `${prefix}.${grade}`,
      room,
    };
  };

  return (
    parseMatch(
      /^(?:อนุบาลศึกษาปีที่|อนุบาล|อ\.?)\s*([1-3])(?:\s*(?:\/|ห้อง)\s*(\d+))?$/,
      'kindergarten',
      'อ',
    ) ||
    parseMatch(
      /^(?:ประถมศึกษาปีที่|ประถม|ป\.?)\s*([1-6])(?:\s*(?:\/|ห้อง)\s*(\d+))?$/,
      'primary',
      'ป',
    ) ||
    parseMatch(
      /^(?:มัธยมศึกษาปีที่|มัธยม|ม\.?)\s*([1-6])(?:\s*(?:\/|ห้อง)\s*(\d+))?$/,
      'secondary',
      'ม',
    )
  );
}

/**
 * Extracts canonical grade level label (e.g. "อ.2", "ป.6", "ม.1") without room number.
 */
export function extractGradeLevelLabel(raw: string): string | null {
  const desc = parseClassroomDescriptor(raw);
  if (!desc) return null;
  const prefix = desc.levelType === 'kindergarten' ? 'อ' : desc.levelType === 'primary' ? 'ป' : 'ม';
  return `${prefix}.${desc.grade}`;
}

/**
 * Safely combines separate grade and room cells without duplicating grade prefixes like "ป.6/ป.6/1".
 */
export function combineGradeAndRoom(gradeRaw: string, roomRaw: string): string {
  const grade = thaiDigitsToArabic(gradeRaw).trim();
  const room = thaiDigitsToArabic(roomRaw).trim();

  if (!grade && !room) return '';
  if (!grade) return room;
  if (!room) return grade;

  // Room cell already carries full grade/room (e.g. grade="ป.6", room="ป.6/1")
  if (parseClassroomDescriptor(room) || room.startsWith(grade)) {
    return room;
  }

  // Strip redundant "ห้อง" prefix from numeric room (e.g. "ห้อง 1" -> "1")
  const cleanedRoom = room.replace(/^ห้อง\s*(\d+)$/, '$1').trim();
  if (grade.includes('/')) {
    const existingRoomPart = grade.split('/').pop()?.trim();
    if (!cleanedRoom || existingRoomPart === cleanedRoom) {
      return grade;
    }
  }

  return `${grade}/${cleanedRoom}`;
}

/**
 * Matches an incoming classroom label against existing school classrooms without cross-level or cross-room collisions.
 */
export function findMatchingClassroom<T extends { id: string; name: string; status: 'active' | 'archived' }>(
  rawName: string,
  classrooms: T[],
): T | undefined {
  const raw = thaiDigitsToArabic(rawName).trim();
  if (!raw) return undefined;

  const sortActiveFirst = (candidates: T[]) =>
    [...candidates].sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1));

  const compactRaw = raw.replace(/\s+/g, '');
  const exactMatches = classrooms.filter(
    (c) => thaiDigitsToArabic(c.name).trim().replace(/\s+/g, '') === compactRaw,
  );
  if (exactMatches.length > 0) {
    return sortActiveFirst(exactMatches)[0];
  }

  const incomingDesc = parseClassroomDescriptor(raw);
  if (!incomingDesc) return undefined;

  const withDesc = classrooms
    .map((classroom) => ({ classroom, desc: parseClassroomDescriptor(classroom.name) }))
    .filter((entry): entry is { classroom: T; desc: ClassroomDescriptor } => Boolean(entry.desc));

  // 1. Exact (levelType, grade, room) match (handles aliases like "ประถมศึกษาปีที่ 6/2" <-> "ป.6/2" or "ป.๖/๒")
  const exactDescMatches = withDesc.filter(
    (entry) =>
      entry.desc.levelType === incomingDesc.levelType &&
      entry.desc.grade === incomingDesc.grade &&
      entry.desc.room === incomingDesc.room,
  );
  if (exactDescMatches.length > 0) {
    return sortActiveFirst(exactDescMatches.map((entry) => entry.classroom))[0];
  }

  // 2. If incoming specifies only grade (e.g. "ป.6"), match single room or room 1 of that exact level+grade
  if (incomingDesc.room === null) {
    const sameGrade = withDesc.filter(
      (entry) => entry.desc.levelType === incomingDesc.levelType && entry.desc.grade === incomingDesc.grade,
    );
    if (sameGrade.length === 0) return undefined;
    const room1Matches = sameGrade.filter((entry) => entry.desc.room === 1);
    if (room1Matches.length > 0) {
      return sortActiveFirst(room1Matches.map((entry) => entry.classroom))[0];
    }
    if (sameGrade.length === 1) {
      return sameGrade[0].classroom;
    }
    return undefined;
  }

  // 3. If incoming specifies room 1 (e.g. "ป.6/1"), allow matching grade-only room ("ป.6") when no other rooms exist
  if (incomingDesc.room === 1) {
    const gradeOnlyMatches = withDesc.filter(
      (entry) =>
        entry.desc.levelType === incomingDesc.levelType &&
        entry.desc.grade === incomingDesc.grade &&
        entry.desc.room === null,
    );
    if (gradeOnlyMatches.length > 0) {
      return sortActiveFirst(gradeOnlyMatches.map((entry) => entry.classroom))[0];
    }
  }

  // Explicitly NEVER fallback room >= 2 (e.g. ป.6/2) onto room 1 (ป.6/1) or grade-only room (ป.6)
  return undefined;
}

const DMC_SPECIFIC_HEADERS = new Set([
  'รหัสโรงเรียน',
  'ชื่อโรงเรียน',
  'เลขประจำตัวประชาชน',
  'คำนำหน้าชื่อ',
  'น้ำหนัก',
  'ส่วนสูง',
  'กลุ่มเลือด',
  'คำนำหน้าชื่อผู้ปกครอง',
  'ชื่อผู้ปกครอง',
  'ชื่อบิดา',
  'ชื่อมารดา',
  'ความด้อยโอกาส',
]);

/**
 * Detects whether a sheet is a full OBEC DMC workbook (as opposed to a simple general roster with separate ชั้น/ห้อง).
 */
export function findDmcHeaderIndex(rows: unknown[][]): number {
  return rows.findIndex((row) => {
    const headers = row.map(normalizeHeaderKey);
    const hasCore =
      headers.includes('ชั้น') &&
      headers.includes('ห้อง') &&
      headers.includes('ชื่อ') &&
      headers.includes('นามสกุล');
    if (!hasCore) return false;

    const dmcMarkerCount = headers.filter((header) => DMC_SPECIFIC_HEADERS.has(header)).length;
    const nonEmptyCount = headers.filter(Boolean).length;
    return dmcMarkerCount >= 2 || nonEmptyCount >= 12;
  });
}

function findExactHeaderIndex(headers: string[], candidates: string[]): number {
  return headers.findIndex((header) => candidates.includes(header));
}

function safeCell(row: unknown[], index: number): unknown {
  return index >= 0 ? row[index] : undefined;
}

function stripNumericDecimalSuffix(value: string): string {
  return value.endsWith('.0') ? value.slice(0, -2) : value;
}

/**
 * Parses a full OBEC DMC workbook sheet into structured student preview rows and class options.
 */
export function parseDmcWorkbookRows(
  rows: unknown[][],
  existingCodes: Set<string>,
  sheetName?: string,
): { classOptions: ImportDmcClassOption[]; previewRows: ImportPreviewRow[] } {
  const headerIndex = findDmcHeaderIndex(rows);
  if (headerIndex < 0) {
    throw new Error('ไม่พบหัวตาราง DMC: ต้องมีคอลัมน์ ชั้น, ห้อง, ชื่อ, นามสกุล และข้อมูล DMC');
  }

  const headers = rows[headerIndex].map(normalizeHeaderKey);

  const codeCandidateIndices: number[] = [];
  headers.forEach((h, idx) => {
    if (
      h === 'เลขประจำตัวนักเรียน' ||
      h === 'เลขประจำตัว' ||
      h === 'รหัสนักเรียน' ||
      h === 'student_code' ||
      h === 'student_id' ||
      h === 'เลขประจำตัวประชาชน' ||
      h === 'เลขประชาชน' ||
      h === 'เลขบัตรประชาชน' ||
      h === 'citizen_id' ||
      h === 'id_card' ||
      ((h.includes('เลขประจำตัว') || h.includes('รหัส')) && !h.includes('โรงเรียน') && !h.includes('ไปรษณีย์'))
    ) {
      codeCandidateIndices.push(idx);
    }
  });

  let idCardIndex = findExactHeaderIndex(headers, [
    'เลขประจำตัวประชาชน',
    'เลขประชาชน',
    'เลขบัตรประชาชน',
    'citizen_id',
    'id_card',
  ]);
  let studentCodeIndex = findExactHeaderIndex(headers, [
    'เลขประจำตัวนักเรียน',
    'รหัสนักเรียน',
    'student_code',
    'student_id',
  ]);

  const sampleRows = rows.slice(headerIndex + 1, headerIndex + 25);
  for (const candidateIdx of codeCandidateIndices) {
    if (candidateIdx === idCardIndex || candidateIdx === studentCodeIndex) continue;
    let thirteenDigitCount = 0;
    let shortCodeCount = 0;
    let totalSampleCount = 0;

    for (const sRow of sampleRows) {
      const val = thaiDigitsToArabic(normalizeCell(safeCell(sRow, candidateIdx))).replace(/\D/g, '');
      if (val) {
        totalSampleCount += 1;
        if (val.length === 13) thirteenDigitCount += 1;
        else if (val.length > 0 && val.length <= 10) shortCodeCount += 1;
      }
    }

    if (totalSampleCount > 0) {
      if (thirteenDigitCount > totalSampleCount / 2) {
        if (idCardIndex < 0) idCardIndex = candidateIdx;
      } else if (shortCodeCount > 0) {
        if (studentCodeIndex < 0) studentCodeIndex = candidateIdx;
      }
    }
  }

  if (studentCodeIndex < 0) {
    const remaining = codeCandidateIndices.filter((idx) => idx !== idCardIndex);
    if (remaining.length > 0) {
      studentCodeIndex = remaining[0];
    } else if (idCardIndex >= 0) {
      studentCodeIndex = idCardIndex;
    }
  }

  const rollNoIndex = findExactHeaderIndex(headers, ['เลขที่', 'ลำดับที่', 'ที่', 'no', 'roll_no']);
  const schoolCodeIndex = findExactHeaderIndex(headers, ['รหัสโรงเรียน']);
  const schoolNameIndex = findExactHeaderIndex(headers, ['ชื่อโรงเรียน']);
  const gradeIndex = findExactHeaderIndex(headers, ['ชั้น', 'ระดับชั้น']);
  const roomIndex = findExactHeaderIndex(headers, ['ห้อง']);
  const genderIndex = findExactHeaderIndex(headers, ['เพศ', 'gender', 'sex']);
  const prefixIndex = findExactHeaderIndex(headers, ['คำนำหน้าชื่อ', 'คำนำหน้า', 'prefix']);
  const firstNameIndex = findExactHeaderIndex(headers, ['ชื่อ', 'ชื่อจริง', 'first_name']);
  const lastNameIndex = findExactHeaderIndex(headers, ['นามสกุล', 'last_name']);
  const birthDateIndex = findExactHeaderIndex(headers, ['วันเกิด', 'วัน/เดือน/ปีเกิด', 'birth_date', 'dob']);
  const ageIndex = findExactHeaderIndex(headers, ['อายุ(ปี)', 'อายุ']);
  const weightIndex = findExactHeaderIndex(headers, ['น้ำหนัก', 'น้ำหนัก(กก.)']);
  const heightIndex = findExactHeaderIndex(headers, ['ส่วนสูง', 'ส่วนสูง(ซม.)']);
  const bloodTypeIndex = findExactHeaderIndex(headers, ['กลุ่มเลือด', 'กรุ๊ปเลือด', 'หมู่เลือด']);
  const religionIndex = findExactHeaderIndex(headers, ['ศาสนา']);
  const ethnicityIndex = findExactHeaderIndex(headers, ['เชื้อชาติ']);
  const nationalityIndex = findExactHeaderIndex(headers, ['สัญชาติ']);
  const houseNoIndex = findExactHeaderIndex(headers, ['บ้านเลขที่']);
  const villageNoIndex = findExactHeaderIndex(headers, ['หมู่', 'หมู่ที่']);
  const roadIndex = findExactHeaderIndex(headers, ['ถนน/ซอย', 'ถนน']);
  const subdistrictIndex = findExactHeaderIndex(headers, ['ตำบล', 'ตำบล/แขวง']);
  const districtIndex = findExactHeaderIndex(headers, ['อำเภอ', 'อำเภอ/เขต']);
  const provinceIndex = findExactHeaderIndex(headers, ['จังหวัด']);
  const guardianPrefixIndex = findExactHeaderIndex(headers, ['คำนำหน้าชื่อผู้ปกครอง']);
  const guardianFirstNameIndex = findExactHeaderIndex(headers, ['ชื่อผู้ปกครอง']);
  const guardianLastNameIndex = findExactHeaderIndex(headers, ['นามสกุลผู้ปกครอง']);
  const guardianJobIndex = findExactHeaderIndex(headers, ['อาชีพของผู้ปกครอง', 'อาชีพผู้ปกครอง']);
  const guardianRelationIndex = findExactHeaderIndex(headers, ['ความเกี่ยวข้องของผู้ปกครองกับนักเรียน', 'ความเกี่ยวข้อง', 'ความสัมพันธ์']);
  const guardianPhoneIndex = findExactHeaderIndex(headers, ['เบอร์โทรผู้ปกครอง', 'เบอร์โทร', 'เบอร์โทรศัพท์', 'phone', 'guardian_phone']);
  const fatherPrefixIndex = findExactHeaderIndex(headers, ['คำนำหน้าชื่อบิดา']);
  const fatherFirstNameIndex = findExactHeaderIndex(headers, ['ชื่อบิดา']);
  const fatherLastNameIndex = findExactHeaderIndex(headers, ['นามสกุลบิดา']);
  const fatherJobIndex = findExactHeaderIndex(headers, ['อาชีพของบิดา', 'อาชีพบิดา']);
  const motherPrefixIndex = findExactHeaderIndex(headers, ['คำนำหน้าชื่อมารดา']);
  const motherFirstNameIndex = findExactHeaderIndex(headers, ['ชื่อมารดา']);
  const motherLastNameIndex = findExactHeaderIndex(headers, ['นามสกุลมารดา']);
  const motherJobIndex = findExactHeaderIndex(headers, ['อาชีพของมารดา', 'อาชีพมารดา']);
  const disadvantageIndex = findExactHeaderIndex(headers, ['ความด้อยโอกาส']);
  const cannotDisposeIndex = headers.findIndex((h) => h.includes('ยังไม่สามารถจำหน่ายได้'));

  const seenCodes = new Set<string>();
  const previewRows = rows.slice(headerIndex + 1).flatMap((row, index) => {
    const grade = normalizeCell(safeCell(row, gradeIndex));
    const room = normalizeCell(safeCell(row, roomIndex));
    const firstName = normalizeCell(safeCell(row, firstNameIndex));
    const lastName = normalizeCell(safeCell(row, lastNameIndex));
    const rawCode = stripNumericDecimalSuffix(thaiDigitsToArabic(normalizeCell(safeCell(row, studentCodeIndex))));
    const cleanRawIdCard = normalizeCitizenIdCell(safeCell(row, idCardIndex));
    const rollNo = stripNumericDecimalSuffix(thaiDigitsToArabic(normalizeCell(safeCell(row, rollNoIndex))));
    const studentCode = rawCode || cleanRawIdCard || (rollNo ? `${grade || 'ห้อง'}-${rollNo}` : '');
    const prefix = normalizeCell(safeCell(row, prefixIndex));
    const birthDate = normalizeImportBirthDate(safeCell(row, birthDateIndex));
    const classroomName = combineGradeAndRoom(grade, room);
    const guardianPhone = normalizeThaiPhoneCell(safeCell(row, guardianPhoneIndex));

    const address = {
      district: nullableText(safeCell(row, districtIndex)),
      house_no: nullableText(safeCell(row, houseNoIndex)),
      province: nullableText(safeCell(row, provinceIndex)),
      road_or_soi: nullableText(safeCell(row, roadIndex)),
      subdistrict: nullableText(safeCell(row, subdistrictIndex)),
      village_no: nullableText(safeCell(row, villageNoIndex)),
    };
    const guardian = {
      first_name: nullableText(safeCell(row, guardianFirstNameIndex)),
      last_name: nullableText(safeCell(row, guardianLastNameIndex)),
      occupation: nullableText(safeCell(row, guardianJobIndex)),
      prefix: nullableText(safeCell(row, guardianPrefixIndex)),
      relation: nullableText(safeCell(row, guardianRelationIndex)),
    };
    const father = {
      first_name: nullableText(safeCell(row, fatherFirstNameIndex)),
      last_name: nullableText(safeCell(row, fatherLastNameIndex)),
      occupation: nullableText(safeCell(row, fatherJobIndex)),
      prefix: nullableText(safeCell(row, fatherPrefixIndex)),
    };
    const mother = {
      first_name: nullableText(safeCell(row, motherFirstNameIndex)),
      last_name: nullableText(safeCell(row, motherLastNameIndex)),
      occupation: nullableText(safeCell(row, motherJobIndex)),
      prefix: nullableText(safeCell(row, motherPrefixIndex)),
    };

    const rawWeight = nullableText(safeCell(row, weightIndex));
    const rawHeight = nullableText(safeCell(row, heightIndex));
    const numWeight = rawWeight ? Number(thaiDigitsToArabic(rawWeight)) : null;
    const numHeight = rawHeight ? Number(thaiDigitsToArabic(rawHeight)) : null;
    let bmiStr: string | null = null;
    if (
      numWeight !== null &&
      numHeight !== null &&
      !Number.isNaN(numWeight) &&
      !Number.isNaN(numHeight) &&
      numHeight > 0
    ) {
      bmiStr = String(Math.round((numWeight / Math.pow(numHeight / 100, 2)) * 100) / 100);
    }

    const healthFlags = {
      blood_type: nullableText(safeCell(row, bloodTypeIndex)),
      bmi: bmiStr,
      height_cm: rawHeight,
      source: 'DMC',
      weight_kg: rawWeight,
    };
    const careFlags = {
      cannot_dispose_status: nullableText(safeCell(row, cannotDisposeIndex)),
      disadvantage: nullableText(safeCell(row, disadvantageIndex)),
      source: 'DMC',
    };

    const errors: string[] = [];
    const warnings: string[] = [];

    if (!grade && !room && !firstName && !lastName && !rawCode) return [];
    if (!grade) errors.push('ไม่มีชั้น');
    if (!room && !classroomName) errors.push('ไม่มีห้อง');
    if (!firstName) errors.push('ไม่มีชื่อ');
    if (!lastName) errors.push('ไม่มีนามสกุล');
    if (!studentCode) warnings.push('ไม่มีเลขประจำตัวนักเรียน (ระบบจะสร้างให้อัตโนมัติ)');
    if (studentCode && existingCodes.has(studentCode)) warnings.push('พบข้อมูลเดิม ระบบจะเติมและอัปเดตข้อมูลนักเรียนคนนี้');
    if (studentCode && seenCodes.has(studentCode)) warnings.push('เลขประจำตัวซ้ำในไฟล์ DMC เดียวกัน');
    if (studentCode) seenCodes.add(studentCode);

    const genderFromCell = normalizeGender(safeCell(row, genderIndex));
    const gender = genderFromCell === 'unspecified' && prefix ? normalizeGender(prefix) : genderFromCell;

    return [
      {
        birthDate,
        careFlags,
        classroomName,
        dmcGrade: extractGradeLevelLabel(classroomName) || grade,
        dmcRoom: room,
        errors,
        firstName,
        gender,
        hasExplicitClassroom: Boolean(classroomName),
        healthFlags,
        lastName,
        metadata: {
          citizen_id: cleanRawIdCard || undefined,
          dmc_address: address,
          dmc_age_years: nullableText(safeCell(row, ageIndex)),
          dmc_birth_date_raw: normalizeCell(safeCell(row, birthDateIndex)) || undefined,
          dmc_ethnicity: nullableText(safeCell(row, ethnicityIndex)),
          dmc_father: father,
          dmc_grade: extractGradeLevelLabel(classroomName) || grade || null,
          dmc_guardian: guardian,
          dmc_id_card: cleanRawIdCard || undefined,
          dmc_import_source: 'DMC',
          dmc_mother: mother,
          dmc_nationality: nullableText(safeCell(row, nationalityIndex)),
          dmc_prefix: prefix || undefined,
          dmc_religion: nullableText(safeCell(row, religionIndex)),
          dmc_room: room || null,
          dmc_school_code: normalizeCell(safeCell(row, schoolCodeIndex)) || undefined,
          dmc_school_name: normalizeCell(safeCell(row, schoolNameIndex)) || undefined,
          guardian_phone: guardianPhone || undefined,
          prefix: prefix || undefined,
          roll_no: rollNo || undefined,
        },
        nickname: '',
        populatedFieldCount: row.slice(0, headers.length).filter((value) => Boolean(normalizeCell(value))).length,
        rowNumber: headerIndex + index + 2,
        sheetName,
        source: 'dmc' as const,
        sourceColumnCount: headers.filter(Boolean).length,
        studentCode,
        warnings,
      },
    ];
  });

  const optionMap = new Map<string, ImportDmcClassOption>();
  previewRows.forEach((row) => {
    const grade = row.dmcGrade || '';
    const room = row.dmcRoom || '';
    const key = `${grade}::${room}`;
    const existing = optionMap.get(key);
    optionMap.set(key, {
      classroomName: row.classroomName,
      count: (existing?.count || 0) + 1,
      grade,
      key,
      room,
    });
  });

  return {
    classOptions: Array.from(optionMap.values()).sort((a, b) => a.classroomName.localeCompare(b.classroomName, 'th')),
    previewRows,
  };
}

/**
 * Parses a general Excel, CSV, or pasted spreadsheet sheet into validated preview rows.
 */
export function parseGeneralExcelRows(
  rows: unknown[][],
  existingCodes: Set<string>,
  defaultClassroomName = 'ป.5/1',
  sheetName?: string,
): ImportPreviewRow[] {
  if (rows.length === 0) return [];

  const headerIndex = rows.findIndex((row) => {
    const headers = row.map(normalizeHeaderKey);
    const hasFirst = headers.some((h) =>
      [
        'ชื่อ',
        'ชื่อจริง',
        'ชื่อนักเรียน',
        'first_name',
        'firstname',
        'name',
        'ชื่อ-สกุล',
        'ชื่อ-นามสกุล',
        'ชื่อสกุล',
        'ชื่อและนามสกุล',
        'รายชื่อ',
        'fullname',
        'full_name',
      ].includes(h),
    );
    const hasLast = headers.some((h) =>
      ['นามสกุล', 'สกุล', 'last_name', 'lastname', 'surname'].includes(h),
    );
    return hasFirst || hasLast;
  });

  const effectiveHeaderIndex = headerIndex >= 0 ? headerIndex : 0;
  if (rows.length <= effectiveHeaderIndex) return [];

  const headers = rows[effectiveHeaderIndex].map(normalizeHeaderKey);

  const rollNoIndex = findExactHeaderIndex(headers, [
    'เลขที่',
    'ลำดับที่',
    'ลำดับ',
    'ที่',
    'no',
    'no.',
    'number',
    'roll_no',
    'rollno',
  ]);
  const studentCodeIndex = findExactHeaderIndex(headers, [
    'เลขประจำตัวนักเรียน',
    'เลขประจำตัว',
    'รหัสนักเรียน',
    'รหัสประจำตัว',
    'รหัสประจำตัวนักเรียน',
    'รหัส',
    'student_code',
    'studentcode',
    'student_id',
    'studentid',
    'code',
  ]);
  const citizenIdIndex = findExactHeaderIndex(headers, [
    'เลขบัตรประชาชน',
    'เลขประจำตัวประชาชน',
    'เลขประชาชน',
    'เลขบัตรประชาชน(13หลัก)',
    'เลขบัตรประชาชน13หลัก',
    'บัตรประชาชน',
    'citizen_id',
    'citizenid',
    'id_card',
    'idcard',
    'national_id',
  ]);
  const prefixIndex = findExactHeaderIndex(headers, ['คำนำหน้า', 'คำนำหน้าชื่อ', 'คำนำ', 'title', 'prefix']);
  const firstNameIndex = findExactHeaderIndex(headers, ['ชื่อ', 'ชื่อจริง', 'ชื่อนักเรียน', 'first_name', 'firstname', 'name']);
  const lastNameIndex = findExactHeaderIndex(headers, ['นามสกุล', 'สกุล', 'last_name', 'lastname', 'surname']);
  const fullNameIndex = findExactHeaderIndex(headers, [
    'ชื่อ-สกุล',
    'ชื่อ-นามสกุล',
    'ชื่อสกุล',
    'ชื่อและนามสกุล',
    'รายชื่อ',
    'fullname',
    'full_name',
  ]);
  const combinedClassroomIndex = findExactHeaderIndex(headers, [
    'ชั้น/ห้อง',
    'ห้องเรียน',
    'classroom_name',
    'classroomname',
    'classroom',
    'class',
    'ชั้นเรียน',
  ]);
  const gradeIndex = findExactHeaderIndex(headers, ['ชั้น', 'ระดับชั้น', 'grade', 'grade_level', 'gradelevel']);
  const roomIndex = findExactHeaderIndex(headers, ['ห้อง', 'room']);
  const nicknameIndex = findExactHeaderIndex(headers, ['ชื่อเล่น', 'nickname']);
  const genderIndex = findExactHeaderIndex(headers, ['เพศ', 'gender', 'sex']);
  const birthDateIndex = headers.findIndex(
    (h) =>
      h === 'วันเกิด' ||
      h.startsWith('วันเกิด(') ||
      h === 'วัน/เดือน/ปีเกิด' ||
      h === 'วันเดือนปีเกิด' ||
      h === 'birth_date' ||
      h === 'birthdate' ||
      h === 'dob',
  );
  const guardianNameIndex = findExactHeaderIndex(headers, [
    'ชื่อผู้ปกครอง',
    'ผู้ปกครอง',
    'guardian_name',
    'guardianname',
    'parent_name',
  ]);
  const guardianPhoneIndex = findExactHeaderIndex(headers, [
    'เบอร์โทร',
    'เบอร์โทรศัพท์',
    'เบอร์โทรผู้ปกครอง',
    'เบอร์ผู้ปกครอง',
    'เบอร์ติดต่อ',
    'phone',
    'guardian_phone',
    'guardianphone',
    'tel',
    'ติดต่อ',
  ]);

  const isPositional = headerIndex < 0;
  const dataRows = isPositional ? rows : rows.slice(effectiveHeaderIndex + 1);
  const sheetClassroomFallback =
    sheetName && parseClassroomDescriptor(sheetName) ? sheetName.trim() : '';

  const seenCodes = new Set<string>();

  return dataRows
    .map((row, index): ImportPreviewRow | null => {
      let rollNo = '';
      let studentCode = '';
      let citizenId: string | null = null;
      let rawPrefix = '';
      let firstName = '';
      let lastName = '';
      let classroomName = '';
      let nickname = '';
      let gender: ImportGender = 'unspecified';
      let birthDate: string | null = null;
      let guardianName: string | null = null;
      let guardianPhone: string | null = null;
      let hasExplicitClassroom = false;

      if (isPositional) {
        const cells = row.map(normalizeCell).filter(Boolean);
        if (cells.length === 0) return null;
        if (cells.length === 2) {
          firstName = cells[0];
          lastName = cells[1];
        } else if (cells.length === 3) {
          if (/^\d+$/.test(thaiDigitsToArabic(cells[0]))) {
            rollNo = thaiDigitsToArabic(cells[0]);
            firstName = cells[1];
            lastName = cells[2];
          } else {
            firstName = cells[0];
            lastName = cells[1];
            classroomName = cells[2];
          }
        } else if (cells.length === 4) {
          if (/^\d+$/.test(thaiDigitsToArabic(cells[0])) && /^\d+$/.test(thaiDigitsToArabic(cells[1]))) {
            rollNo = thaiDigitsToArabic(cells[0]);
            studentCode = thaiDigitsToArabic(cells[1]);
            firstName = cells[2];
            lastName = cells[3];
          } else if (/^\d+$/.test(thaiDigitsToArabic(cells[0]))) {
            rollNo = thaiDigitsToArabic(cells[0]);
            firstName = cells[1];
            lastName = cells[2];
            classroomName = cells[3];
          } else {
            firstName = cells[0];
            lastName = cells[1];
            nickname = cells[2];
            classroomName = cells[3];
          }
        } else if (cells.length >= 5) {
          rollNo = thaiDigitsToArabic(cells[0]);
          studentCode = thaiDigitsToArabic(cells[1]);
          firstName = cells[2];
          lastName = cells[3];
          classroomName = cells[4];
        }
        hasExplicitClassroom = Boolean(classroomName);
      } else {
        rollNo = stripNumericDecimalSuffix(thaiDigitsToArabic(normalizeCell(safeCell(row, rollNoIndex))));
        studentCode = stripNumericDecimalSuffix(thaiDigitsToArabic(normalizeCell(safeCell(row, studentCodeIndex))));
        citizenId = normalizeCitizenIdCell(safeCell(row, citizenIdIndex));
        rawPrefix = normalizeCell(safeCell(row, prefixIndex));
        firstName = normalizeCell(safeCell(row, firstNameIndex));
        lastName = normalizeCell(safeCell(row, lastNameIndex));
        nickname = normalizeCell(safeCell(row, nicknameIndex));
        gender = genderIndex >= 0 ? normalizeGender(safeCell(row, genderIndex)) : 'unspecified';
        birthDate = birthDateIndex >= 0 ? normalizeImportBirthDate(safeCell(row, birthDateIndex)) : null;
        guardianName = nullableText(safeCell(row, guardianNameIndex));
        guardianPhone = normalizeThaiPhoneCell(safeCell(row, guardianPhoneIndex));

        const combinedCell = normalizeCell(safeCell(row, combinedClassroomIndex));
        const gradeCell = normalizeCell(safeCell(row, gradeIndex));
        const roomCell = normalizeCell(safeCell(row, roomIndex));

        if (combinedCell) {
          classroomName = combinedCell;
          hasExplicitClassroom = true;
        } else if (gradeCell || roomCell) {
          classroomName = combineGradeAndRoom(gradeCell, roomCell);
          hasExplicitClassroom = Boolean(classroomName);
        }

        if (!firstName && fullNameIndex >= 0) {
          let full = normalizeCell(safeCell(row, fullNameIndex));
          const fullPrefixMatch = full.match(THAI_NAME_PREFIX_RE);
          if (fullPrefixMatch) {
            if (!rawPrefix) rawPrefix = fullPrefixMatch[1].trim();
            full = fullPrefixMatch[2].trim();
          }
          const parts = full.split(/\s+/).filter(Boolean);
          firstName = parts[0] || '';
          lastName = parts.slice(1).join(' ') || '';
        }
      }

      if (!rawPrefix && firstName) {
        const prefixMatch = firstName.match(THAI_NAME_PREFIX_RE);
        if (prefixMatch) {
          rawPrefix = prefixMatch[1].trim();
          firstName = prefixMatch[2].trim();
        }
      }
      if (gender === 'unspecified' && rawPrefix) {
        gender = normalizeGender(rawPrefix);
      }

      if (!classroomName && sheetClassroomFallback) {
        classroomName = sheetClassroomFallback;
        hasExplicitClassroom = true;
      }

      if (!firstName && !lastName && !studentCode) {
        return null;
      }

      if (!classroomName) {
        classroomName = defaultClassroomName;
      }

      const errors: string[] = [];
      const warnings: string[] = [];

      if (!firstName) errors.push('ไม่มีชื่อ');
      if (!lastName) errors.push('ไม่มีนามสกุล');

      if (!studentCode) {
        const fallbackRoll = rollNo ? rollNo.padStart(2, '0') : (index + 1).toString().padStart(2, '0');
        studentCode = `${classroomName.replace(/[^\wก-๙]/g, '') || 'std'}-${fallbackRoll}`;
        warnings.push(`ไม่มีเลขประจำตัว (กำหนดรหัสชั่วคราว: ${studentCode})`);
      } else {
        if (existingCodes.has(studentCode)) {
          warnings.push('พบข้อมูลเดิม ระบบจะเติมและอัปเดตข้อมูลนักเรียนคนนี้');
        }
        if (seenCodes.has(studentCode)) {
          warnings.push('เลขประจำตัวซ้ำในไฟล์เดียวกัน');
        }
        seenCodes.add(studentCode);
      }

      const gradeLevelLabel = extractGradeLevelLabel(classroomName);

      return {
        birthDate,
        classroomName,
        dmcGrade: gradeLevelLabel || undefined,
        errors,
        firstName,
        gender,
        hasExplicitClassroom,
        lastName,
        metadata: {
          citizen_id: citizenId || undefined,
          dmc_grade: gradeLevelLabel || undefined,
          dmc_id_card: citizenId || undefined,
          dmc_prefix: rawPrefix || undefined,
          guardian_name: guardianName || undefined,
          guardian_phone: guardianPhone || undefined,
          prefix: rawPrefix || undefined,
          roll_no: rollNo || undefined,
        },
        nickname,
        rowNumber: effectiveHeaderIndex + index + 2,
        sheetName,
        source: 'csv' as const,
        studentCode,
        warnings,
      };
    })
    .filter((row): row is ImportPreviewRow => row !== null);
}

/**
 * Parses one or more sheets from an Excel workbook, skipping guide sheets and preserving explicit classrooms.
 */
export function parseWorkbookSheets(
  sheets: WorkbookSheetInput[],
  existingCodes: Set<string>,
  defaultClassroomName = 'ป.5/1',
): ParsedWorkbookResult {
  const nonEmptySheets = sheets.filter(
    (item) => Array.isArray(item.data) && item.data.some((row) => row.some((cell) => Boolean(normalizeCell(cell)))),
  );
  if (nonEmptySheets.length === 0) {
    return {
      dmcClassOptions: [],
      dmcRows: [],
      hasExplicitClassroom: false,
      isDmc: false,
      previewRows: [],
      sheetsRead: [],
    };
  }

  const dataSheets =
    nonEmptySheets.length > 1
      ? nonEmptySheets.filter((item) => !GUIDE_SHEET_NAME_RE.test(item.sheet.trim()))
      : nonEmptySheets;
  const candidateSheets = dataSheets.length > 0 ? dataSheets : nonEmptySheets;

  const dmcRowsAll: ImportPreviewRow[] = [];
  const dmcOptionsMap = new Map<string, ImportDmcClassOption>();
  const generalRowsAll: ImportPreviewRow[] = [];
  const sheetsRead: string[] = [];
  let foundAnyDmc = false;

  for (const sheetItem of candidateSheets) {
    const dmcHeaderIdx = findDmcHeaderIndex(sheetItem.data);
    if (dmcHeaderIdx >= 0) {
      foundAnyDmc = true;
      const parsed = parseDmcWorkbookRows(sheetItem.data, existingCodes, sheetItem.sheet);
      dmcRowsAll.push(...parsed.previewRows);
      sheetsRead.push(sheetItem.sheet);
      parsed.classOptions.forEach((opt) => {
        const existing = dmcOptionsMap.get(opt.key);
        dmcOptionsMap.set(opt.key, {
          ...opt,
          count: (existing?.count || 0) + opt.count,
        });
      });
    } else {
      const parsedGeneral = parseGeneralExcelRows(
        sheetItem.data,
        existingCodes,
        defaultClassroomName,
        sheetItem.sheet,
      );
      const hasNamedRow = parsedGeneral.some((row) => Boolean(row.firstName || row.lastName));
      if (hasNamedRow || candidateSheets.length === 1) {
        generalRowsAll.push(...parsedGeneral);
        sheetsRead.push(sheetItem.sheet);
      }
    }
  }

  if (foundAnyDmc) {
    const dmcClassOptions = Array.from(dmcOptionsMap.values()).sort((a, b) =>
      a.classroomName.localeCompare(b.classroomName, 'th'),
    );
    const mergedRows = generalRowsAll.length > 0 ? [...dmcRowsAll, ...generalRowsAll] : dmcRowsAll;
    return {
      dmcClassOptions,
      dmcRows: dmcRowsAll,
      hasExplicitClassroom: mergedRows.some((row) => Boolean(row.hasExplicitClassroom)),
      isDmc: true,
      previewRows: mergedRows,
      sheetsRead,
    };
  }

  // Re-check cross-sheet duplicate student codes in general multi-sheet workbooks
  if (candidateSheets.length > 1) {
    const seenAcrossSheets = new Set<string>();
    generalRowsAll.forEach((row) => {
      if (row.studentCode && !row.warnings.includes('เลขประจำตัวซ้ำในไฟล์เดียวกัน')) {
        if (seenAcrossSheets.has(row.studentCode)) {
          row.warnings.push('เลขประจำตัวซ้ำในไฟล์เดียวกัน');
        }
        seenAcrossSheets.add(row.studentCode);
      }
    });
  }

  return {
    dmcClassOptions: [],
    dmcRows: [],
    hasExplicitClassroom: generalRowsAll.some((row) => Boolean(row.hasExplicitClassroom)),
    isDmc: false,
    previewRows: generalRowsAll,
    sheetsRead,
  };
}
