import fs from 'fs';
import { db } from '../src/db';
import { extraClasses, extraClassTeachers, extraClassMembers, extraClassActivities, extraClassActivityRecords } from '../src/db/schema';
import { inArray } from 'drizzle-orm';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN = { identity: process.env.ADMIN_USER || 'schooladmin', password: process.env.ADMIN_PASS || 'LocalAdmin!2026' };
const LOCAL_TEACHER = { identity: process.env.TEACHER_USER || 'class.teacher', password: process.env.TEACHER_PASS || 'school123' };

let cookie = '';
const createdIds: string[] = [];
const checks: string[] = [];

function check(label: string, ok: boolean, detail?: unknown) {
  checks.push(`${ok ? 'PASS' : 'FAIL'} ${label}${ok ? '' : ` :: ${JSON.stringify(detail)}`}`);
}

async function call(pathname: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...((init.headers as Record<string, string>) || {}) },
    redirect: 'manual',
  });
  const setCookies = res.headers.getSetCookie?.() || [];
  for (const c of setCookies) if (c.startsWith('school_session=')) cookie = c.split(';')[0];
  const body = await res.json().catch(() => null);
  return { status: res.status, body: body as any };
}

async function login(who: { identity: string; password: string }) {
  cookie = '';
  const r = await call('/api/auth', { method: 'POST', body: JSON.stringify({ action: 'login', ...who }) });
  if (r.status !== 200) throw new Error(`login failed for ${who.identity}: ${JSON.stringify(r.body)}`);
  return r.body;
}

async function action(name: string, data: unknown, extra: Record<string, unknown> = {}) {
  return call('/api/app', { method: 'POST', body: JSON.stringify({ action: name, data, ...extra }) });
}

/** Every create in this suite must hand back an id the cleanup can reach. */
function idOf(body: any, label: string): string {
  const id = body?.extraClass?.id as string | undefined;
  if (!id) throw new Error(`${label} did not return an id: ${JSON.stringify(body)}`);
  createdIds.push(id);
  return id;
}

const view = () => call('/api/app?view=extraClasses');
const membersOf = (body: any, id: string) => (body.members as any[]).filter((m) => m.extraClassId === id);
const teachersOf = (body: any, id: string) => (body.teachers as any[]).filter((t) => t.extraClassId === id);

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') { quoted = !quoted; continue; }
    if (ch === ',' && !quoted) { cells.push(cell); cell = ''; continue; }
    cell += ch;
  }
  cells.push(cell);
  return cells;
}

function importedTeacherCredentials(): { name: string; username: string; password: string }[] {
  const file = fs.readdirSync(process.cwd()).filter((f) => /^teacher-passwords-.*\.csv$/.test(f)).sort().pop();
  if (!file) return [];
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const ui = header.indexOf('username');
  const pi = header.indexOf('password');
  const ni = header.indexOf('name');
  if (ui === -1 || pi === -1) return [];
  return lines.slice(1).map((l) => {
    const cells = splitCsvLine(l);
    return { name: ni === -1 ? '' : (cells[ni] || '').trim(), username: (cells[ui] || '').trim(), password: (cells[pi] || '').trim() };
  }).filter((c) => c.username && c.password);
}

async function cleanup() {
  if (!createdIds.length) return;
  // Evaluation rows reference the groups, so clear them first (records before their activities).
  const activities = await db.select({ id: extraClassActivities.id }).from(extraClassActivities).where(inArray(extraClassActivities.extraClassId, createdIds));
  if (activities.length) {
    const activityIds = activities.map((r) => r.id);
    const records = await db.select({ id: extraClassActivityRecords.id }).from(extraClassActivityRecords).where(inArray(extraClassActivityRecords.extraClassActivityId, activityIds));
    if (records.length) await db.delete(extraClassActivityRecords).where(inArray(extraClassActivityRecords.id, records.map((r) => r.id)));
    await db.delete(extraClassActivities).where(inArray(extraClassActivities.id, activityIds));
  }
  const rows = await db.select({ id: extraClassMembers.id }).from(extraClassMembers).where(inArray(extraClassMembers.extraClassId, createdIds));
  if (rows.length) await db.delete(extraClassMembers).where(inArray(extraClassMembers.id, rows.map((r) => r.id)));
  const links = await db.select({ id: extraClassTeachers.id }).from(extraClassTeachers).where(inArray(extraClassTeachers.extraClassId, createdIds));
  if (links.length) await db.delete(extraClassTeachers).where(inArray(extraClassTeachers.id, links.map((r) => r.id)));
  await db.delete(extraClasses).where(inArray(extraClasses.id, createdIds));
}

async function main() {
  const adminRole = await login(ADMIN);
  check('admin login', adminRole.role === 'ADMIN', adminRole);

  const ref = await call('/api/app?view=reference');
  // The reference view exposes the school's timezone-aware date; fall back to UTC for a bare server.
  const today: string = ref.body.today || new Date().toISOString().slice(0, 10);
  // The seeded demo lessons live in September, so evaluate in that month to prove the session
  // rides along on a real report row instead of only on an empty current-month report.
  const seedMonth = '2026-09';
  const students: { id: string; classId?: string }[] = ref.body.students || [];
  const teachers: { id: string; name: string }[] = ref.body.teachers || [];
  const years: { id: string }[] = ref.body.years || [];
  check('admin reference data', students.length > 2 && teachers.length > 0, { students: students.length, teachers: teachers.length });

  const localTeacher = teachers.find((t) => t.name === 'Class Teacher') || teachers[0];
  const suffix = Date.now().toString(36);
  const groupName = `Catch-Up Class ${suffix}`;

  // 1. Admin creates a group with a teacher in charge and three students.
  const created = await action('createExtraClass', {
    name: groupName,
    description: 'After-school catch-up sessions',
    academicYearId: years[0]?.id || null,
    teacherIds: [localTeacher.id],
    studentIds: students.slice(0, 3).map((s) => s.id),
  });
  check('createExtraClass', created.status === 200 && !!created.body.extraClass?.id, created.body);
  const groupId = idOf(created.body, 'createExtraClass');

  let data = await view();
  check('admin sees the extra class', (data.body.extraClasses as any[]).some((c) => c.id === groupId), data.body.extraClasses);
  check('roster holds the 3 students', membersOf(data.body, groupId).length === 3, data.body.members);
  check('first assigned teacher is lead', teachersOf(data.body, groupId).some((t) => t.role === 'LEAD'), data.body.teachers);
  check('admin gets the teacher picker', (data.body.teacherOptions as any[]).length > 0, data.body.teacherOptions);
  const profile = await call(`/api/app?view=studentProfile&id=${students[0].id}`);
  check('student profile exposes the extra-class manage link target', profile.status === 200 && (profile.body.extraClasses as any[] || []).some((g) => g.id === groupId), profile.body.extraClasses);

  const dupe = await action('createExtraClass', { name: groupName });
  check('duplicate extra class name rejected', dupe.status >= 400, dupe.body);

  // 2. Replacing the roster through the edit form.
  const updated = await action('updateExtraClass', {
    id: groupId, name: `${groupName} v2`, description: 'Updated', academicYearId: years[0]?.id || null, active: true,
    teacherIds: [localTeacher.id], studentIds: students.slice(0, 2).map((s) => s.id),
  });
  check('updateExtraClass replaces roster and teachers', updated.status === 200, updated.body);
  data = await view();
  check('roster replaced to 2 students', membersOf(data.body, groupId).length === 2, data.body.members);
  check('teachers replaced to 1', teachersOf(data.body, groupId).length === 1, data.body.teachers);

  // 3. One group per child: joining a second group moves the child out of the first.
  const secondName = `Saturday Class ${suffix}`;
  const second = await action('createExtraClass', { name: secondName, teacherIds: [], studentIds: [students[1].id] });
  check('second group created', second.status === 200, second.body);
  const secondId = idOf(second.body, 'second createExtraClass');
  data = await view();
  check('child moved out of the first group', !membersOf(data.body, groupId).some((m) => m.studentId === students[1].id), membersOf(data.body, groupId));
  check('child now sits in the second group', membersOf(data.body, secondId).some((m) => m.studentId === students[1].id), membersOf(data.body, secondId));

  // 4. Admin archives a group: it stays visible to the admin as archived.
  const archived = await action('deleteEntity', undefined, { type: 'extraClass', id: groupId });
  check('archive extra class', archived.status === 200, archived.body);
  data = await view();
  const archivedGroup = (data.body.extraClasses as any[]).find((c) => c.id === groupId);
  check('archived group stays visible to the admin', !!archivedGroup && archivedGroup.active === false, archivedGroup);

  // 5. A fresh active group for the access checks below.
  const accessName = `Lab Group ${suffix}`;
  const accessStudentIds = students.slice(2, 3).map((s) => s.id);
  const access = await action('createExtraClass', { name: accessName, teacherIds: [localTeacher.id], studentIds: accessStudentIds });
  check('access group created', access.status === 200, access.body);
  const accessGroupId = idOf(access.body, 'access group createExtraClass');

  await login(LOCAL_TEACHER);
  data = await view();
  check('archived group hidden from the teacher', !(data.body.extraClasses as any[]).some((c) => c.id === groupId), data.body.extraClasses);
  check('group the teacher is not on stays hidden', !(data.body.extraClasses as any[]).some((c) => c.id === secondId), data.body.extraClasses);
  check('assigned teacher sees their group', (data.body.extraClasses as any[]).some((c) => c.id === accessGroupId), data.body.extraClasses);
  check('teacher gets no teacher picker', (data.body.teacherOptions as any[]).length === 0, data.body.teacherOptions);
  check('teacher sees the member roster', membersOf(data.body, accessGroupId).length === accessStudentIds.length, data.body.members);

  const teacherCreate = await action('createExtraClass', { name: `Teacher group ${suffix}` });
  check('teacher cannot create extra classes', teacherCreate.status === 403, teacherCreate.body);
  const teacherEdit = await action('updateExtraClass', { id: accessGroupId, name: 'Renamed by teacher', active: true });
  check('teacher cannot edit extra classes', teacherEdit.status === 403, teacherEdit.body);
  const teacherArchive = await action('deleteEntity', undefined, { type: 'extraClass', id: accessGroupId });
  check('teacher cannot archive extra classes', teacherArchive.status === 403, teacherArchive.body);

  // 6. An assigned teacher re-projects the roster of their own group.
  const newMembers = [accessStudentIds[0], students[0].id];
  const teacherMembers = await action('updateExtraClassMembers', { extraClassId: accessGroupId, studentIds: newMembers });
  check('assigned teacher can re-roster their group', teacherMembers.status === 200 && teacherMembers.body.count === 2, teacherMembers.body);
  data = await view();
  check('teacher roster change is saved', membersOf(data.body, accessGroupId).length === 2, data.body.members);

  const outsiderMembers = await action('updateExtraClassMembers', { extraClassId: secondId, studentIds: [students[0].id] });
  check('teacher cannot re-roster a group they are not on', outsiderMembers.status >= 400, outsiderMembers.body);

  // 7. An unassigned teacher sees nothing of these groups.
  const others = importedTeacherCredentials()
    .filter((c) => c.name !== localTeacher.name && c.username !== LOCAL_TEACHER.identity)
    .slice(0, 1);
  if (others.length) {
    await login({ identity: others[0].username, password: others[0].password });
    data = await view();
    check('unassigned teacher does not see the group', !(data.body.extraClasses as any[]).some((c) => c.id === accessGroupId), data.body.extraClasses);
    const strangerRoster = await action('updateExtraClassMembers', { extraClassId: accessGroupId, studentIds: [] });
    check('unassigned teacher cannot re-roster it', strangerRoster.status >= 400, strangerRoster.body);
  } else {
    check('unassigned teacher access check (skipped, no CSV credentials)', true);
  }

  await login(ADMIN);
  const archiveAccess = await action('deleteEntity', undefined, { type: 'extraClass', id: accessGroupId });
  check('admin archives the access group', archiveAccess.status === 200, archiveAccess.body);

  // Archiving cuts a teacher off from the group, roster edits included.
  await login(LOCAL_TEACHER);
  const archivedRoster = await action('updateExtraClassMembers', { extraClassId: accessGroupId, studentIds: [students[0].id] });
  check('teacher cannot re-roster an archived group', archivedRoster.status >= 400, archivedRoster.body);

  // 8. Evaluation works exactly like clubs: the teacher records a session, submits it, and only an
  // administrator can approve it — and the group then rides along on the child's report.
  await login(ADMIN);
  const evalName = `Evaluation Group ${suffix}`;
  const evalStudents = students.slice(0, 2);
  const evalStudentIds = evalStudents.map((s) => s.id);
  const evalCreate = await action('createExtraClass', { name: evalName, teacherIds: [localTeacher.id], studentIds: evalStudentIds });
  check('evaluation group created', evalCreate.status === 200, evalCreate.body);
  const evalGroupId = idOf(evalCreate.body, 'evaluation createExtraClass');

  await login(LOCAL_TEACHER);
  const emptySubmit = await action('submitExtraClassActivity', { id: '00000000-0000-0000-0000-000000000000' });
  check('unknown activity cannot be submitted', emptySubmit.status >= 400, emptySubmit.body);

  const draft = await action('saveExtraClassActivity', {
    extraClassId: evalGroupId,
    title: `Catch-up session ${suffix}`,
    activityDate: seedMonth,
    description: 'Worked through the week’s exercises',
    records: evalStudentIds.map((id, i) => ({
      studentId: id,
      punctuality: 'ALWAYS_ON_TIME',
      performance: i === 0 ? 'NEEDS_IMPROVEMENT' : 'GOOD',
      participation: 'ACTIVE',
      conduct: 'GOOD',
      comment: i === 0 ? '' : 'Steady progress',
    })),
  });
  check('teacher records an extra class session', draft.status === 200 && !!draft.body.id, draft.body);
  const activityId = draft.body.id as string;

  data = await view();
  const draftActivity = (data.body.activities as any[]).find((a) => a.id === activityId);
  check('draft session is visible with its records', draftActivity?.status === 'DRAFT' && (data.body.records as any[]).filter((r) => r.extraClassActivityId === activityId).length === 2, { draftActivity, records: data.body.records });

  const badSubmit = await action('submitExtraClassActivity', { id: activityId });
  check('submitting without the required comment is refused', badSubmit.status === 400, badSubmit.body);

  const fixed = await action('saveExtraClassActivity', {
    id: activityId,
    extraClassId: evalGroupId,
    title: `Catch-up session ${suffix}`,
    activityDate: seedMonth,
    description: 'Worked through the week’s exercises',
    records: evalStudentIds.map((id, i) => ({
      studentId: id,
      punctuality: 'ALWAYS_ON_TIME',
      performance: i === 0 ? 'NEEDS_IMPROVEMENT' : 'GOOD',
      participation: 'ACTIVE',
      conduct: 'GOOD',
      comment: i === 0 ? 'Needs to prepare materials next time' : 'Steady progress',
    })),
  });
  check('draft session can be edited', fixed.status === 200, fixed.body);
  const submitted = await action('submitExtraClassActivity', { id: activityId });
  check('teacher submits the session for review', submitted.status === 200 && submitted.body.status === 'SUBMITTED', submitted.body);

  const teacherReview = await action('reviewExtraClassActivity', { id: activityId, status: 'APPROVED' });
  check('teacher cannot review extra class sessions', teacherReview.status === 403, teacherReview.body);
  const teacherResubmit = await action('saveExtraClassActivity', { id: activityId, extraClassId: evalGroupId, title: `Catch-up session ${suffix}`, activityDate: seedMonth });
  check('teacher cannot edit a submitted session', teacherResubmit.status === 409, teacherResubmit.body);

  await login(ADMIN);
  const startReview = await action('reviewExtraClassActivity', { id: activityId, status: 'UNDER_REVIEW' });
  check('admin starts the review', startReview.status === 200 && startReview.body.status === 'UNDER_REVIEW', startReview.body);
  const approve = await action('reviewExtraClassActivity', { id: activityId, status: 'APPROVED' });
  check('admin approves the session', approve.status === 200 && approve.body.status === 'APPROVED', approve.body);

  await login(LOCAL_TEACHER);
  data = await view();
  const approvedActivity = (data.body.activities as any[]).find((a) => a.id === activityId);
  check('teacher sees the approved session', approvedActivity?.status === 'APPROVED', approvedActivity);
  check('approved session keeps its member records', (data.body.records as any[]).some((r) => r.extraClassActivityId === activityId && r.performance === 'NEEDS_IMPROVEMENT'), data.body.records);

  // The report payload carries the same structure for clubs and extra classes. Teachers need
  // class/subject scope for the monthly view, so read it with the administrator session.
  await login(ADMIN);
  const month = today.slice(0, 7);
  const lastDay = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const report = await call(`/api/app?view=monthly&from=${month}-01&to=${month}-${String(lastDay).padStart(2, '0')}`);
  check('monthly report carries an extraClasses map', report.status === 200 && typeof report.body.extraClasses === 'object', { status: report.status, keys: Object.keys(report.body || {}) });

  // A bare current-month report has no lesson rows. Read the seeded month with the eval students'
  // class filter so a real report row carries the group and its saved session.
  const seedClassId = evalStudents.find((s) => s.classId)?.classId;
  const seeded = await call(`/api/app?view=monthly&from=${seedMonth}-01&to=${seedMonth}-30${seedClassId ? `&classId=${seedClassId}` : ''}`);
  check('seeded-month report loads for the eval class', seeded.status === 200, { status: seeded.status, body: seeded.body });
  const covered = evalStudentIds.find((id) => (seeded.body.data as any[] || []).some((r) => r.studentId === id));
  check('an eval student is covered by the seeded report', !!covered, { covered, rows: (seeded.body.data as any[] || []).length });
  if (covered) {
    const summaries = (seeded.body.extraClasses as Record<string, any[]>)[covered] || [];
    check('report shows the extra class for a covered child', summaries.some((s) => s.clubName === evalName), summaries);
    check('covered child report carries the saved session', summaries.some((s) => s.activities === 1 && s.latest?.title === `Catch-up session ${suffix}`), summaries);
  }
}

main()
  .then(() => { console.log(checks.join('\n')); const failed = checks.filter((c) => c.startsWith('FAIL')); console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`); return failed.length ? 1 : 0; })
  .catch((e) => { console.error(checks.join('\n')); console.error(e); return 1; })
  .then(async (code) => { await cleanup(); process.exit(code as number); });
