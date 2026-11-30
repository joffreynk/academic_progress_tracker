'use client';
import { useState, useEffect } from 'react';
import { X, Calendar, User, Clock, AlertTriangle, TrendingUp, CheckCircle, Award, BookOpen, Users } from 'lucide-react';
import type { MonthlyTrend } from '@/lib/reporting';
import { punctualityLabels, type PunctualityKey } from '@/lib/monthly';

interface TimelineRecord {
  lessonDate: string;
  subject: string;
  topic: string;
  attendance: string;
  performance: string | null;
  participation: string | null;
  homework: string | null;
  conduct: string | null;
  punctuality: string | null;
  comment: string | null;
  status: string;
}

interface BehaviourItem {
  id: string;
  date: string;
  category: string;
  severity: string;
  description: string;
  actionTaken: string;
  followUpRequired: boolean;
}

interface StudentProfileData {
  student: {
    id: string;
    studentId: string;
    fullName: string;
    status: string;
    className: string;
  };
  timeline: TimelineRecord[];
  significant: BehaviourItem[];
  clubs?: { id: string; name: string; active: boolean }[];
  extraClasses?: { id: string; name: string; active: boolean }[];
}

export default function StudentProfileModal({
  data,
  onClose,
  api,
  onManageClubs,
  onManageExtraClasses,
}: {
  data: StudentProfileData;
  onClose: () => void;
  api: (view: string, params?: Record<string, string>) => Promise<any>;
  onManageClubs?: () => void;
  onManageExtraClasses?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<'overview' | 'records' | 'trends' | 'attendance' | 'behaviour'>('overview');
  const [trends, setTrends] = useState<MonthlyTrend[]>([]);
  const [loadingTrends, setLoadingTrends] = useState(false);
  const [trendsError, setTrendsError] = useState<string | null>(null);
  const [triedTrends, setTriedTrends] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (activeTab !== 'trends' || triedTrends) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag for the trends fetch
    setLoadingTrends(true);
    setTrendsError(null);
    setTriedTrends(true);
    api('trends', { studentId: data.student.id })
      .then((res) => {
        if (res?.trends) setTrends(res.trends);
      })
      // A failure must say so: "no data" would be a claim we cannot back up.
      .catch((e) => setTrendsError((e as Error).message))
      .finally(() => setLoadingTrends(false));
  }, [activeTab, triedTrends, data.student.id, api]);

  const { student, timeline, significant, clubs = [], extraClasses = [] } = data;

  // Punctuality tally across the merged report timeline (attendance is no longer reported).
  const punct = { onTime: 0, late: 0, absent: 0 };
  for (const t of timeline) {
    const p = t.punctuality;
    if (p === 'ALWAYS_ON_TIME' || p === 'USUALLY_ON_TIME') punct.onTime += 1;
    else if (p === 'OCCASIONALLY_LATE' || p === 'FREQUENTLY_LATE') punct.late += 1;
    else if (p && p.includes('ABSENT')) punct.absent += 1;
    else if (!p && t.attendance === 'ABSENT') punct.absent += 1;
  }
  const punctTotal = punct.onTime + punct.late + punct.absent;
  const punctRate = punctTotal > 0 ? Math.round((punct.onTime / punctTotal) * 100) : 0;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-card modal-large" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 850 }}>
        <div className="modal-header">
          <div>
            <h3>{student.fullName} ({student.studentId})</h3>
            <span style={{ fontSize: 13, color: '#748792' }}>Class {student.className} · Status: </span>
            <span className={`badge ${student.status === 'ACTIVE' ? 'badge-approved' : 'badge-returned'}`}>
              {student.status}
            </span>
          </div>
          <button className="icon-link" onClick={onClose} title="Close" aria-label="Close student profile"><X size={18} /></button>
        </div>

        {/* Tab Navigation */}
        <div className="profile-tabs">
          <button className={`profile-tab-btn ${activeTab === 'overview' ? 'active' : ''}`} onClick={() => setActiveTab('overview')}>
            <User size={15} /> Overview
          </button>
          <button className={`profile-tab-btn ${activeTab === 'records' ? 'active' : ''}`} onClick={() => setActiveTab('records')}>
            <Calendar size={15} /> Records ({timeline.length})
          </button>
          <button className={`profile-tab-btn ${activeTab === 'trends' ? 'active' : ''}`} onClick={() => setActiveTab('trends')}>
            <TrendingUp size={15} /> Monthly Trends
          </button>
          <button className={`profile-tab-btn ${activeTab === 'attendance' ? 'active' : ''}`} onClick={() => setActiveTab('attendance')}>
            <Clock size={15} /> Punctuality
          </button>
          <button className={`profile-tab-btn ${activeTab === 'behaviour' ? 'active' : ''}`} onClick={() => setActiveTab('behaviour')}>
            <AlertTriangle size={15} /> Behaviour & Conduct ({significant.length})
          </button>
        </div>

        <div className="modal-body" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div>
              <div className="stat-grid" style={{ marginBottom: 16 }}>
                <div className="stat-card">
                  <div className="stat-label">Total Records</div>
                  <div className="stat-value">{timeline.length}</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Punctuality</div>
                  <div className="stat-value" style={{ color: punctRate >= 85 ? '#22a57d' : '#c67a53' }}>
                    {punctTotal ? `${punctRate}%` : '—'}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">Behaviour Logs</div>
                  <div className="stat-value" style={{ color: significant.length ? '#d79c41' : '#22a57d' }}>
                    {significant.length}
                  </div>
                </div>
              </div>

              {/* Each block is independent: both can appear, one can appear, or neither when the
                  child has no membership in that dimension. No empty headings or fallback buttons. */}
              {onManageClubs && clubs.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <h4>Clubs</h4>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>CLUB</th>
                          <th>STATUS</th>
                          <th>ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {clubs.map((club) => (
                          <tr key={club.id}>
                            <td><strong>{club.name}</strong></td>
                            <td>
                              <span className={`badge ${club.active ? 'badge-active' : 'badge-inactive'}`}>
                                {club.active ? 'Active' : 'Archived'}
                              </span>
                            </td>
                            <td>
                              <button type="button" className="tiny-button" onClick={onManageClubs}>
                                <Users size={11} style={{ verticalAlign: -1, marginRight: 4 }} />Manage
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {onManageExtraClasses && extraClasses.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <h4>Extra Classes</h4>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>GROUP</th>
                          <th>STATUS</th>
                          <th>ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {extraClasses.map((group) => (
                          <tr key={group.id}>
                            <td><strong>{group.name}</strong></td>
                            <td>
                              <span className={`badge ${group.active ? 'badge-active' : 'badge-inactive'}`}>
                                {group.active ? 'Active' : 'Archived'}
                              </span>
                            </td>
                            <td>
                              <button type="button" className="tiny-button" onClick={onManageExtraClasses}>
                                <BookOpen size={11} style={{ verticalAlign: -1, marginRight: 4 }} />Manage
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <h4>Recent Report Activity</h4>
              {timeline.length === 0 ? (
                <p style={{ color: '#748792' }}>No report records found for this student.</p>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Subject</th>
                        <th>Punctuality</th>
                        <th>Performance</th>
                        <th>Homework</th>
                      </tr>
                    </thead>
                    <tbody>
                      {timeline.slice(0, 5).map((t, i) => (
                        <tr key={i}>
                          <td>{t.lessonDate}</td>
                          <td><strong>{t.subject}</strong></td>
                          <td>{t.punctuality ? (punctualityLabels[t.punctuality as PunctualityKey] ?? t.punctuality.replaceAll('_', ' ')) : '—'}</td>
                          <td>{t.performance ? t.performance.replace('_', ' ') : '—'}</td>
                          <td>{t.homework ? t.homework.replace('_', ' ') : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: REPORT RECORDS */}
          {activeTab === 'records' && (
            <div>
              {timeline.length === 0 ? (
                <p style={{ color: '#748792' }}>No records for this student yet.</p>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                        <tr>
                          <th>Date</th>
                          <th>Subject</th>
                          <th>Topic</th>
                          <th>Performance</th>
                          <th>Conduct</th>
                          <th>Punctuality</th>
                          <th>Participation</th>
                          <th>Homework</th>
                          <th>Observation Notes</th>
                        </tr>
                    </thead>
                    <tbody>
                      {timeline.map((t, i) => (
                        <tr key={i}>
                          <td style={{ whiteSpace: 'nowrap' }}>{t.lessonDate}</td>
                          <td><strong>{t.subject}</strong></td>
                          <td style={{ maxWidth: 160 }}>{t.topic}</td>
                          <td>{t.performance ? t.performance.replace('_', ' ') : '—'}</td>
                          <td>{t.conduct ? t.conduct.replace('_', ' ') : '—'}</td>
                          <td>{t.punctuality ? (punctualityLabels[t.punctuality as PunctualityKey] ?? t.punctuality.replaceAll('_', ' ')) : '—'}</td>
                          <td>{t.participation || '—'}</td>
                          <td>{t.homework ? t.homework.replace('_', ' ') : '—'}</td>
                          <td style={{ fontSize: 12, color: '#4b5563' }}>{t.comment || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MONTHLY TRENDS (§109) */}
          {activeTab === 'trends' && (
            <div>
              <p style={{ fontSize: 13, color: '#748792', marginBottom: 12 }}>
                Multi-month trajectory across consecutive reporting periods based on submitted and approved lesson records.
              </p>
              {loadingTrends ? (
                <p>Loading multi-month trend analysis...</p>
              ) : trendsError ? (
                <div className="empty">
                  <div className="empty-title">Could not load trend data</div>
                  <div className="empty-detail">{trendsError}</div>
                  <button type="button" className="btn outline" style={{ marginTop: 12 }} onClick={() => setTriedTrends(false)}>
                    Try again
                  </button>
                </div>
              ) : trends.length === 0 ? (
                <p style={{ color: '#748792' }}>No multi-month data available yet for this student.</p>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Reporting Month</th>
                        <th>Lessons</th>
                        <th>Punctuality</th>
                        <th>Performance Result</th>
                        <th>Homework Result</th>
                        <th>Participation Result</th>
                        <th>Conduct Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trends.map((tr) => (
                        <tr key={tr.month}>
                          <td><strong>{tr.month}</strong></td>
                          <td>{tr.lessons}</td>
                          <td>{tr.punctualityResult}</td>
                          <td>
                            <span className={`badge ${tr.performanceResult === 'EXCELLENT' ? 'badge-approved' : tr.performanceResult === 'GOOD' ? 'badge-submitted' : 'badge-returned'}`}>
                              {tr.performanceResult.replace('_', ' ')}
                            </span>
                          </td>
                          <td>{tr.homeworkResult}</td>
                          <td>{tr.participationResult}</td>
                          <td>
                            <span className={`badge ${tr.conductResult === 'EXCELLENT' ? 'badge-approved' : tr.conductResult === 'GOOD' ? 'badge-submitted' : 'badge-returned'}`}>
                              {tr.conductResult.replace('_', ' ')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: PUNCTUALITY */}
          {activeTab === 'attendance' && (
            <div>
              <div className="monthly-overview-grid" style={{ marginBottom: 16 }}>
                <div className="metric">
                  <span>On-time share</span>
                  <strong style={{ color: punctRate >= 85 ? '#22a57d' : '#c67a53' }}>{punctTotal ? `${punctRate}%` : '—'}</strong>
                  <small>{punct.onTime} of {punctTotal} rated observations</small>
                </div>
                <div className="metric">
                  <span>On time</span>
                  <strong style={{ color: '#22a57d' }}>{punct.onTime}</strong>
                  <small>Always or usually on time</small>
                </div>
                <div className="metric">
                  <span>Late</span>
                  <strong style={{ color: '#d79c41' }}>{punct.late}</strong>
                  <small>Occasionally or frequently late</small>
                </div>
                <div className="metric">
                  <span>Absent</span>
                  <strong style={{ color: '#c67a53' }}>{punct.absent}</strong>
                  <small>Occasionally, frequently or always absent</small>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: BEHAVIOUR & CONDUCT */}
          {activeTab === 'behaviour' && (
            <div>
              <h4>Behaviour Observations & Disciplinary Records</h4>
              {significant.length === 0 ? (
                <p style={{ color: '#748792' }}>No behaviour incidents logged for this student.</p>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Category</th>
                        <th>Severity</th>
                        <th>Description</th>
                        <th>Action Taken</th>
                        <th>Follow-up</th>
                      </tr>
                    </thead>
                    <tbody>
                      {significant.map((b) => (
                        <tr key={b.id}>
                          <td style={{ whiteSpace: 'nowrap' }}>{b.date}</td>
                          <td><strong>{b.category.replace('_', ' ')}</strong></td>
                          <td>
                            <span className={`badge ${b.severity === 'URGENT' || b.severity === 'HIGH' ? 'badge-returned' : 'badge-submitted'}`}>
                              {b.severity}
                            </span>
                          </td>
                          <td style={{ maxWidth: 200 }}>{b.description}</td>
                          <td>{b.actionTaken || '—'}</td>
                          <td>
                            {b.followUpRequired ? (
                              <span style={{ color: '#c67a53', fontWeight: 600 }}>Required</span>
                            ) : (
                              <span style={{ color: '#22a57d' }}>None</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn outline" onClick={onClose}>Close Profile</button>
        </div>
      </div>
    </div>
  );
}
