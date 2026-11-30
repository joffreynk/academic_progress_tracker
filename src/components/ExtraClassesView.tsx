'use client';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, CheckCircle2, Edit3, Trash2, X, Search, Users, Clock3, Wand2, ClipboardList } from 'lucide-react';
import type { ModalConfig } from '@/components/Modal';
import { punctualityLabels, punctualityOptionsFor, performanceLevels, participationLevels, conductLevels } from '@/lib/monthly';
import { monthLabel } from '@/lib/period';

/** Extra class activities are recorded per month, exactly like club activities. */
const activityMonth = (value: string) => monthLabel(value.slice(0, 7));

/** Groups only: an extra class is a student group with the teachers attached to it. */
type ExtraClass = { id: string; name: string; description: string | null; academicYearId: string | null; active: boolean };
type GroupTeacherRow = { extraClassId: string; teacherId: string; role: string; teacherName: string; active: boolean };
type MemberRow = { extraClassId: string; studentId: string; studentName: string; studentCode: string; className: string | null };
type ActivityRow = {
  id: string; extraClassId: string; title: string; activityDate: string; description: string; status: string;
  submittedAt: string | null; reviewedAt: string | null; reviewComment: string | null; createdAt: string;
};
type ActivityRecordRow = {
  id: string; extraClassActivityId: string; studentId: string; studentName: string; studentCode: string;
  punctuality: string | null; performance: string | null; participation: string | null; conduct: string | null; comment: string | null;
};
type Payload = {
  extraClasses: ExtraClass[];
  teachers: GroupTeacherRow[];
  members: MemberRow[];
  activities: ActivityRow[];
  records: ActivityRecordRow[];
  /** Set when the server had to cap `records`; `recordsTotal` is how many rows really exist. */
  recordsTruncated?: boolean;
  recordsTotal?: number;
  teacherOptions: { id: string; name: string; active: boolean }[];
  /** Empty for an administrator (they already hold the full roster through `ref.students`). */
  studentOptions?: { id: string; studentId: string; fullName: string; classId: string; className: string | null }[];
  /** Every extra class holding a student this teacher can pick, including groups they are not on. */
  otherMemberships?: { studentId: string; extraClassId: string; extraClassName: string }[];
};

type GroupForm = { id?: string; name: string; description: string; academicYearId: string; active: boolean; teacherIds: string[]; studentIds: string[] };
type MemberRecord = { punctuality: string | null; performance: string | null; participation: string | null; conduct: string | null; comment: string };
type ActivityForm = { id?: string; extraClassId: string; title: string; activityDate: string; description: string; records: Record<string, MemberRecord> };

const LEVEL_OPTIONS: Record<'performance' | 'participation' | 'conduct', readonly string[]> = {
  performance: performanceLevels,
  participation: participationLevels,
  conduct: conductLevels,
};

const defaultRecord = (): MemberRecord => ({ punctuality: 'ALWAYS_ON_TIME', performance: 'GOOD', participation: 'ACTIVE', conduct: 'GOOD', comment: '' });

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft', SUBMITTED: 'Submitted', UNDER_REVIEW: 'Under review', APPROVED: 'Approved', RETURNED: 'Returned',
};

function StatusBadge({ status }: { status: string }) {
  return <span className={`badge badge-${status.toLowerCase().replace(/_/g, '-')}`}>{STATUS_LABEL[status] || status}</span>;
}

export default function ExtraClassesView({
  api, post, userRole, students, classes, years, teachers, today, setModalConfig, focusStudentId, onFocusHandled,
}: {
  api: (view: string, params?: Record<string, string>) => Promise<any>;
  post: (action: string, data: unknown, extra?: Record<string, unknown>) => Promise<any>;
  userRole: string;
  students: { id: string; studentId: string; fullName: string; classId: string; status: string }[];
  classes: { id: string; name: string }[];
  years: { id: string; name: string; active?: boolean }[];
  teachers: { id: string; name: string; active?: boolean }[];
  today: string;
  setModalConfig: (config: ModalConfig | null) => void;
  /** Set when the admin followed a "manage extra classes" link from a club card or student profile. */
  focusStudentId?: string | null;
  onFocusHandled?: () => void;
}) {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [groupForm, setGroupForm] = useState<GroupForm | null>(null);
  const [activityForm, setActivityForm] = useState<ActivityForm | null>(null);
  const [recordRows, setRecordRows] = useState<string | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [memberGroup, setMemberGroup] = useState<string | null>(null);
  const [memberDraft, setMemberDraft] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState('');

  const isAdmin = userRole === 'ADMIN';
  const classNameOf = (id: string) => classes.find((c) => c.id === id)?.name || '';

  const loadData = () => {
    setLoading(true);
    return api('extraClasses')
      .then((d: Payload) => {
        setData(d);
        setError(null);
        setNotice(d.recordsTruncated
          ? `Showing the first ${d.records.length} of ${d.recordsTotal ?? d.records.length} extra class activity records. Older records are not listed here.`
          : null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag for a fetch triggered on mount
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- extra classes load once when the page opens
  }, []);

  /* eslint-disable react-hooks/set-state-in-effect -- one-shot focus from a "manage extra classes" link */
  useEffect(() => {
    if (!focusStudentId || !data) return;
    const group = data.extraClasses.find((g) => data.members.some((m) => m.extraClassId === g.id && m.studentId === focusStudentId));
    if (group) {
      setExpanded(group.id);
      if (group.active) {
        setMemberSearch('');
        setMemberDraft(data.members.filter((m) => m.extraClassId === group.id).map((m) => m.studentId));
        setMemberGroup(group.id);
      } else {
        setNotice(`"${group.name}" is archived. Reopen it from the Edit form to change its members.`);
      }
    } else {
      setError('That student has no extra class you can manage. Pick a group and add them from its Edit form.');
    }
    onFocusHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a focus request is handled once, not on every refresh
  }, [focusStudentId, data]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const showToast = (message: string) => {
    setNotice(message);
    setTimeout(() => setNotice(null), 3500);
  };

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed.');
    }
  };

  const blankGroup = (): GroupForm => ({
    name: '', description: '', academicYearId: years.find((y) => y.active)?.id || years[0]?.id || '',
    active: true, teacherIds: [], studentIds: [],
  });

  const openEditGroup = (group: ExtraClass) => {
    if (!data) return;
    setStudentSearch('');
    setGroupForm({
      id: group.id,
      name: group.name,
      description: group.description || '',
      academicYearId: group.academicYearId || '',
      active: group.active,
      teacherIds: data.teachers.filter((t) => t.extraClassId === group.id).map((t) => t.teacherId),
      studentIds: data.members.filter((m) => m.extraClassId === group.id).map((m) => m.studentId),
    });
  };

  const saveGroup = () => run(async () => {
    if (!groupForm) return;
    const base = {
      name: groupForm.name.trim(),
      description: groupForm.description.trim() || null,
      academicYearId: groupForm.academicYearId || null,
      teacherIds: groupForm.teacherIds,
      studentIds: groupForm.studentIds,
    };
    await post(groupForm.id ? 'updateExtraClass' : 'createExtraClass', groupForm.id ? { ...base, id: groupForm.id, active: groupForm.active } : base);
    showToast(groupForm.id ? 'Extra class updated.' : 'Extra class created.');
    setGroupForm(null);
    await loadData();
  });

  const openMemberEditor = (group: ExtraClass) => {
    if (!data) return;
    setMemberSearch('');
    setMemberDraft(data.members.filter((m) => m.extraClassId === group.id).map((m) => m.studentId));
    setMemberGroup(group.id);
  };

  const saveMembers = (extraClassId: string) => run(async () => {
    await post('updateExtraClassMembers', { extraClassId, studentIds: memberDraft });
    showToast(`${memberDraft.length} student${memberDraft.length === 1 ? '' : 's'} saved.`);
    setMemberGroup(null);
    await loadData();
  });

  const openActivity = (extraClassId: string, activity?: ActivityRow) => {
    if (!data) return;
    const members = data.members.filter((m) => m.extraClassId === extraClassId);
    const existing = activity ? data.records.filter((r) => r.extraClassActivityId === activity.id) : [];
    const records: Record<string, MemberRecord> = {};
    members.forEach((m) => {
      const saved = existing.find((r) => r.studentId === m.studentId);
      records[m.studentId] = saved
        ? { punctuality: saved.punctuality, performance: saved.performance, participation: saved.participation, conduct: saved.conduct, comment: saved.comment || '' }
        : defaultRecord();
    });
    setActivityForm({
      ...(activity ? { id: activity.id, title: activity.title, activityDate: activity.activityDate.slice(0, 7), description: activity.description } : { title: '', activityDate: today.slice(0, 7), description: '' }),
      extraClassId,
      records,
    });
    setError(null);
  };

  const setCell = (studentId: string, patch: Partial<MemberRecord>) => {
    if (!activityForm) return;
    setActivityForm({ ...activityForm, records: { ...activityForm.records, [studentId]: { ...(activityForm.records[studentId] || defaultRecord()), ...patch } } });
  };

  const fillAllRecords = () => {
    if (!activityForm) return;
    const next: Record<string, MemberRecord> = { ...activityForm.records };
    Object.keys(next).forEach((id) => {
      // Normalise the four level fields only — comments and anything already typed must survive.
      next[id] = { ...next[id], punctuality: 'ALWAYS_ON_TIME', performance: 'GOOD', participation: 'ACTIVE', conduct: 'GOOD' };
    });
    setActivityForm({ ...activityForm, records: next });
  };

  const recordProblems = () => {
    if (!activityForm || !data) return [] as string[];
    const members = data.members.filter((m) => m.extraClassId === activityForm.extraClassId);
    const problems: string[] = [];
    members.forEach((m) => {
      const r = activityForm.records[m.studentId];
      if (!r) { problems.push(`row for ${m.studentName}`); return; }
      if (!r.punctuality) problems.push(`punctuality for ${m.studentName}`);
      if (!r.performance || !r.participation || !r.conduct) problems.push(`levels for ${m.studentName}`);
      else if ((r.performance === 'NEEDS_IMPROVEMENT' || r.conduct === 'NEEDS_IMPROVEMENT') && !r.comment.trim()) problems.push(`comment for ${m.studentName}`);
    });
    return problems;
  };

  const saveActivity = (andSubmit: boolean) => run(async () => {
    if (!activityForm) return;
    // Only rows for the group's current members are sent, so a member list that
    // changed while the form was open can never produce a rejected save.
    const members = data?.members.filter((m) => m.extraClassId === activityForm.extraClassId) || [];
    if (andSubmit) {
      const problems = recordProblems();
      if (problems.length) {
        setError(`Before submitting, complete: ${problems.slice(0, 6).join(', ')}${problems.length > 6 ? '…' : ''}.`);
        return;
      }
    }
    let saved: any;
    try {
      saved = await post('saveExtraClassActivity', {
        ...(activityForm.id ? { id: activityForm.id } : {}),
        extraClassId: activityForm.extraClassId,
        title: activityForm.title.trim(),
        activityDate: activityForm.activityDate,
        description: activityForm.description.trim(),
        ...(members.length
          ? { records: members.map((m) => ({ studentId: m.studentId, ...(activityForm.records[m.studentId] || defaultRecord()) })) }
          : {}),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      if (message.includes('does not belong to this extra class')) {
        await loadData();
        throw new Error('The extra class member list changed while this form was open. The rows have been refreshed — please review them and save again.');
      }
      if (message.includes('your own extra classes')) {
        await loadData();
        throw new Error('You are no longer assigned to this extra class. The list has been refreshed — open the group again if you still have access.');
      }
      throw e;
    }
    if (andSubmit && saved?.id) {
      await post('submitExtraClassActivity', { id: saved.id });
      showToast('Activity submitted for review.');
    } else {
      showToast(activityForm.id ? 'Activity updated.' : 'Activity saved as a draft.');
    }
    setActivityForm(null);
    await loadData();
  });

  const submitActivity = (activity: ActivityRow) => run(async () => {
    try {
      await post('submitExtraClassActivity', { id: activity.id });
    } catch (e) {
      if (e instanceof Error && e.message.includes('your own extra classes')) {
        await loadData();
        throw new Error('You are no longer assigned to this extra class. The list has been refreshed — open the group again if you still have access.');
      }
      throw e;
    }
    showToast('Activity submitted for review.');
    await loadData();
  });

  const reviewActivity = (activity: ActivityRow, status: 'UNDER_REVIEW' | 'APPROVED' | 'RETURNED' | 'SUBMITTED') => {
    const needsReason = status === 'RETURNED' || status === 'SUBMITTED';
    const apply = (reason?: string) => run(async () => {
      await post('reviewExtraClassActivity', { id: activity.id, status, ...(reason ? { comment: reason } : {}) });
      showToast(`Activity marked as ${STATUS_LABEL[status]?.toLowerCase() || status}.`);
      await loadData();
    });
    if (needsReason) {
      setModalConfig({
        type: 'reason',
        title: status === 'RETURNED' ? 'Return Activity for Revision' : 'Reopen Approved Activity',
        prompt: status === 'RETURNED' ? 'Tell the teacher what needs to be corrected:' : 'Reason for reopening this approved activity:',
        actionLabel: status === 'RETURNED' ? 'Return Activity' : 'Reopen Activity',
        onConfirm: (reason) => apply(reason),
      });
    } else {
      apply();
    }
  };

  const filteredMemberOptions = useMemo(() => {
    const options = data?.studentOptions || [];
    const term = memberSearch.trim().toLowerCase();
    if (!term) return options.slice(0, 500);
    return options
      .filter((s) => s.fullName.toLowerCase().includes(term) || s.studentId.toLowerCase().includes(term) || (s.className || '').toLowerCase().includes(term))
      .slice(0, 500);
  }, [data?.studentOptions, memberSearch]);

  const archiveGroup = (group: ExtraClass) => setModalConfig({
    type: 'confirm',
    title: 'Archive Extra Class',
    message: `Archive "${group.name}"? The group is hidden from the list and teachers lose access to it.`,
    confirmLabel: 'Archive Extra Class',
    isDanger: true,
    onConfirm: () => {
      run(async () => {
        await post('deleteEntity', undefined, { type: 'extraClass', id: group.id });
        showToast('Extra class archived.');
        await loadData();
      });
    },
  });

  const filteredStudents = useMemo(() => {
    const term = studentSearch.trim().toLowerCase();
    const active = students.filter((s) => s.status === 'ACTIVE');
    if (!term) return active.slice(0, 500);
    return active.filter((s) => s.fullName.toLowerCase().includes(term) || s.studentId.toLowerCase().includes(term)).slice(0, 500);
  }, [students, studentSearch]);

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const groupNameOf = (extraClassId: string) => data?.extraClasses.find((c) => c.id === extraClassId)?.name || 'another group';

  /** A child belongs to only one extra class: the first other group holding this student, if any.
      `otherMemberships` spans the whole school, so a teacher still gets the warning for a group
      they cannot see; `members` alone only covers their own groups. */
  const otherGroupOf = (studentId: string, exceptGroupId?: string | null): { extraClassId: string; extraClassName: string } | null => {
    const wider = data?.otherMemberships?.find((m) => m.studentId === studentId && m.extraClassId !== exceptGroupId);
    if (wider) return { extraClassId: wider.extraClassId, extraClassName: wider.extraClassName };
    const own = data?.members.find((m) => m.studentId === studentId && m.extraClassId !== exceptGroupId);
    return own ? { extraClassId: own.extraClassId, extraClassName: groupNameOf(own.extraClassId) } : null;
  };

  /** Checking a student who already belongs elsewhere asks for confirmation before moving them. */
  const toggleStudentOnce = (list: string[], studentId: string, studentName: string, exceptGroupId: string | null | undefined, apply: (next: string[]) => void) => {
    if (list.includes(studentId)) { apply(list.filter((x) => x !== studentId)); return; }
    const other = otherGroupOf(studentId, exceptGroupId);
    if (other) {
      const previous = other.extraClassName;
      setModalConfig({
        type: 'confirm',
        title: 'Move to Another Extra Class',
        message: `${studentName} already belongs to "${previous}". Each child can belong to only one extra class — saving will remove them from "${previous}" and keep them only in this group.`,
        confirmLabel: 'Move Group',
        onConfirm: () => apply([...list, studentId]),
      });
      return;
    }
    apply([...list, studentId]);
  };

  return (
    <div>
      <div className="panel list-toolbar">
        <div>
          <div className="eyebrow">EXTRA CLASSES</div>
          <h2>Extra Classes</h2>
          <p>Remedial, catch-up and enrichment groups: an administrator owns the group and its roster, the attached teachers run it and record each session for review (draft → submitted → approved or returned).</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {isAdmin && !groupForm && (
            <button className="btn primary" onClick={() => { setStudentSearch(''); setGroupForm(blankGroup()); }}>
              <Plus size={15} /> New Extra Class
            </button>
          )}
          <button className="btn outline" onClick={loadData} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'spinning' : ''} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="message error">{error}</div>}
      {notice && <div className="message success">{notice}</div>}

      {groupForm && (
        <div className="panel form-panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            <div>
              <h2>{groupForm.id ? 'Edit Extra Class' : 'New Extra Class'}</h2>
              <p>{groupForm.id ? 'Update the group details, teachers in charge and student members.' : 'Create a group and assign the teacher in charge plus the student members.'}</p>
            </div>
            <button className="icon-link" onClick={() => setGroupForm(null)} title="Close" aria-label="Close extra class form"><X size={18} /></button>
          </div>
          <div className="form-grid">
            <label>
              Extra class name
              <input value={groupForm.name} onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })} placeholder="Year 8 Catch-Up Maths" />
            </label>
            <label>
              Academic year
              <select value={groupForm.academicYearId} onChange={(e) => setGroupForm({ ...groupForm, academicYearId: e.target.value })}>
                <option value="">No specific year</option>
                {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
              </select>
            </label>
            <label style={{ gridColumn: '1 / -1' }}>
              Description
              <input value={groupForm.description} onChange={(e) => setGroupForm({ ...groupForm, description: e.target.value })} placeholder="Subject, meeting days, venue" />
            </label>
            {groupForm.id && (
              <label style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <input type="checkbox" style={{ width: 16, height: 16 }} checked={groupForm.active} onChange={(e) => setGroupForm({ ...groupForm, active: e.target.checked })} />
                <span style={{ fontSize: 12, fontWeight: 700 }}>Active group</span>
              </label>
            )}
          </div>

          <div className="divider" />
          <h3 style={{ fontSize: 13, marginBottom: 10 }}>Teachers in charge</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8, maxHeight: 180, overflowY: 'auto' }}>
            {teachers.map((t) => (
              <label key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, fontSize: 12 }}>
                <input
                  type="checkbox"
                  style={{ width: 16, height: 16 }}
                  checked={groupForm.teacherIds.includes(t.id)}
                  onChange={() => setGroupForm({ ...groupForm, teacherIds: toggle(groupForm.teacherIds, t.id) })}
                />
                <span>{t.name}{t.active === false ? ' (inactive)' : ''}</span>
              </label>
            ))}
            {!teachers.length && <p className="muted" style={{ fontSize: 12 }}>No teachers available.</p>}
          </div>

          <div className="divider" />
          <div className="panel-title" style={{ marginBottom: 10 }}>
            <div>
              <h2 style={{ fontSize: 14 }}>Student members</h2>
              <p>{groupForm.studentIds.length} selected</p>
            </div>
            <div className="search-box">
              <Search size={15} />
              <input value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="Search name or student ID" aria-label="Search extra class students by name or ID" />
            </div>
          </div>
          <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid #ebeff1', borderRadius: 9, padding: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 6 }}>
              {filteredStudents.map((s) => {
                const elsewhere = otherGroupOf(s.id, groupForm.id);
                return (
                <label key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, fontSize: 12, padding: '4px 6px' }}>
                  <input
                    type="checkbox"
                    style={{ width: 16, height: 16 }}
                    checked={groupForm.studentIds.includes(s.id)}
                    onChange={() => toggleStudentOnce(groupForm.studentIds, s.id, s.fullName, groupForm.id, (next) => setGroupForm({ ...groupForm, studentIds: next }))}
                  />
                  <span>{s.fullName} <span className="muted">· {classNameOf(s.classId)} · {s.studentId}{elsewhere ? ` · in ${elsewhere.extraClassName}` : ''}</span></span>
                </label>
                );
              })}
              {!filteredStudents.length && <p className="muted" style={{ fontSize: 12 }}>No students match that search.</p>}
            </div>
          </div>

          <div className="footer-actions" style={{ marginTop: 18, justifyContent: 'flex-end' }}>
            <button className="btn outline" onClick={() => setGroupForm(null)}>Cancel</button>
            <button className="btn primary" disabled={!groupForm.name.trim()} onClick={saveGroup}>
              <CheckCircle2 size={15} /> {groupForm.id ? 'Save Extra Class' : 'Create Extra Class'}
            </button>
          </div>
        </div>
      )}

      {activityForm && (() => {
        const members = data?.members.filter((m) => m.extraClassId === activityForm.extraClassId) || [];
        const problems = activityForm.title.trim().length < 2 ? [] : recordProblems();
        return (
        <div className="panel form-panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            <div>
              <h2>{activityForm.id ? 'Edit Activity' : 'Record Activity'}</h2>
              <p>One observation row per member: punctuality, performance, participation, conduct and a comment. Saved as a draft until submitted.</p>
            </div>
            <button className="icon-link" onClick={() => setActivityForm(null)} title="Close" aria-label="Close activity form"><X size={18} /></button>
          </div>
          <div className="form-grid">
            <label>
              Activity title
              <input value={activityForm.title} onChange={(e) => setActivityForm({ ...activityForm, title: e.target.value })} placeholder="Year 8 catch-up session" />
            </label>
            <label>
              Activity month
              <input type="month" value={activityForm.activityDate} onChange={(e) => setActivityForm({ ...activityForm, activityDate: e.target.value })} />
            </label>
            <label style={{ gridColumn: '1 / -1' }}>
              What happened
              <input value={activityForm.description} onChange={(e) => setActivityForm({ ...activityForm, description: e.target.value })} placeholder="Attendance, outcomes, next steps" />
            </label>
          </div>

          <div className="divider" />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <strong style={{ fontSize: 13 }}>Member records ({members.length})</strong>
            <button className="btn outline" style={{ padding: '5px 10px', fontSize: 12 }} onClick={fillAllRecords} disabled={!members.length}>
              <Wand2 size={13} /> Fill all typical
            </button>
          </div>
          {problems.length > 0 && (
            <div className="notice-banner" style={{ background: '#fffbeb', color: '#92400e', marginBottom: 10 }}>
              Before submitting, complete: {problems.slice(0, 6).join(', ')}{problems.length > 6 ? '…' : ''}.
            </div>
          )}
          <div className="table-scroll" style={{ maxHeight: 420 }}>
            <table>
              <thead>
                <tr>
                  <th>STUDENT</th>
                  <th>PUNCTUALITY</th>
                  <th>PERFORMANCE</th>
                  <th>PARTICIPATION</th>
                  <th>CONDUCT</th>
                  <th>COMMENT</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const row = activityForm.records[m.studentId] || defaultRecord();
                  const missingPunctuality = !row.punctuality;
                  const needsComment = (row.performance === 'NEEDS_IMPROVEMENT' || row.conduct === 'NEEDS_IMPROVEMENT') && !row.comment.trim();
                  return (
                    <tr key={m.studentId} style={missingPunctuality || needsComment ? { background: '#fffbeb' } : undefined}>
                      <td>
                        <strong>{m.studentName}</strong>
                        <div style={{ fontSize: 11, color: '#748792' }}>{m.studentCode}</div>
                      </td>
                      <td>
                        <select
                          value={row.punctuality || ''}
                          style={{ minWidth: 170, borderColor: missingPunctuality ? '#f59e0b' : undefined }}
                          onChange={(e) => setCell(m.studentId, { punctuality: e.target.value || null })}
                        >
                          <option value="">— Choose —</option>
                          {punctualityOptionsFor(row.punctuality).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                        </select>
                      </td>
                      <td>
                        <select value={row.performance || ''} onChange={(e) => setCell(m.studentId, { performance: e.target.value || null })}>
                          <option value="">—</option>
                          {LEVEL_OPTIONS.performance.map((v) => <option key={v} value={v}>{v.replaceAll('_', ' ')}</option>)}
                        </select>
                      </td>
                      <td>
                        <select value={row.participation || ''} onChange={(e) => setCell(m.studentId, { participation: e.target.value || null })}>
                          <option value="">—</option>
                          {LEVEL_OPTIONS.participation.map((v) => <option key={v} value={v}>{v.replaceAll('_', ' ')}</option>)}
                        </select>
                      </td>
                      <td>
                        <select value={row.conduct || ''} onChange={(e) => setCell(m.studentId, { conduct: e.target.value || null })}>
                          <option value="">—</option>
                          {LEVEL_OPTIONS.conduct.map((v) => <option key={v} value={v}>{v.replaceAll('_', ' ')}</option>)}
                        </select>
                      </td>
                      <td>
                        <input
                          value={row.comment}
                          maxLength={1000}
                          placeholder="Short note"
                          style={{ borderColor: needsComment ? '#f59e0b' : undefined }}
                          onChange={(e) => setCell(m.studentId, { comment: e.target.value })}
                        />
                      </td>
                    </tr>
                  );
                })}
                {!members.length && (
                   <tr><td colSpan={6} className="muted">This extra class has no members yet. Use Manage members above to add students.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="footer-actions" style={{ marginTop: 18, justifyContent: 'flex-end' }}>
            <button className="btn outline" onClick={() => setActivityForm(null)}>Cancel</button>
            <button className="btn outline" disabled={activityForm.title.trim().length < 2} onClick={() => saveActivity(false)}>
              Save Draft
            </button>
            <button className="btn primary" disabled={activityForm.title.trim().length < 2} onClick={() => saveActivity(true)}>
              <CheckCircle2 size={15} /> Save & Submit
            </button>
          </div>
        </div>
        );
      })()}

      {!data && <div className="panel empty">Loading extra classes…</div>}

      {data && !data.extraClasses.length && (
        <div className="panel empty">
          <div className="empty-icon"><Users size={22} /></div>
          <strong>No extra classes yet</strong>
          <p>{isAdmin ? 'Create the first group to assign teachers and students to it.' : 'You are not assigned to any extra class yet. Ask an administrator to add you.'}</p>
        </div>
      )}

      {data && data.extraClasses.map((group) => {
        const groupTeachers = data.teachers.filter((t) => t.extraClassId === group.id);
        const groupMembers = data.members.filter((m) => m.extraClassId === group.id);
        const groupActivities = data.activities.filter((a) => a.extraClassId === group.id);
        const lead = groupTeachers.find((t) => t.role === 'LEAD')?.teacherName || groupTeachers[0]?.teacherName || 'Not assigned';
        const yearName = years.find((y) => y.id === group.academicYearId)?.name;
        const open = expanded === group.id;
        return (
          <div className="panel" key={group.id} style={{ marginBottom: 14 }}>
            <div className="list-toolbar">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
                  <h2>{group.name}</h2>
                  <span className={`badge ${group.active ? 'badge-active' : 'badge-inactive'}`}>{group.active ? 'Active' : 'Archived'}</span>
                  {yearName && <span className="badge badge-submitted">{yearName}</span>}
                </div>
                <p>{group.description || 'No description provided.'}</p>
              </div>
              <div className="table-actions">
                <span className="badge badge-under-review"><Clock3 size={11} style={{ marginRight: 4 }} />Lead: {lead}</span>
                <button className="btn outline" onClick={() => setExpanded(open ? null : group.id)}>
                  {open ? 'Hide details' : 'Manage'}
                </button>
                {isAdmin && (
                  <>
                    <button className="icon-link" title="Edit extra class" onClick={() => openEditGroup(group)}><Edit3 size={15} /></button>
                    {group.active && <button className="icon-link" title="Archive extra class" aria-label={`Archive ${group.name}`} onClick={() => archiveGroup(group)}><Trash2 size={15} /></button>}
                  </>
                )}
              </div>
            </div>

            {open && (
              <div style={{ padding: '0 25px 22px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 1fr) minmax(0, 2fr)', gap: 20 }}>
                  <div>
                    <h3 style={{ fontSize: 13, marginBottom: 8 }}>Teachers in charge</h3>
                    {groupTeachers.map((t) => (
                      <div key={t.teacherId} className="reference-item" style={{ padding: '9px 0', borderTop: 0 }}>
                        <span>{t.teacherName}</span>
                        <span>{t.role === 'LEAD' ? <em className="badge badge-approved" style={{ fontStyle: 'normal' }}>Teacher-in-charge</em> : <span className="badge">Co-teacher</span>}</span>
                      </div>
                    ))}
                    {!groupTeachers.length && <p className="muted" style={{ fontSize: 12 }}>No teacher assigned.</p>}

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '18px 0 8px' }}>
                      <h3 style={{ fontSize: 13, margin: 0 }}>Members ({groupMembers.length})</h3>
                      {group.active && (
                        <button className="btn outline" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => (memberGroup === group.id ? setMemberGroup(null) : openMemberEditor(group))}>
                          <Users size={13} style={{ marginRight: 4 }} />{memberGroup === group.id ? 'Close' : 'Manage members'}
                        </button>
                      )}
                    </div>
                    <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid #ebeff1', borderRadius: 9 }}>
                      {groupMembers.map((m) => (
                        <div key={m.studentId} className="reference-item" style={{ padding: '9px 13px' }}>
                          <span><strong>{m.studentName}</strong><br /><small className="muted">{m.studentCode}{m.className ? ` · ${m.className}` : ''}</small></span>
                        </div>
                      ))}
                      {!groupMembers.length && <p className="muted" style={{ fontSize: 12, padding: 13 }}>No members yet.</p>}
                    </div>
                    {memberGroup === group.id && (
                      <div style={{ marginTop: 10, border: '1px solid #ebeff1', borderRadius: 9, padding: 10 }}>
                        <div className="search-box" style={{ marginBottom: 8 }}>
                          <Search size={15} />
                          <input value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} placeholder="Search name or student ID" aria-label="Search extra class members by name or ID" />
                        </div>
                        <div style={{ maxHeight: 220, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 6 }}>
                          {filteredMemberOptions.map((s) => {
                            const elsewhere = otherGroupOf(s.id, memberGroup);
                            return (
                            <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, padding: '4px 6px' }}>
                              <input
                                type="checkbox"
                                style={{ width: 16, height: 16 }}
                                checked={memberDraft.includes(s.id)}
                                onChange={() => toggleStudentOnce(memberDraft, s.id, s.fullName, memberGroup, setMemberDraft)}
                              />
                              <span>{s.fullName} <span className="muted">{s.className ? `${s.className} ` : ''}{s.studentId}{elsewhere ? ` · in ${elsewhere.extraClassName}` : ''}</span></span>
                            </label>
                            );
                          })}
                          {!filteredMemberOptions.length && <p className="muted" style={{ fontSize: 12 }}>No students match that search.</p>}
                        </div>
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
                          <button className="btn outline" onClick={() => setMemberGroup(null)}>Cancel</button>
                          <button className="btn primary" onClick={() => saveMembers(group.id)}>
                            <CheckCircle2 size={14} /> Save Members
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="section-top" style={{ marginTop: 0 }}>
                      <h2>Activities</h2>
                      {group.active && (
                        <button className="btn outline" onClick={() => openActivity(group.id)}>
                          <Plus size={14} /> Record Activity
                        </button>
                      )}
                    </div>
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>MONTH</th>
                            <th>ACTIVITY</th>
                            <th>STATUS</th>
                            <th>REVIEW NOTE</th>
                            <th>ACTIONS</th>
                          </tr>
                        </thead>
                        <tbody>
                          {groupActivities.map((a) => {
                            const editable = ['DRAFT', 'RETURNED'].includes(a.status);
                            const rowsForActivity = data.records.filter((r) => r.extraClassActivityId === a.id);
                            const showing = recordRows === a.id;
                            return (
                              <Fragment key={a.id}>
                                <tr>
                                  <td>{activityMonth(a.activityDate)}</td>
                                  <td>
                                    <strong>{a.title}</strong>
                                    {a.description && <small>{a.description}</small>}
                                  </td>
                                  <td><StatusBadge status={a.status} /></td>
                                  <td className={a.status === 'RETURNED' ? 'return-note' : undefined}>
                                    {a.reviewComment || '—'}
                                    {a.reviewedAt && <small>Reviewed {new Date(a.reviewedAt).toLocaleDateString()}</small>}
                                  </td>
                                  <td>
                                    <div className="table-actions">
                                      <button className="tiny-button" onClick={() => setRecordRows(showing ? null : a.id)}>
                                        <ClipboardList size={11} style={{ verticalAlign: -1, marginRight: 4 }} />{showing ? 'Hide' : 'Records'}{rowsForActivity.length ? ` (${rowsForActivity.length})` : ''}
                                      </button>
                                      {editable && (
                                        <button className="tiny-button" onClick={() => openActivity(a.extraClassId, a)}>
                                          <Edit3 size={11} style={{ verticalAlign: -1, marginRight: 4 }} />Edit
                                        </button>
                                      )}
                                      {editable && (
                                        <button className="tiny-button green" onClick={() => submitActivity(a)}>
                                          <CheckCircle2 size={11} style={{ verticalAlign: -1, marginRight: 4 }} />Submit
                                        </button>
                                      )}
                                      {isAdmin && a.status === 'SUBMITTED' && (
                                        <>
                                          <button className="tiny-button green" onClick={() => reviewActivity(a, 'UNDER_REVIEW')}>Start review</button>
                                          <button className="tiny-button red" onClick={() => reviewActivity(a, 'RETURNED')}>Return</button>
                                        </>
                                      )}
                                      {isAdmin && a.status === 'UNDER_REVIEW' && (
                                        <>
                                          <button className="tiny-button green" onClick={() => reviewActivity(a, 'APPROVED')}>Approve</button>
                                          <button className="tiny-button red" onClick={() => reviewActivity(a, 'RETURNED')}>Return</button>
                                        </>
                                      )}
                                      {isAdmin && a.status === 'APPROVED' && (
                                        <button className="tiny-button" onClick={() => reviewActivity(a, 'SUBMITTED')}>Reopen</button>
                                      )}
                                      {a.status === 'SUBMITTED' && !isAdmin && <span className="muted" style={{ fontSize: 11 }}>Awaiting review</span>}
                                      {a.status === 'UNDER_REVIEW' && !isAdmin && <span className="muted" style={{ fontSize: 11 }}>Under review</span>}
                                      {a.status === 'APPROVED' && !isAdmin && <span className="muted" style={{ fontSize: 11 }}>Approved</span>}
                                    </div>
                                  </td>
                                </tr>
                                {showing && (
                                  <tr>
                                    <td colSpan={5} style={{ padding: 12, background: '#f8fafc' }}>
                                      <strong style={{ fontSize: 12 }}>Member records — {a.title}</strong>
                                      {rowsForActivity.length ? (
                                        <div className="table-scroll" style={{ marginTop: 8, maxHeight: 260 }}>
                                          <table>
                                            <thead>
                                              <tr>
                                                <th>STUDENT</th>
                                                <th>PUNCTUALITY</th>
                                                <th>PERFORMANCE</th>
                                                <th>PARTICIPATION</th>
                                                <th>CONDUCT</th>
                                                <th>COMMENT</th>
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {rowsForActivity.map((r) => (
                                                <tr key={r.id}>
                                                  <td>
                                                    <strong>{r.studentName}</strong>
                                                    <div style={{ fontSize: 11, color: '#748792' }}>{r.studentCode}</div>
                                                  </td>
                                                  <td>{r.punctuality ? (punctualityLabels[r.punctuality as keyof typeof punctualityLabels] ?? r.punctuality.replaceAll('_', ' ')) : '—'}</td>
                                                  <td>{r.performance ? r.performance.replaceAll('_', ' ') : '—'}</td>
                                                  <td>{r.participation ? r.participation.replaceAll('_', ' ') : '—'}</td>
                                                  <td>{r.conduct ? r.conduct.replaceAll('_', ' ') : '—'}</td>
                                                  <td>{r.comment || '—'}</td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      ) : (
                                        <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>No member rows saved for this activity yet.</p>
                                      )}
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                          {!groupActivities.length && (
                            <tr><td colSpan={5} className="muted">No sessions recorded for this extra class yet.</td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
