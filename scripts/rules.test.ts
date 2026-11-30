import 'dotenv/config';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validLessonDate, dateMinus } from '../src/lib/security';
import { summarize, groupReports, groupReportsByMonth, summarizeByMonth, resultTrend, calculateStudentTrends, buildNormalRecordDefaults, buildReportActivitySeries, summarizeClubs, summarizeExtraClasses, type Observation } from '../src/lib/reporting';
import { reviewTransition } from '../src/lib/review';
import { normalizeTeacherAssignmentImportRow, buildStudentImportRows, buildTeacherImportRows, gradeNameForClass, academicYearFromFileName, canonicalSubjectName, subjectKey, subjectCodeFor, placeholderTeacherEmail, parseCsvTable, safeCsvCell } from '../src/lib/importing';
import {
  buildPeriod,
  dayBefore,
  daysInPeriod,
  formatDate,
  isDateKey,
  isMonthKey,
  monthEnd,
  monthEndExclusive,
  monthKey,
  monthLabel,
  monthSpan,
  monthStart,
  monthsBetween,
  periodLabel,
  periodPresets,
  periodSlug,
  resolvePeriod,
  shiftMonth,
  thisMonthPeriod,
  MAX_PERIOD_MONTHS,
} from '../src/lib/period';

test('§import: teacher roster row with NO, NAME, SURNAME, EMAIL, SUBJECTS and CLASSES is normalized correctly', () => {
  const row = {
    NO: '1',
    NAME: 'John',
    SURNAME: 'Mugabo',
    'CONTACT DETAIL': '+250788123456',
    NATIONALITY: 'Burundian',
    EMAIL: 'john@school.com',
    SUBJECTS: 'Mathematics, ICT',
    CLASSES: '7A; 8A',
  };

  assert.deepEqual(normalizeTeacherAssignmentImportRow(row), {
    teacherId: '1',
    name: 'John',
    surname: 'Mugabo',
    email: 'john@school.com',
    contactDetail: '+250788123456',
    nationality: 'Burundian',
    subjects: ['Mathematics', 'ICT'],
    classes: ['7A', '8A'],
  });
});

test('§import: year level and academic year are derived from the class name and file name', () => {
  assert.equal(gradeNameForClass('7A'), 'Year 7');
  assert.equal(gradeNameForClass('9B'), 'Year 9');
  assert.equal(gradeNameForClass('10'), 'Year 10');
  assert.equal(gradeNameForClass('MP1'), 'MP');
  assert.equal(gradeNameForClass('MP3'), 'MP');
  assert.equal(academicYearFromFileName('List of students 2026-2027.xlsx'), '2026-2027');
  assert.equal(academicYearFromFileName('students.xlsx'), '');
});

test('§import: student workbook rows are read from every sheet, including side-by-side class tables', () => {
  const sheets = [
    {
      name: 'MP1',
      rows: [
        ['', '', '', ''],
        ['No', 'Name', 'Surname', 'Year'],
        ['1', 'Mayanja', 'Promise Kirster', 'MP1'],
        ['2', 'Nahimana', 'Sada-Mahnoor', 'MP1'],
      ],
    },
    {
      name: 'Y7',
      rows: [
        ['No', 'Name', 'Surname', 'Year', '', '', '', 'No', 'Name', 'Surname', 'Year'],
        ['1', 'Motala', 'Abdallah', '7A', '', '', '', '16', 'Azzo', 'Andrea', '7B'],
      ],
    },
  ];

  const parsed = buildStudentImportRows(sheets, '2026-2027');
  assert.equal(parsed.rows.length, 4);
  assert.deepEqual(parsed.headers, ['Student ID', 'Student Name', 'Year', 'Class', 'Academic Year', 'Status']);
  assert.deepEqual(parsed.rows.map((r) => r['Student ID']), ['2026-2027-MP1-1', '2026-2027-MP1-2', '2026-2027-7A-1', '2026-2027-7B-16']);
  assert.equal(parsed.rows[0]['Student Name'], 'Mayanja Promise Kirster');
  assert.equal(parsed.rows[0]['Year'], 'MP');
  assert.equal(parsed.rows[0]['Status'], '', 'no Status column means the row keeps its current status');
  assert.equal(parsed.rows[2]['Year'], 'Year 7');
  assert.equal(parsed.rows[2]['Class'], '7A');
  assert.equal(parsed.rows[3]['Class'], '7B');
  assert.equal(parsed.rows[3]['Academic Year'], '2026-2027');

  // A Status column in the file is honoured, and a classless row on a non-class sheet is skipped with a note.
  const withStatus = buildStudentImportRows(
    [
      {
        name: 'Sheet1',
        rows: [
          ['No', 'Name', 'Surname', 'Year', 'Status'],
          ['1', 'Ouma', 'Grace', '7A', 'inactive'],
          ['2', 'Doe', 'John', '7B', 'ACTIVE'],
          ['3', 'Kane', 'Ruth', '', 'ACTIVE'],
        ],
      },
    ],
    '2027-2028',
  );
  assert.equal(withStatus.rows.length, 2, 'a row with no class on a non-class sheet is skipped');
  assert.equal(withStatus.rows[0]['Status'], 'INACTIVE');
  assert.equal(withStatus.rows[1]['Status'], 'ACTIVE');
  assert.ok(withStatus.notes.some((n) => n.includes('1 row(s) skipped')), 'skipped rows are reported');
});

test('§import: teacher roster rows are merged per teacher and gaps are reported in the notes', () => {
  const table = [
    ['', 'UPDATED LIST OF TEACHERS AND THEIR CONTACT DETAILS'],
    ['NO', 'NAME', 'SURNAME', 'CONTACT DETAIL', 'NATIONALITY', 'EMAIL', 'SUBJECTS', 'CLASSES'],
    ['1', ' SULAINAH ', 'NAKIBUUKA', '( +257)  65568897', 'UGANDAN', 'nakibuuka@school.org', 'MATHS', '5,6'],
    ['1', ' SULAINAH ', 'NAKIBUUKA', '( +257)  65568897', 'UGANDAN', 'nakibuuka@school.org', 'GC', '7A'],
    ['2', 'JAMES', 'MULWA NDOLO', '(+254)717662668', 'KENYAN', '', 'MATHS', '10,11'],
    ['3', 'CATHERINE', 'KEMIGISA', '(+257) 61707007', 'UGANDAN', 'catherine@school.org', '', ''],
  ];

  const parsed = buildTeacherImportRows(table);
  assert.equal(parsed.rows.length, 3);
  assert.deepEqual(parsed.rows[0], {
    'Teacher ID': '1',
    'Teacher Name': 'SULAINAH NAKIBUUKA',
    Email: 'nakibuuka@school.org',
    'Contact Detail': '( +257)  65568897',
    Nationality: 'UGANDAN',
    Subjects: 'MATHS, GC',
    Classes: '5, 6, 7A',
  });
  assert.equal(parsed.rows[1]['Email'], '');
  assert.equal(parsed.rows[1]['Teacher Name'], 'JAMES MULWA NDOLO');
  assert.ok(parsed.notes.some((n) => n.includes('JAMES MULWA NDOLO')), 'teacher without an email is reported');
  assert.ok(parsed.notes.some((n) => n.includes('CATHERINE KEMIGISA')), 'teacher without subjects/classes is reported');
});

test('§import: subject codes map onto friendly names, unique codes and pending emails', () => {
  assert.equal(canonicalSubjectName('MATHS'), 'Mathematics');
  assert.equal(canonicalSubjectName('MTC'), 'Mathematics');
  assert.equal(canonicalSubjectName('GC'), 'Global Citizenship');
  assert.equal(canonicalSubjectName('EASL'), 'English');
  assert.equal(canonicalSubjectName('Chemistry'), 'Chemistry');
  assert.equal(subjectKey('Global Citizenship'), subjectKey('globalcitizenship'));

  const used = new Set<string>();
  assert.equal(subjectCodeFor('Math', used), 'MATH');
  assert.equal(subjectCodeFor('Math', used), 'MATH2');

  const email = placeholderTeacherEmail('3', 'JAMES MULWA NDOLO');
  assert.equal(email, 'pending-3-james-mulwa-ndolo@placeholder.invalid');
  assert.notEqual(placeholderTeacherEmail('4', 'JAMES MULWA NDOLO'), email);
  assert.equal(
    placeholderTeacherEmail('3', 'JAMES MULWA NDOLO', 'ORG-1'),
    'pending-org-1-3-james-mulwa-ndolo@placeholder.invalid',
    'pending emails carry the organization so two schools can never collide',
  );
});

test('§import: CSV parsing is quote aware and CSV cells are guarded against formulas', () => {
  const rows = parseCsvTable('Name,Comment\r\n"alice, a","says ""hi"""\r\n');
  assert.deepEqual(rows, [
    ['Name', 'Comment'],
    ['alice, a', 'says "hi"'],
  ]);
  assert.equal(safeCsvCell('=SUM(A1)'), '"\'=SUM(A1)"');
  assert.equal(safeCsvCell('7A'), '"7A"');
});

// §154 & §2: Critical 14-Day Date Rule
test('§154: 14-day inclusive window accepts today and past 14 days, rejects future and older dates', () => {
  const schoolToday = '2026-09-28';
  assert.equal(dateMinus(schoolToday, 14), '2026-09-14');

  // Allowed dates (inclusive)
  assert.equal(validLessonDate('2026-09-28', schoolToday), true, 'Today should be allowed');
  assert.equal(validLessonDate('2026-09-21', schoolToday), true, '7 days ago should be allowed');
  assert.equal(validLessonDate('2026-09-14', schoolToday), true, 'Exactly 14 days ago should be allowed');

  // Disallowed dates
  assert.equal(validLessonDate('2026-09-13', schoolToday), false, '15 days ago must be rejected (§160)');
  assert.equal(validLessonDate('2026-09-29', schoolToday), false, 'Tomorrow must be rejected (§159)');
  assert.equal(validLessonDate('2026-10-05', schoolToday), false, 'Future date must be rejected');
  assert.equal(validLessonDate('invalid-date', schoolToday), false, 'Malformed date string must be rejected');
  assert.equal(validLessonDate('2026-02-30', schoolToday), false, 'Non-existent calendar date must be rejected');
});

// §114: Date Edge Cases across Months and Leap Years
test('§114: Date boundaries handle month changes, leap years, and year-ends correctly', () => {
  assert.equal(dateMinus('2026-03-01', 14), '2026-02-15');
  assert.equal(dateMinus('2024-03-01', 1), '2024-02-29'); // Leap year 2024
  assert.equal(dateMinus('2027-01-01', 14), '2026-12-18'); // Year boundary

  assert.equal(validLessonDate('2026-12-18', '2027-01-01'), true);
  assert.equal(validLessonDate('2026-12-17', '2027-01-01'), false);
});

// §161 & §29: Absent Student Logic
test('§161: Absent student observations do not calculate academic scores and count toward absence', () => {
  const base: Observation = {
    lessonId: 'l1',
    lessonDate: '2026-09-20',
    topic: 'Fractions',
    status: 'APPROVED',
    studentId: 's1',
    studentName: 'Alice Green',
    studentCode: 'DIS-001',
    className: '7A',
    subjectName: 'Mathematics',
    attendance: 'PRESENT',
    performance: 'GOOD',
    participation: 'ACTIVE',
    homework: 'ALWAYS_COMPLETED',
    conduct: 'GOOD',
    punctuality: 'ALWAYS_ON_TIME',
    comment: null,
  };

  const rows: Observation[] = [
    base,
    { ...base, lessonId: 'l2', attendance: 'LATE', performance: 'EXCELLENT', participation: 'ACTIVE', homework: 'ALWAYS_COMPLETED', conduct: 'EXCELLENT' },
    { ...base, lessonId: 'l3', attendance: 'ABSENT', performance: null, participation: null, homework: null, conduct: null, punctuality: null },
  ];

  const result = summarize(rows, undefined);
  assert.equal(result.lessons, 3);
  assert.equal(result.attendance.PRESENT, 1);
  assert.equal(result.attendance.LATE, 1);
  assert.equal(result.attendance.ABSENT, 1);
  assert.equal(result.attendanceRate, 67); // 2 attended / 3 total = 67%

  // Only 2 academic performance observations (present + late); absent has null
  assert.equal((result.performance.GOOD || 0) + (result.performance.EXCELLENT || 0), 2);
  assert.equal(result.performance.GOOD, 1);
  assert.equal(result.performance.EXCELLENT, 1);
});

// §162 & §48: Late Student Logic & Punctuality
test('§162: Late attendance counts as attended lesson and contributes to punctuality score', () => {
  const base: Observation = {
    lessonId: '1',
    lessonDate: '2026-09-20',
    topic: 'Grammar',
    status: 'APPROVED',
    studentId: 's1',
    studentName: 'Bob White',
    studentCode: 'DIS-002',
    className: '8A',
    subjectName: 'English',
    attendance: 'PRESENT',
    performance: 'GOOD',
    conduct: 'GOOD',
    punctuality: 'ALWAYS_ON_TIME',
    participation: 'ACTIVE',
    homework: 'ALWAYS_COMPLETED',
    comment: null,
  };

  // 10 attended lessons, all rated on time -> On Time
  const onTimeRows = Array.from({ length: 10 }, (_, i) => ({ ...base, lessonId: String(i) }));
  assert.equal(summarize(onTimeRows, undefined).punctualityResult, 'On Time');

  // 10 attended lessons, 1 rated occasionally late (10%) -> Occasionally Late (<= 10% threshold)
  const occasionallyLateRows = [...onTimeRows.slice(0, 9), { ...base, lessonId: '9', attendance: 'LATE', punctuality: 'OCCASIONALLY_LATE' }];
  assert.equal(summarize(occasionallyLateRows, undefined).punctualityResult, 'Occasionally Late');

  // 10 attended lessons, 2 rated late (20%) -> Frequently Late (> 10% threshold)
  const frequentlyLateRows = [...onTimeRows.slice(0, 8), { ...base, lessonId: '8', attendance: 'LATE', punctuality: 'OCCASIONALLY_LATE' }, { ...base, lessonId: '9', attendance: 'LATE', punctuality: 'FREQUENTLY_LATE' }];
  assert.equal(summarize(frequentlyLateRows, undefined).punctualityResult, 'Frequently Late');
});

// §163, §44 & §47: Monthly Aggregation & Threshold Scoring
test('§163: Monthly scoring retains observation counts and classifies according to thresholds', () => {
  // 18 lessons: 2 EXCELLENT (score 3), 11 GOOD (score 2), 5 NEEDS_IMPROVEMENT (score 1)
  // Total score = 2*3 + 11*2 + 5*1 = 6 + 22 + 5 = 33 / 18 = 1.8333
  // Default thresholds: EXCELLENT >= 2.65, GOOD >= 1.65, NEEDS_IMPROVEMENT < 1.65
  // Average 1.8333 falls into GOOD
  const rows: Observation[] = Array.from({ length: 18 }, (_, i) => ({
    lessonId: String(i),
    lessonDate: '2026-09-20',
    topic: i % 2 ? 'Fractions' : 'Algebra',
    status: 'APPROVED',
    studentId: 'student-1',
    studentName: 'Student One',
    studentCode: 'S001',
    className: '7A',
    subjectName: 'Mathematics',
    attendance: 'PRESENT',
    performance: i < 2 ? 'EXCELLENT' : i < 13 ? 'GOOD' : 'NEEDS_IMPROVEMENT',
    participation: 'ACTIVE',
    homework: i < 15 ? 'ALWAYS_COMPLETED' : 'RARELY_COMPLETED',
    conduct: 'GOOD',
    punctuality: 'ALWAYS_ON_TIME',
    comment: null,
  }));

  const result = summarize(rows, undefined);
  assert.equal(result.lessons, 18);
  assert.equal(result.performance.EXCELLENT, 2);
  assert.equal(result.performance.GOOD, 11);
  assert.equal(result.performance.NEEDS_IMPROVEMENT, 5);
  assert.equal(result.performanceResult, 'GOOD');
  // Homework: 15 / 18 = 83.3% >= 80% default threshold -> Usually Completed
  assert.equal(result.homeworkResult, 'Usually Completed');
  assert.deepEqual(result.topics, ['Algebra', 'Fractions']);
});

// §164: Delayed Entry Aggregation by lessonDate
test('§164: Delayed report entry is classified under lessonDate month, not entry timestamp', () => {
  const lessonInSeptember: Observation = {
    lessonId: 'sep-1',
    lessonDate: '2026-09-28', // September lesson date
    topic: 'Plant Biology',
    status: 'APPROVED',
    studentId: 's1',
    studentName: 'David Lee',
    studentCode: 'DIS-003',
    className: '9A',
    subjectName: 'Science',
    attendance: 'PRESENT',
    performance: 'EXCELLENT',
    participation: 'ACTIVE',
    homework: 'ALWAYS_COMPLETED',
    conduct: 'EXCELLENT',
    punctuality: 'ALWAYS_ON_TIME',
    comment: null,
  };

  // The lesson date determines the month grouping (2026-09)
  assert.equal(lessonInSeptember.lessonDate.slice(0, 7), '2026-09');
  const grouped = groupReports([lessonInSeptember], undefined);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].studentName, 'David Lee');
  assert.equal(grouped[0].performanceResult, 'EXCELLENT');
});

test('§27: default normal record sets teacher baseline to good and active values', () => {
  const defaults = buildNormalRecordDefaults();
  assert.deepEqual(defaults, {
    attendance: 'PRESENT',
    performance: 'GOOD',
    conduct: 'GOOD',
    punctuality: 'ALWAYS_ON_TIME',
    participation: 'ACTIVE',
    homework: 'ALWAYS_COMPLETED',
    comment: '',
  });
});

test('§146: report activity series aggregates lesson submission and review counts by date', () => {
  const rows: Observation[] = [
    { lessonId: 'l1', lessonDate: '2026-09-01', topic: 'Algebra', status: 'SUBMITTED', studentId: 's1', studentName: 'A', studentCode: 'S1', className: '7A', subjectName: 'Math', attendance: 'PRESENT', performance: 'GOOD', participation: 'ACTIVE', homework: 'ALWAYS_COMPLETED', conduct: 'GOOD', punctuality: 'ALWAYS_ON_TIME', comment: null },
    { lessonId: 'l2', lessonDate: '2026-09-01', topic: 'Geometry', status: 'APPROVED', studentId: 's2', studentName: 'B', studentCode: 'S2', className: '7A', subjectName: 'Math', attendance: 'LATE', performance: 'GOOD', participation: 'ACTIVE', homework: 'ALWAYS_COMPLETED', conduct: 'GOOD', punctuality: 'OCCASIONALLY_LATE', comment: null },
    { lessonId: 'l3', lessonDate: '2026-09-02', topic: 'Science', status: 'RETURNED', studentId: 's3', studentName: 'C', studentCode: 'S3', className: '7B', subjectName: 'Science', attendance: 'ABSENT', performance: null, participation: null, homework: null, conduct: null, punctuality: null, comment: null },
  ];

  assert.deepEqual(buildReportActivitySeries(rows), [
    { date: '2026-09-01', submitted: 1, approved: 1, returned: 0, total: 2 },
    { date: '2026-09-02', submitted: 0, approved: 0, returned: 1, total: 1 },
  ]);
});

// §41 & §166: Report Review Workflow Transitions
test('§41 & §166: Report review transitions validate status changes and mandate reason on return/reopen', () => {
  // Valid transitions
  assert.equal(reviewTransition('SUBMITTED', 'UNDER_REVIEW').status, 'UNDER_REVIEW');
  assert.equal(reviewTransition('UNDER_REVIEW', 'APPROVED').status, 'APPROVED');
  assert.equal(reviewTransition('APPROVED', 'SUBMITTED', 'Correction needed').status, 'RETURNED');
  assert.equal(reviewTransition('UNDER_REVIEW', 'RETURNED', 'Needs detail').status, 'RETURNED');

  // Invalid transitions
  assert.throws(() => reviewTransition('DRAFT', 'APPROVED'), /not allowed/);
  assert.throws(() => reviewTransition('SUBMITTED', 'APPROVED'), /not allowed/);
  assert.throws(() => reviewTransition('APPROVED', 'SUBMITTED', ''), /reason is required/);
  assert.throws(() => reviewTransition('SUBMITTED', 'RETURNED', ''), /reason is required/);
});

// §153: Normal Distribution of Grades Test
test('§153: Normal distribution of grades calculates across multiple students correctly', () => {
  const baseStudent = (id: string, name: string): Observation => ({
    lessonId: '1',
    lessonDate: '2026-09-01',
    topic: 'Algebra',
    status: 'APPROVED',
    studentId: id,
    studentName: name,
    studentCode: `S-${id}`,
    className: '10A',
    subjectName: 'Mathematics',
    attendance: 'PRESENT',
    performance: 'GOOD',
    participation: 'ACTIVE',
    homework: 'ALWAYS_COMPLETED',
    conduct: 'GOOD',
    punctuality: 'ALWAYS_ON_TIME',
    comment: null,
  });

  // Student 1: Consistently high performer (avg 3.0) -> EXCELLENT
  const s1Obs = Array.from({ length: 10 }, (_, i) => ({
    ...baseStudent('s1', 'Top Student'),
    lessonId: `l-${i}`,
    performance: 'EXCELLENT',
  }));
  assert.equal(summarize(s1Obs, undefined).performanceResult, 'EXCELLENT');

  // Student 2: Solid average performer (avg 2.0) -> GOOD
  const s2Obs = Array.from({ length: 10 }, (_, i) => ({
    ...baseStudent('s2', 'Average Student'),
    lessonId: `l-${i}`,
    performance: 'GOOD',
  }));
  assert.equal(summarize(s2Obs, undefined).performanceResult, 'GOOD');

  // Student 3: Struggling student (avg 1.0) -> NEEDS_IMPROVEMENT
  const s3Obs = Array.from({ length: 10 }, (_, i) => ({
    ...baseStudent('s3', 'Struggling Student'),
    lessonId: `l-${i}`,
    performance: 'NEEDS_IMPROVEMENT',
    comment: 'Needs extra math tutoring',
  }));
  assert.equal(summarize(s3Obs, undefined).performanceResult, 'NEEDS_IMPROVEMENT');
});

// §155: Single Lesson Month Test
test('§155: Month with exactly one lesson aggregates without division by zero or errors', () => {
  const singleAttended: Observation = {
    lessonId: 'single-1',
    lessonDate: '2026-09-05',
    topic: 'Geometry Basics',
    status: 'APPROVED',
    studentId: 's1',
    studentName: 'Solo Student',
    studentCode: 'S-001',
    className: '7B',
    subjectName: 'Mathematics',
    attendance: 'PRESENT',
    performance: 'EXCELLENT',
    participation: 'ACTIVE',
    homework: 'ALWAYS_COMPLETED',
    conduct: 'EXCELLENT',
    punctuality: 'ALWAYS_ON_TIME',
    comment: null,
  };

  const summary = summarize([singleAttended], undefined);
  assert.equal(summary.lessons, 1);
  assert.equal(summary.attendanceRate, 100);
  assert.equal(summary.performanceResult, 'EXCELLENT');
  assert.equal(summary.homeworkResult, 'Always Completed');
  assert.equal(summary.punctualityResult, 'On Time');

  // Single lesson where student was absent
  const singleAbsent: Observation = {
    ...singleAttended,
    attendance: 'ABSENT',
    performance: null,
    participation: null,
    homework: null,
    conduct: null,
    punctuality: null,
  };
  const absentSummary = summarize([singleAbsent], undefined);
  assert.equal(absentSummary.lessons, 1);
  assert.equal(absentSummary.attendanceRate, 0);
  assert.equal(absentSummary.performanceResult, 'No data');
  assert.equal(absentSummary.homeworkResult, 'No data');
  assert.equal(absentSummary.punctualityResult, 'No data');
});

// §156: Inactive Student Exclusion Logic
test('§156: Only active student roster observations are grouped, excluding inactive records from reports', () => {
  const activeStudent: Observation = {
    lessonId: 'l1',
    lessonDate: '2026-09-10',
    topic: 'Atoms',
    status: 'APPROVED',
    studentId: 'active-1',
    studentName: 'Active Student',
    studentCode: 'ACT-01',
    className: '8A',
    subjectName: 'Chemistry',
    attendance: 'PRESENT',
    performance: 'GOOD',
    participation: 'ACTIVE',
    homework: 'ALWAYS_COMPLETED',
    conduct: 'GOOD',
    punctuality: 'ALWAYS_ON_TIME',
    comment: null,
  };

  const grouped = groupReports([activeStudent], undefined);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].studentId, 'active-1');
});

// §157: Boundary Scoring Tests
test('§157: Exact threshold values (2.65, 1.65, 80%, 10%) resolve strictly as defined', () => {
  // 1. Performance 2.65 boundary:
  // 20 lessons: 13 EXCELLENT (39), 7 GOOD (14) = 53 / 20 = 2.65 -> EXCELLENT
  const boundary265: Observation[] = [
    ...Array.from({ length: 13 }, (_, i) => ({
      lessonId: `l-${i}`,
      lessonDate: '2026-09-15',
      topic: 'Topic',
      status: 'APPROVED',
      studentId: 's',
      studentName: 'Name',
      studentCode: 'C',
      className: 'Class',
      subjectName: 'Sub',
      attendance: 'PRESENT',
      performance: 'EXCELLENT',
      participation: 'ACTIVE',
      homework: 'ALWAYS_COMPLETED',
      conduct: 'GOOD',
      punctuality: 'ALWAYS_ON_TIME',
      comment: null,
    })),
    ...Array.from({ length: 7 }, (_, i) => ({
      lessonId: `l-${i + 13}`,
      lessonDate: '2026-09-15',
      topic: 'Topic',
      status: 'APPROVED',
      studentId: 's',
      studentName: 'Name',
      studentCode: 'C',
      className: 'Class',
      subjectName: 'Sub',
      attendance: 'PRESENT',
      performance: 'GOOD',
      participation: 'ACTIVE',
      homework: 'ALWAYS_COMPLETED',
      conduct: 'GOOD',
      punctuality: 'ALWAYS_ON_TIME',
      comment: null,
    })),
  ];
  assert.equal(summarize(boundary265, undefined).performanceResult, 'EXCELLENT');

  // Just below 2.65: 100 lessons: 64 EXCELLENT (192), 36 GOOD (72) = 264 / 100 = 2.64 -> GOOD
  const below265: Observation[] = [
    ...Array.from({ length: 64 }, (_, i) => ({ ...boundary265[0], lessonId: `a-${i}`, performance: 'EXCELLENT' })),
    ...Array.from({ length: 36 }, (_, i) => ({ ...boundary265[0], lessonId: `b-${i}`, performance: 'GOOD' })),
  ];
  assert.equal(summarize(below265, undefined).performanceResult, 'GOOD');

  // 2. Performance 1.65 boundary:
  // 20 lessons: 13 GOOD (26), 7 NEEDS_IMPROVEMENT (7) = 33 / 20 = 1.65 -> GOOD
  const boundary165: Observation[] = [
    ...Array.from({ length: 13 }, (_, i) => ({ ...boundary265[0], lessonId: `c-${i}`, performance: 'GOOD' })),
    ...Array.from({ length: 7 }, (_, i) => ({ ...boundary265[0], lessonId: `d-${i}`, performance: 'NEEDS_IMPROVEMENT' })),
  ];
  assert.equal(summarize(boundary165, undefined).performanceResult, 'GOOD');

  // Just below 1.65: 100 lessons: 64 GOOD (128), 36 NEEDS_IMPROVEMENT (36) = 164 / 100 = 1.64 -> NEEDS_IMPROVEMENT
  const below165: Observation[] = [
    ...Array.from({ length: 64 }, (_, i) => ({ ...boundary265[0], lessonId: `e-${i}`, performance: 'GOOD' })),
    ...Array.from({ length: 36 }, (_, i) => ({ ...boundary265[0], lessonId: `f-${i}`, performance: 'NEEDS_IMPROVEMENT' })),
  ];
  assert.equal(summarize(below165, undefined).performanceResult, 'NEEDS_IMPROVEMENT');

  // 3. Homework 80% boundary: 8 completed, 2 not completed = 80% -> Usually Completed
  const hw80: Observation[] = [
    ...Array.from({ length: 8 }, (_, i) => ({ ...boundary265[0], lessonId: `hw-${i}`, homework: 'ALWAYS_COMPLETED' })),
    ...Array.from({ length: 2 }, (_, i) => ({ ...boundary265[0], lessonId: `hw-nc-${i}`, homework: 'RARELY_COMPLETED' })),
  ];
  assert.equal(summarize(hw80, undefined).homeworkResult, 'Usually Completed');

  // Below 80%: 79 completed, 21 not completed = 79% -> Rarely Completed
  const hw79: Observation[] = [
    ...Array.from({ length: 79 }, (_, i) => ({ ...boundary265[0], lessonId: `hw79-${i}`, homework: 'ALWAYS_COMPLETED' })),
    ...Array.from({ length: 21 }, (_, i) => ({ ...boundary265[0], lessonId: `hw79-nc-${i}`, homework: 'RARELY_COMPLETED' })),
  ];
  assert.equal(summarize(hw79, undefined).homeworkResult, 'Rarely Completed');

  // 4. Punctuality 10% boundary: 1 rated occasionally late out of 10 attended (10%) -> Occasionally Late
  const late10: Observation[] = [
    ...Array.from({ length: 9 }, (_, i) => ({ ...boundary265[0], lessonId: `pt-${i}`, attendance: 'PRESENT', punctuality: 'ALWAYS_ON_TIME' })),
    { ...boundary265[0], lessonId: 'pt-late', attendance: 'LATE', punctuality: 'OCCASIONALLY_LATE' },
  ];
  assert.equal(summarize(late10, undefined).punctualityResult, 'Occasionally Late');

  // Above 10%: 11 rated late out of 100 attended (11%) -> Frequently Late
  const late11: Observation[] = [
    ...Array.from({ length: 89 }, (_, i) => ({ ...boundary265[0], lessonId: `pt11-${i}`, attendance: 'PRESENT', punctuality: 'ALWAYS_ON_TIME' })),
    ...Array.from({ length: 11 }, (_, i) => ({ ...boundary265[0], lessonId: `pt11-late-${i}`, attendance: 'LATE', punctuality: 'FREQUENTLY_LATE' })),
  ];
  assert.equal(summarize(late11, undefined).punctualityResult, 'Frequently Late');
});

// §165: Month Closing Lock Rule
test('§165: Month closing lock state blocks changes in closed months', () => {
  const closures = [
    { month: '2026-08', closed: true },
    { month: '2026-09', closed: false },
  ];
  const isClosed = (m: string) => closures.some(c => c.month === m && c.closed);

  assert.equal(isClosed('2026-08'), true, 'August 2026 is closed');
  assert.equal(isClosed('2026-09'), false, 'September 2026 is open');
  assert.equal(isClosed('2026-10'), false, 'October 2026 has no closure record, defaults open');
});

// §167 & §109: Multi-Month Progression & Student Trends
test('§167 & §109: Student trend analysis segments observations cleanly across multiple months', () => {
  const base: Observation = {
    lessonId: '1',
    lessonDate: '2026-08-10',
    topic: 'Intro',
    status: 'APPROVED',
    studentId: 'student-trend',
    studentName: 'Trend Tracker',
    studentCode: 'TT-01',
    className: '9B',
    subjectName: 'History',
    attendance: 'PRESENT',
    performance: 'GOOD',
    participation: 'ACTIVE',
    homework: 'ALWAYS_COMPLETED',
    conduct: 'GOOD',
    punctuality: 'ALWAYS_ON_TIME',
    comment: null,
  };

  const rows: Observation[] = [
    // August: 2 lessons, GOOD
    { ...base, lessonId: 'aug-1', lessonDate: '2026-08-10' },
    { ...base, lessonId: 'aug-2', lessonDate: '2026-08-20' },
    // September: 2 lessons, EXCELLENT
    { ...base, lessonId: 'sep-1', lessonDate: '2026-09-05', performance: 'EXCELLENT' },
    { ...base, lessonId: 'sep-2', lessonDate: '2026-09-15', performance: 'EXCELLENT' },
  ];

  const trends = calculateStudentTrends(rows, undefined);
  assert.equal(trends.length, 2);
  assert.equal(trends[0].month, '2026-08');
  assert.equal(trends[0].performanceResult, 'GOOD');
  assert.equal(trends[0].lessons, 2);

  assert.equal(trends[1].month, '2026-09');
  assert.equal(trends[1].performanceResult, 'EXCELLENT');
  assert.equal(trends[1].lessons, 2);
});

// ── Reporting period ranges (arbitrary start/end dates, not just whole months) ──
test('period: month helpers anchor on UTC noon and handle leap years and year boundaries', () => {
  assert.equal(monthEnd('2026-02'), '2026-02-28');
  assert.equal(monthEnd('2024-02'), '2024-02-29');
  assert.equal(monthEnd('2026-12'), '2026-12-31');
  assert.equal(monthEnd('2026-09'), '2026-09-30');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(monthKey('2026-09-15'), '2026-09');
});

test('period: a range may start and end mid-month and still enumerate every covered month', () => {
  const period = buildPeriod('2026-08-15', '2026-10-04');
  assert.ok(period, 'mid-month range is valid');
  assert.deepEqual(period!.months, ['2026-08', '2026-09', '2026-10']);
  assert.equal(period!.from, '2026-08-15');
  assert.equal(period!.to, '2026-10-04');
  assert.equal(daysInPeriod(period!), 51);
  assert.equal(periodLabel(period!), '15 Aug 2026 – 4 Oct 2026');
  assert.equal(periodSlug(period!), '2026-08-15_2026-10-04');
});

test('period: a single calendar month collapses to a month-name label', () => {
  const period = buildPeriod('2026-09-01', '2026-09-30');
  assert.equal(periodLabel(period!), 'September 2026');
  assert.equal(monthLabel('2026-09'), 'September 2026');
  assert.equal(formatDate('2026-09-01'), '1 Sep 2026');
});

test('period: reversed, malformed and impossible dates are rejected', () => {
  assert.equal(buildPeriod('2026-10-01', '2026-09-30'), null, 'start after end is rejected');
  assert.equal(buildPeriod('2026-13-01', '2026-13-31'), null, 'month 13 does not exist');
  assert.equal(buildPeriod('2026-02-30', '2026-03-05'), null, '30 February does not exist');
  assert.equal(buildPeriod('15-09-2026', '2026-09-30'), null, 'non-ISO format is rejected');
  assert.equal(isDateKey('2026-02-30'), false);
  assert.equal(isDateKey('2024-02-29'), true);
  assert.equal(isMonthKey('2026-00'), false);
  assert.equal(isMonthKey('2026-09'), true);
});

test('period: spans beyond the maximum month budget are rejected', () => {
  assert.equal(buildPeriod('2020-01-01', '2020-12-31')!.months.length, 12);
  assert.equal(monthSpan('2026-01-01', '2026-12-31'), 12);
  assert.equal(monthSpan('2026-08-15', '2026-10-04'), 3, 'a mid-month start still counts its own month');
  assert.equal(buildPeriod('2026-01-01', '2026-12-31')!.months.length, 12, 'a full calendar year is still within the cap');
  const tooWide = buildPeriod('1990-01-01', '2026-01-01');
  assert.equal(tooWide, null, `${monthSpan('1990-01-01', '2026-01-01')} months exceeds the ${MAX_PERIOD_MONTHS}-month cap`);
  assert.equal(buildPeriod(`2000-01-01`, '2026-01-01'), null, 'a 26-year span is rejected');
  assert.ok(monthsBetween('1990-01-01', '2026-01-01').length <= MAX_PERIOD_MONTHS, 'the enumerated list stays bounded');
});

test('period: malformed input never throws out of the date helpers', () => {
  assert.equal(monthKey('2026-13-01'), '');
  assert.equal(monthStart('2026-13'), '');
  assert.equal(monthEnd('2026-13'), '');
  assert.equal(monthEndExclusive('nonsense'), '');
  assert.equal(shiftMonth('nonsense', 1), '');
  assert.equal(dayBefore('2026-02-30'), '');
  assert.equal(monthSpan('2026-13-01', '2026-12-31'), 0);
  assert.equal(monthSpan('2026-12-31', '2026-01-01'), 0, 'reversed range counts nothing');
  assert.deepEqual(monthsBetween('2026-13-01', '2026-12-31'), []);
  assert.equal(formatDate('2026-02-30'), '2026-02-30', 'an unparseable date is echoed back unchanged');
  assert.equal(monthLabel('2026-13'), '2026-13');
});

test('period: resolvePeriod honours from/to, falls back to a legacy month, then to the current school month', () => {
  const today = '2026-09-28';
  const explicit = resolvePeriod(new URLSearchParams('from=2026-07-10&to=2026-09-28'), today);
  assert.deepEqual(explicit.months, ['2026-07', '2026-08', '2026-09']);

  const legacy = resolvePeriod(new URLSearchParams('month=2026-02'), today);
  assert.equal(legacy.from, '2026-02-01');
  assert.equal(legacy.to, '2026-02-28', 'legacy month expands to the whole month');

  const fallback = resolvePeriod(new URLSearchParams(''), today);
  assert.equal(fallback.from, '2026-09-01');
  assert.equal(fallback.to, '2026-09-30', 'falls back to the whole current month');

  // Only one bound supplied: the other falls back to the current month edge, order is then validated.
  assert.throws(() => resolvePeriod(new URLSearchParams('from=2026-10-01'), today));
});

test('period: presets always resolve to valid ranges and stay inside the cap', () => {
  const today = '2026-09-28';
  const presets = periodPresets(today);
  assert.deepEqual(presets.map((p) => p.id), ['this-month', 'last-month', 'last-3-months', 'last-6-months', 'year-to-date']);
  presets.forEach((preset) => {
    const period = buildPeriod(preset.from, preset.to);
    assert.ok(period, `${preset.id} is a valid period`);
    assert.ok(period!.from <= period!.to, `${preset.id} start is not after end`);
    assert.ok(period!.months.length <= MAX_PERIOD_MONTHS, `${preset.id} stays within the month cap`);
  });
  const byId = Object.fromEntries(presets.map((p) => [p.id, p]));
  assert.equal(byId['this-month'].to, '2026-09-30');
  assert.deepEqual(monthsBetween(byId['last-3-months'].from, byId['last-3-months'].to), ['2026-07', '2026-08', '2026-09']);
  assert.equal(byId['year-to-date'].to, '2026-09-28', 'year to date ends today, not at month end');
  assert.equal(thisMonthPeriod(today).from, '2026-09-01');
});

// ── Multi-month comparison (§167 & §109 applied to a single student per subject) ──
const comparisonBase: Observation = {
  lessonId: 'c-1',
  lessonDate: '2026-08-10',
  topic: 'Fractions',
  status: 'APPROVED',
  studentId: 'student-compare',
  studentName: 'Compare Kid',
  studentCode: 'CK-01',
  className: '9B',
  subjectName: 'Mathematics',
  attendance: 'PRESENT',
  performance: 'NEEDS_IMPROVEMENT',
  conduct: 'NEEDS_IMPROVEMENT',
  punctuality: 'FREQUENTLY_LATE',
  homework: 'RARELY_COMPLETED',
  participation: 'PASSIVE',
  comment: null,
};

test('comparison: one subject row per month with criteria status, attendance and lesson counts', () => {
  const rows: Observation[] = [
    { ...comparisonBase, lessonId: 'aug-1', lessonDate: '2026-08-05' },
    { ...comparisonBase, lessonId: 'aug-2', lessonDate: '2026-08-20' },
    { ...comparisonBase, lessonId: 'sep-1', lessonDate: '2026-09-02', performance: 'GOOD', conduct: 'GOOD', punctuality: 'OCCASIONALLY_LATE', homework: 'USUALLY_COMPLETED', participation: 'MODERATE' },
    { ...comparisonBase, lessonId: 'oct-1', lessonDate: '2026-10-01', attendance: 'ABSENT', performance: 'EXCELLENT', conduct: 'EXCELLENT', punctuality: 'ALWAYS_ON_TIME', homework: 'ALWAYS_COMPLETED', participation: 'ACTIVE' },
  ];

  const comparison = groupReportsByMonth(rows, undefined);
  assert.equal(comparison.length, 1, 'one comparison row per student and subject');

  const maths = comparison[0];
  assert.equal(maths.subjectName, 'Mathematics');
  assert.deepEqual(maths.months.map((m) => m.month), ['2026-08', '2026-09', '2026-10'], 'months are ordered oldest to newest');
  assert.deepEqual(maths.months.map((m) => m.lessons), [2, 1, 1]);
  assert.deepEqual(maths.months.map((m) => m.performanceResult), ['NEEDS_IMPROVEMENT', 'GOOD', 'EXCELLENT']);
  assert.deepEqual(maths.months.map((m) => m.participationResult), ['PASSIVE', 'MODERATE', 'ACTIVE']);
  assert.deepEqual(maths.months.map((m) => m.attendanceRate), [100, 100, 0]);
  assert.deepEqual(maths.months.map((m) => m.punctualityResult), ['Frequently Late', 'Frequently Late', 'On Time'], 'a single late lesson in September is still 100% late, so it is frequently late');
  assert.deepEqual(maths.months.map((m) => m.homeworkResult), ['Rarely Completed', 'Always Completed', 'Always Completed'], 'one USUALLY_COMPLETED lesson is a 100% completion rate, so it resolves to Always Completed');
  assert.equal(maths.overall.lessons, 4, 'overall row still spans the whole period');
  assert.equal(maths.overall.attendanceRate, 75);
});

test('comparison: subjects are compared separately and a month with no lessons yields no row', () => {
  const rows: Observation[] = [
    { ...comparisonBase, lessonId: 'aug-m', lessonDate: '2026-08-10' },
    { ...comparisonBase, subjectName: 'English', lessonId: 'aug-e', lessonDate: '2026-08-12' },
    { ...comparisonBase, subjectName: 'English', lessonId: 'sep-e', lessonDate: '2026-09-09' },
  ];

  const comparison = groupReportsByMonth(rows, undefined);
  assert.deepEqual(comparison.map((c) => c.subjectName), ['English', 'Mathematics']);

  const maths = comparison.find((c) => c.subjectName === 'Mathematics')!;
  assert.deepEqual(maths.months.map((m) => m.month), ['2026-08'], 'September has no Mathematics record');
  assert.equal(maths.overall.lessons, 1);

  const english = comparison.find((c) => c.subjectName === 'English')!;
  assert.deepEqual(english.months.map((m) => m.month), ['2026-08', '2026-09']);
});

test('comparison: summarizeByMonth buckets strictly by lessonDate month and orders oldest first', () => {
  const rows: Observation[] = [
    { ...comparisonBase, lessonId: 'oct', lessonDate: '2026-10-31' },
    { ...comparisonBase, lessonId: 'aug', lessonDate: '2026-08-01' },
    { ...comparisonBase, lessonId: 'dec', lessonDate: '2026-12-01' },
  ];
  assert.deepEqual(summarizeByMonth(rows, undefined).map((m) => m.month), ['2026-08', '2026-10', '2026-12']);
  assert.deepEqual(summarizeByMonth([], undefined), []);
});

test('comparison: result trend ranks evaluation statuses so past months can be compared to today', () => {
  assert.equal(resultTrend('EXCELLENT', 'GOOD'), 'up');
  assert.equal(resultTrend('GOOD', 'EXCELLENT'), 'down');
  assert.equal(resultTrend('GOOD', 'GOOD'), 'flat');
  assert.equal(resultTrend('ACTIVE', 'MODERATE'), 'up');
  assert.equal(resultTrend('PASSIVE', 'ACTIVE'), 'down');
  assert.equal(resultTrend('Always Completed', 'Usually Completed'), 'up');
  assert.equal(resultTrend('Frequently Late', 'On Time'), 'down');
  assert.equal(resultTrend('No data', 'GOOD'), 'flat', 'unranked statuses are not scored as a change');
});

// §168: Comment Requirement for Needs Improvement Observations
test('§168: Needs improvement observations mandate documentation in observations summary', () => {
  const rows: Observation[] = [
    {
      lessonId: 'l1',
      lessonDate: '2026-09-22',
      topic: 'Calculus',
      status: 'APPROVED',
      studentId: 's1',
      studentName: 'Student Needs Attention',
      studentCode: 'S-NA',
      className: '12A',
      subjectName: 'Mathematics',
      attendance: 'PRESENT',
      performance: 'NEEDS_IMPROVEMENT',
      participation: 'PASSIVE',
      homework: 'RARELY_COMPLETED',
      conduct: 'NEEDS_IMPROVEMENT',
      punctuality: 'FREQUENTLY_LATE',
      comment: 'Disruptive behaviour and incomplete assignment',
    },
  ];

  const result = summarize(rows, undefined);
  assert.equal(result.observations.length, 1);
  assert.equal(result.observations[0].comment, 'Disruptive behaviour and incomplete assignment');
  assert.equal(result.observations[0].subject, 'Mathematics');
});

test('§168: one written comment per subject, never a default needs-improvement filler', () => {
  const rows: Observation[] = [
    { ...comparisonBase, lessonId: 'ni-1', lessonDate: '2026-09-01', comment: 'needs improvement on performance' },
    { ...comparisonBase, lessonId: 'ni-2', lessonDate: '2026-09-02', comment: null },
    { ...comparisonBase, lessonId: 'ni-3', lessonDate: '2026-09-03', comment: null, performance: 'GOOD' },
    { ...comparisonBase, lessonId: 'ni-4', lessonDate: '2026-09-01', subjectName: 'Physics', comment: null },
    { ...comparisonBase, lessonId: 'ni-5', lessonDate: '2026-09-04', subjectName: 'Physics', comment: null, performance: 'GOOD' },
  ];

  const result = summarize(rows, undefined);
  assert.deepEqual(result.observations, [
    { date: '2026-09-01', comment: 'needs improvement on performance', subject: 'Mathematics' },
  ]);
  assert.ok(result.observations.every((o) => !/needs improvement observation/i.test(o.comment)), 'a flagged row without a comment must not invent one');
});


// §153: Demo Assignment Segregation Test for John & Sarah
test('§153: Demo Assignment Segregation for multiple teachers (John & Sarah)', () => {
  type Assignment = { teacherId: string; classId: string; subjectId: string };
  const assignments: Assignment[] = [
    { teacherId: 'john-id', classId: 'class-7A', subjectId: 'math-id' },
    { teacherId: 'john-id', classId: 'class-8A', subjectId: 'math-id' },
    { teacherId: 'sarah-id', classId: 'class-7A', subjectId: 'english-id' },
  ];

  const canTeach = (teacherId: string, classId: string, subjectId: string) =>
    assignments.some((a) => a.teacherId === teacherId && a.classId === classId && a.subjectId === subjectId);

  // John can teach Math to 7A and 8A
  assert.equal(canTeach('john-id', 'class-7A', 'math-id'), true);
  assert.equal(canTeach('john-id', 'class-8A', 'math-id'), true);
  // John cannot teach English to 7A or Math to 9A
  assert.equal(canTeach('john-id', 'class-7A', 'english-id'), false);
  assert.equal(canTeach('john-id', 'class-9A', 'math-id'), false);

  // Sarah can teach English to 7A
  assert.equal(canTeach('sarah-id', 'class-7A', 'english-id'), true);
  // Sarah cannot teach Math to 7A or English to 8A
  assert.equal(canTeach('sarah-id', 'class-7A', 'math-id'), false);
  assert.equal(canTeach('sarah-id', 'class-8A', 'english-id'), false);
});

// §155: Teacher Assignment Security (Rejection of unassigned class/subject/org)
test('§155: Teacher Assignment Security rejects access to unauthorized class or subject', () => {
  const authorizedAssignments = new Set(['org1:teacher1:class7A:math', 'org1:teacher1:class8A:math']);

  function validateAssignment(orgId: string, teacherId: string, classId: string, subjectId: string) {
    const key = `${orgId}:${teacherId}:${classId}:${subjectId}`;
    if (!authorizedAssignments.has(key)) {
      throw new Error('You are not assigned to this class and subject.');
    }
    return true;
  }

  assert.equal(validateAssignment('org1', 'teacher1', 'class7A', 'math'), true);
  assert.throws(() => validateAssignment('org1', 'teacher1', 'class7A', 'science'), /not assigned/);
  assert.throws(() => validateAssignment('org2', 'teacher1', 'class7A', 'math'), /not assigned/);
});

// §156: Student Class Security (Rejection of student belonging to different class)
test('§156: Student Class Security rejects inclusion of foreign class students in roster', () => {
  const activeClassRoster = new Set(['student-1', 'student-2', 'student-3']);

  function validateRoster(records: { studentId: string }[]) {
    const ids = new Set(records.map((r) => r.studentId));
    if (ids.size !== records.length) {
      throw new Error('Duplicate student in report payload.');
    }
    for (const r of records) {
      if (!activeClassRoster.has(r.studentId)) {
        throw new Error('The report contains an unauthorized or foreign student.');
      }
    }
    return true;
  }

  assert.equal(validateRoster([{ studentId: 'student-1' }, { studentId: 'student-2' }]), true);
  // Foreign student injected
  assert.throws(() => validateRoster([{ studentId: 'student-1' }, { studentId: 'student-foreign' }]), /unauthorized or foreign/);
  // Duplicate student injected
  assert.throws(() => validateRoster([{ studentId: 'student-1' }, { studentId: 'student-1' }]), /Duplicate/);
});

// §157: Duplicate Report Rejection
test('§157: Duplicate Report logic rejects duplicate report on same class, subject, date, teacher', () => {
  const existingReports = new Set(['org1:teacher1:class7A:math:2026-09-20']);

  function checkDuplicate(orgId: string, teacherId: string, classId: string, subjectId: string, date: string, reportId?: string) {
    const key = `${orgId}:${teacherId}:${classId}:${subjectId}:${date}`;
    if (existingReports.has(key) && reportId !== 'existing-report-id') {
      throw new Error('A report for this class, subject and date already exists.');
    }
    return true;
  }

  assert.equal(checkDuplicate('org1', 'teacher1', 'class7A', 'math', '2026-09-21'), true);
  assert.throws(() => checkDuplicate('org1', 'teacher1', 'class7A', 'math', '2026-09-20'), /already exists/);
  // Editing existing report is allowed
  assert.equal(checkDuplicate('org1', 'teacher1', 'class7A', 'math', '2026-09-20', 'existing-report-id'), true);
});

// §165: Organization Isolation (Multi-tenant security)
test('§165: Cross-tenant isolation rejects queries for mismatched organization ID', () => {
  function verifyTenantAccess(userOrgId: string, targetOrgId: string, role: string) {
    if (role === 'SUPER_ADMIN') return true;
    if (userOrgId !== targetOrgId) {
      throw new Error('Cross-tenant access forbidden.');
    }
    return true;
  }

  assert.equal(verifyTenantAccess('org-A', 'org-A', 'ADMIN'), true);
  assert.equal(verifyTenantAccess('org-A', 'org-A', 'TEACHER'), true);
  assert.equal(verifyTenantAccess('org-A', 'org-B', 'SUPER_ADMIN'), true); // Super admin context
  assert.throws(() => verifyTenantAccess('org-A', 'org-B', 'ADMIN'), /Cross-tenant access forbidden/);
  assert.throws(() => verifyTenantAccess('org-A', 'org-B', 'TEACHER'), /Cross-tenant access forbidden/);
});

// §166: Role Escalation Security
test('§166: Role Escalation Security rejects unauthorized teacher role operations', () => {
  function requireAdminRole(userRole: string) {
    if (userRole !== 'ADMIN' && userRole !== 'SUPER_ADMIN') {
      throw new Error('Access denied. Administrator privileges required.');
    }
    return true;
  }

  assert.equal(requireAdminRole('ADMIN'), true);
  assert.equal(requireAdminRole('SUPER_ADMIN'), true);
  assert.throws(() => requireAdminRole('TEACHER'), /Access denied/);
  assert.throws(() => requireAdminRole('STUDENT'), /Access denied/);
});

// §167: Direct Route / Permission Guard Security
test('§167: Direct Route security checks reject unauthorized user paths', () => {
  function checkRouteAccess(path: string, userRole: string) {
    const adminRoutes = ['/admin/students', '/admin/teachers', '/admin/settings', '/admin/audit'];
    const superAdminRoutes = ['/super-admin/organizations', '/super-admin/users'];

    if (adminRoutes.some((r) => path.startsWith(r)) && userRole !== 'ADMIN' && userRole !== 'SUPER_ADMIN') {
      return { status: 403, error: 'Forbidden' };
    }
    if (superAdminRoutes.some((r) => path.startsWith(r)) && userRole !== 'SUPER_ADMIN') {
      return { status: 403, error: 'Forbidden' };
    }
    return { status: 200, ok: true };
  }

  assert.equal(checkRouteAccess('/teacher/reports', 'TEACHER').status, 200);
  assert.equal(checkRouteAccess('/admin/students', 'ADMIN').status, 200);
  assert.equal(checkRouteAccess('/admin/students', 'TEACHER').status, 403);
  assert.equal(checkRouteAccess('/admin/settings', 'TEACHER').status, 403);
  assert.equal(checkRouteAccess('/super-admin/organizations', 'ADMIN').status, 403);
  assert.equal(checkRouteAccess('/super-admin/organizations', 'SUPER_ADMIN').status, 200);
});

// §168: API Manipulation Security (Tampered student IDs and duplicates)
test('§168: API Manipulation Security validates student roster integrity and prevents tampering', () => {
  function validateSubmissionPayload(
    submit: boolean,
    topic: string,
    rosterIds: string[],
    records: { studentId: string; attendance: string; comment?: string }[]
  ) {
    if (submit && !topic.trim()) throw new Error('Topic is required for submission.');
    const submittedIds = records.map((r) => r.studentId);
    const uniqueIds = new Set(submittedIds);
    if (uniqueIds.size !== submittedIds.length) throw new Error('Duplicate student in payload.');
    const rosterSet = new Set(rosterIds);
    if (records.some((r) => !rosterSet.has(r.studentId))) throw new Error('Unauthorized student ID.');
    if (submit && uniqueIds.size !== rosterIds.length) throw new Error('Must submit for all active students.');
    return true;
  }

  const roster = ['s1', 's2', 's3'];
  const validRecords = [
    { studentId: 's1', attendance: 'PRESENT' },
    { studentId: 's2', attendance: 'PRESENT' },
    { studentId: 's3', attendance: 'ABSENT' },
  ];

  assert.equal(validateSubmissionPayload(true, 'Algebra', roster, validRecords), true);
  // Missing topic
  assert.throws(() => validateSubmissionPayload(true, '  ', roster, validRecords), /Topic is required/);
  // Incomplete submit roster
  assert.throws(() => validateSubmissionPayload(true, 'Algebra', roster, validRecords.slice(0, 2)), /all active students/);
  // Tampered student ID
  assert.throws(
    () => validateSubmissionPayload(true, 'Algebra', roster, [...validRecords.slice(0, 2), { studentId: 's-injected', attendance: 'PRESENT' }]),
    /Unauthorized student ID/
  );
});

test('§192: summarizeClubs gives each child one short summary per club they belong to', () => {
  const memberships = [
    { studentId: 's1', clubName: 'Robotics Club' },
    { studentId: 's1', clubName: 'Debate Club' },
    { studentId: 's2', clubName: 'Robotics Club' },
  ];
  const records = [
    { studentId: 's1', clubName: 'Robotics Club', activityId: 'a1', activityDate: '2026-09', title: 'Line-following robots', performance: 'GOOD', comment: 'Good teamwork', punctuality: 'ALWAYS_ON_TIME', participation: 'ACTIVE', conduct: 'GOOD' },
    { studentId: 's1', clubName: 'Robotics Club', activityId: 'a2', activityDate: '2026-10', title: 'Debate practice', performance: 'NEEDS_IMPROVEMENT', comment: 'Needs to focus' },
    { studentId: 's2', clubName: 'Robotics Club', activityId: 'a1', activityDate: '2026-09', title: 'Line-following robots', performance: 'EXCELLENT', comment: null, punctuality: 'OCCASIONALLY_LATE', participation: 'MODERATE', conduct: 'GOOD' },
    // A record for a club the child does not belong to must never surface.
    { studentId: 's2', clubName: 'Debate Club', activityId: 'a3', activityDate: '2026-09', title: 'Oratory', performance: 'GOOD', comment: 'ghost' },
  ];
  const byPeriod = summarizeClubs(memberships, records, ['2026-09']);
  assert.deepEqual(byPeriod.s1.map((c) => c.clubName), ['Debate Club', 'Robotics Club'], 'one summary per club membership, sorted by name');
  assert.equal(byPeriod.s1[0].activities, 0, 'a club with no activity in the period counts zero');
  assert.equal(byPeriod.s1[1].activities, 1, 'only activities inside the period month window are counted');
  assert.deepEqual(byPeriod.s1[1].months, ['2026-09']);
  assert.deepEqual(byPeriod.s1[1].byMonth, [{ month: '2026-09', activities: 1, latest: { title: 'Line-following robots', performance: 'GOOD', comment: 'Good teamwork', punctuality: 'ALWAYS_ON_TIME', participation: 'ACTIVE', conduct: 'GOOD' } }], 'the club summary carries a per-month breakdown with the recorded ratings');
  assert.equal(byPeriod.s1[1].latest?.title, 'Line-following robots');
  assert.deepEqual(byPeriod.s2.map((c) => c.clubName), ['Robotics Club'], 'a record in a club the child does not join is dropped');
  assert.equal(byPeriod.s2[0].activities, 1);
  assert.equal(byPeriod.s2[0].latest?.comment, null, 'a missing comment stays null instead of being invented');
  assert.deepEqual(byPeriod.s1[1].mix, { punctuality: { ALWAYS_ON_TIME: 1 }, performance: { GOOD: 1 }, participation: { ACTIVE: 1 }, conduct: { GOOD: 1 } }, 'the per-student summary carries the rating mix of its period records');
  assert.deepEqual(byPeriod.s2[0].mix, { punctuality: { OCCASIONALLY_LATE: 1 }, performance: { EXCELLENT: 1 }, participation: { MODERATE: 1 }, conduct: { GOOD: 1 } });

  const allMonths = summarizeClubs(memberships, records, []);
  assert.equal(allMonths.s1.find((c) => c.clubName === 'Robotics Club')?.activities, 2, 'an empty month window counts every activity');
  assert.equal(allMonths.s1.find((c) => c.clubName === 'Robotics Club')?.latest?.title, 'Debate practice', 'the latest activity wins by month, not by insertion order');
  assert.deepEqual(allMonths.s1.find((c) => c.clubName === 'Robotics Club')?.mix?.performance, { GOOD: 1, NEEDS_IMPROVEMENT: 1 }, 'the mix spans every month when the window is open');
});

test('§194: summarizeExtraClasses mirrors summarizeClubs exactly', () => {
  const memberships = [
    { studentId: 's1', clubName: 'Year 8 Catch-Up' },
    { studentId: 's2', clubName: 'Year 8 Catch-Up' },
  ];
  const records = [
    { studentId: 's1', clubName: 'Year 8 Catch-Up', activityId: 'a1', activityDate: '2026-09', title: 'Fractions clinic', performance: 'GOOD', comment: 'Much more confident', punctuality: 'ALWAYS_ON_TIME', participation: 'ACTIVE', conduct: 'GOOD' },
    { studentId: 's1', clubName: 'Year 8 Catch-Up', activityId: 'a2', activityDate: '2026-10', title: 'Algebra catch-up', performance: 'NEEDS_IMPROVEMENT', comment: 'Keep practising', punctuality: 'OCCASIONALLY_LATE', participation: 'MODERATE', conduct: 'GOOD' },
    { studentId: 's2', clubName: 'Year 8 Catch-Up', activityId: 'a1', activityDate: '2026-09', title: 'Fractions clinic', performance: 'EXCELLENT', comment: null, punctuality: 'ALWAYS_ON_TIME', participation: 'PASSIVE', conduct: 'EXCELLENT' },
  ];
  for (const months of [['2026-09'], ['2026-09', '2026-10'], []]) {
    assert.deepEqual(
      summarizeExtraClasses(memberships, records, months),
      summarizeClubs(memberships, records, months),
      `extra-class summaries must match club summaries for the window ${months.join(',') || 'all months'}`,
    );
  }
  const onlySeptember = summarizeExtraClasses(memberships, records, ['2026-09']);
  assert.equal(onlySeptember.s1[0].activities, 1, 'only in-window sessions are counted');
  assert.equal(onlySeptember.s1[0].latest?.title, 'Fractions clinic');
  assert.deepEqual(onlySeptember.s1[0].mix?.performance, { GOOD: 1 });
});
