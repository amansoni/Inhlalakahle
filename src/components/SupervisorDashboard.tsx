import React, { useEffect, useState } from 'react';
import {
  confirmReferralOffline,
  escalateOrResolveAlertOffline,
  getVisibleReferrals,
  getVisibleTasks,
  loadLocalState,
  reassignTaskOffline,
  recordSupervisionReportOffline,
  type LocalDbState,
  type SupervisorAnalyticsSnapshot,
} from '../services/offlineStore.ts';
import { fetchSupervisorAnalytics, pullRoleScopedState } from '../services/syncEngine.ts';

interface SupervisorDashboardProps {
  online: boolean;
  syncVersion: number;
  dbState: LocalDbState;
  onStateChange: (next: LocalDbState) => void;
}

export const SupervisorDashboard: React.FC<SupervisorDashboardProps> = ({
  online,
  syncVersion,
  dbState,
  onStateChange,
}) => {
  const [snapshot, setSnapshot] = useState<SupervisorAnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedChw, setSelectedChw] = useState('ALL');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [reassignTarget, setReassignTarget] = useState<Record<string, string>>({});

  const [repChw, setRepChw] = useState(dbState.activeSession.supervisedChws[0] || 'CHW-001');
  const [repPeriod, setRepPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [repPct, setRepPct] = useState(85);
  const [repSummary, setRepSummary] = useState('');
  const [supFeedback, setSupFeedback] = useState('');

  const isSupervisor = dbState.activeSession.role === 'supervisor';
  const supervisedChws = dbState.activeSession.supervisedChws;

  async function refresh() {
    setLoading(true);
    try {
      if (online) {
        await pullRoleScopedState();
        onStateChange(loadLocalState());
      }
      const data = await fetchSupervisorAnalytics();
      setSnapshot(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [online, syncVersion, dbState.activeSession.uid]);

  if (!snapshot) {
    return <div className="border border-neutral-400 p-3 text-sm">Loading catchment metrics...</div>;
  }

  const visibleTasks = getVisibleTasks(dbState);
  const visibleReferrals = getVisibleReferrals(dbState);
  const pendingAlerts = visibleTasks.filter(
    (t) => t.type === 'RISK_ALERT' && t.status === 'PENDING'
  );
  const pendingFollowups = visibleTasks.filter(
    (t) => t.type !== 'RISK_ALERT' && t.status === 'PENDING'
  );
  const pendingReferrals = visibleReferrals.filter((r) => r.status === 'PENDING_SUPERVISOR');

  const chwCodes = snapshot.chwRows.map((r) => r.chwCode);
  const filteredRows =
    selectedChw === 'ALL'
      ? snapshot.chwRows
      : snapshot.chwRows.filter((r) => r.chwCode === selectedChw);

  const totalReferrals = filteredRows.reduce((a, b) => a + b.referralsTotal, 0);
  const convertedReferrals = filteredRows.reduce((a, b) => a + b.referralsConverted, 0);
  const overallConversionPct =
    totalReferrals > 0 ? Math.round((convertedReferrals / totalReferrals) * 100) : 0;
  const totalScreenings = filteredRows.reduce((a, b) => a + b.screenings, 0);
  const totalHighRisk = filteredRows.reduce((a, b) => a + b.highRiskCount, 0);

  async function handleEscalateOrResolve(taskId: string, action: 'ESCALATE' | 'RESOLVE') {
    const note = noteById[taskId] || '';
    const next = escalateOrResolveAlertOffline(taskId, action, note);
    onStateChange(next);
    if (online) {
      await fetch('/api/supervisor/alerts/escalate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': dbState.activeSession.uid,
        },
        body: JSON.stringify({ taskId, supervisorNote: note, action }),
      }).catch(() => {});
    }
    setSupFeedback(
      action === 'ESCALATE'
        ? `Alert ${taskId} escalated to Mental Health Specialist.`
        : `Alert ${taskId} resolved by Supervisor.`
    );
  }

  async function handleReassign(taskId: string) {
    const target = reassignTarget[taskId] || supervisedChws[0];
    if (!target) return;
    const next = reassignTaskOffline(taskId, target);
    onStateChange(next);
    if (online) {
      await fetch('/api/supervisor/tasks/reassign', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': dbState.activeSession.uid,
        },
        body: JSON.stringify({ taskId, targetChw: target }),
      }).catch(() => {});
    }
    setSupFeedback(`Task ${taskId} reassigned to ${target}.`);
  }

  async function handleConfirmReferral(referralId: string) {
    const note = noteById[referralId] || 'Confirmed by CHW Supervisor';
    const next = confirmReferralOffline(referralId, note);
    onStateChange(next);
    if (online) {
      await fetch('/api/supervisor/referrals/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': dbState.activeSession.uid,
        },
        body: JSON.stringify({ referralId, supervisorNote: note }),
      }).catch(() => {});
    }
    setSupFeedback(`Referral ${referralId} confirmed for Mental Health Specialist.`);
  }

  async function handleSaveReport(e: React.FormEvent) {
    e.preventDefault();
    if (!repSummary.trim()) return;
    const next = recordSupervisionReportOffline({
      chwCode: repChw,
      period: repPeriod,
      screeningCompletionPct: repPct,
      summary: repSummary.trim(),
    });
    onStateChange(next);
    if (online) {
      await fetch('/api/supervisor/reports', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': dbState.activeSession.uid,
        },
        body: JSON.stringify({
          chwCode: repChw,
          period: repPeriod,
          screeningCompletionPct: repPct,
          summary: repSummary.trim(),
        }),
      }).catch(() => {});
    }
    setRepSummary('');
    setSupFeedback(`Supervision report saved for ${repChw} (offline-capable).`);
  }

  return (
    <div className="space-y-3">
      <div className="border border-neutral-800 bg-neutral-50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h2 className="font-bold text-base">
              {isSupervisor
                ? `Supervisor Workspace (${supervisedChws.join(', ')})`
                : 'District Catchment Metrics'}
            </h2>
            <p className="text-xs text-neutral-700">
              Source: {snapshot.source === 'synced-server' ? 'Synced Gateway' : 'Offline Cached Snapshot'} |{' '}
              {snapshot.generatedAt.slice(0, 19).replace('T', ' ')}
            </p>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="border border-neutral-950 bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {loading ? 'Refreshing...' : 'Refresh Metrics'}
          </button>
        </div>

        {supFeedback && (
          <div className="border border-neutral-800 bg-white p-2 text-xs font-bold mb-2">{supFeedback}</div>
        )}

        <label className="block text-xs font-bold mb-1">Filter by Supervised CHW</label>
        <select
          value={selectedChw}
          onChange={(e) => setSelectedChw(e.target.value)}
          className="w-full border border-neutral-800 bg-white p-2 text-sm"
        >
          <option value="ALL">ALL ({snapshot.chwRows.length})</option>
          {chwCodes.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2 text-sm">
        <div className="border border-neutral-800 p-2">
          <div className="text-xs text-neutral-700">Screenings</div>
          <div className="text-lg font-bold">{totalScreenings}</div>
          <div className="text-xs text-neutral-700">High-risk: {totalHighRisk}</div>
        </div>
        <div className="border border-neutral-800 p-2">
          <div className="text-xs text-neutral-700">Referral Conversion</div>
          <div className="text-lg font-bold">{overallConversionPct}%</div>
          <div className="text-xs text-neutral-700">
            {convertedReferrals} / {totalReferrals} closed-loop
          </div>
        </div>
      </div>

      <div className="border border-neutral-800 p-3">
        <h3 className="font-bold text-sm mb-2">Screening &amp; Referral Rates by CHW</h3>
        {!filteredRows.length ? (
          <p className="text-xs text-neutral-700">No screenings or referrals recorded for this scope yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs text-left">
              <thead>
                <tr className="border-b border-neutral-800 bg-neutral-100">
                  <th className="p-1.5">CHW</th>
                  <th className="p-1.5">Screens</th>
                  <th className="p-1.5">High Risk</th>
                  <th className="p-1.5">Ref Conv</th>
                  <th className="p-1.5">Open Risk</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.chwCode} className="border-b border-neutral-300">
                    <td className="p-1.5 font-bold">{row.chwCode}</td>
                    <td className="p-1.5">
                      {row.screenings} ({row.phq9Count}P/{row.gad7Count}G)
                    </td>
                    <td className="p-1.5">{row.highRiskCount}</td>
                    <td className="p-1.5">
                      {row.referralConversionPct}% ({row.referralsConverted}/{row.referralsTotal})
                    </td>
                    <td className="p-1.5 font-bold text-red-800">{row.pendingRiskAlerts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isSupervisor && (
        <>
          <div className="border border-red-800 p-3 space-y-2">
            <h3 className="font-bold text-sm text-red-900">
              High-Risk Alerts Review &amp; Specialist Escalation ({pendingAlerts.length})
            </h3>
            {!pendingAlerts.length && (
              <p className="text-xs text-neutral-700">No pending high-risk alerts for your CHWs.</p>
            )}
            {pendingAlerts.map((a) => (
              <div key={a.id} className="border border-red-700 bg-red-50 p-2 text-xs space-y-1.5">
                <div className="font-bold">
                  {a.chwCode} | Client {a.clientCode} | Stage: {a.escalationStage}
                </div>
                <div>{a.note}</div>
                {a.specialistGuidance && (
                  <div className="bg-white border border-neutral-500 p-1.5">
                    <strong>Specialist Guidance:</strong> {a.specialistGuidance}
                  </div>
                )}
                {a.escalationStage === 'PENDING_SUPERVISOR' && (
                  <div className="space-y-1">
                    <input
                      value={noteById[a.id] || ''}
                      onChange={(e) => setNoteById({ ...noteById, [a.id]: e.target.value })}
                      placeholder="Supervisor review note"
                      className="w-full border border-neutral-700 bg-white p-1.5 text-xs"
                    />
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleEscalateOrResolve(a.id, 'ESCALATE')}
                        className="border border-red-900 bg-red-800 text-white px-2.5 py-1 font-bold"
                      >
                        Escalate to Specialist
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleEscalateOrResolve(a.id, 'RESOLVE')}
                        className="border border-neutral-800 bg-white px-2.5 py-1 font-bold"
                      >
                        Resolve Locally
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="border border-neutral-800 p-3 space-y-2">
            <h3 className="font-bold text-sm">
              Pending Referral Confirmations ({pendingReferrals.length})
            </h3>
            {!pendingReferrals.length && (
              <p className="text-xs text-neutral-700">No CHW referrals awaiting confirmation.</p>
            )}
            {pendingReferrals.map((r) => (
              <div key={r.id} className="border border-neutral-500 p-2 text-xs space-y-1.5">
                <div>
                  <strong>{r.chwId}</strong> | Client <strong>{r.clientCode}</strong> -&gt; {r.facility} [{r.urgency}]
                </div>
                <input
                  value={noteById[r.id] || ''}
                  onChange={(e) => setNoteById({ ...noteById, [r.id]: e.target.value })}
                  placeholder="Optional supervisor confirmation note"
                  className="w-full border border-neutral-700 bg-white p-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleConfirmReferral(r.id)}
                  className="border border-neutral-950 bg-blue-900 text-white px-2.5 py-1 font-bold"
                >
                  Confirm for Specialist
                </button>
              </div>
            ))}
          </div>

          <div className="border border-neutral-800 p-3 space-y-2">
            <h3 className="font-bold text-sm">
              Reassign Supervised CHW Tasks ({pendingFollowups.length})
            </h3>
            {!pendingFollowups.length && (
              <p className="text-xs text-neutral-700">No pending follow-up or USSD callback tasks.</p>
            )}
            {pendingFollowups.map((tsk) => (
              <div key={tsk.id} className="border border-neutral-400 p-2 text-xs space-y-1">
                <div>
                  <strong>{tsk.chwCode}</strong> | {tsk.clientCode} | [{tsk.type}] {tsk.note} (Due {tsk.dueDate})
                </div>
                <div className="flex gap-1.5 items-center">
                  <select
                    value={reassignTarget[tsk.id] || tsk.chwCode}
                    onChange={(e) =>
                      setReassignTarget({ ...reassignTarget, [tsk.id]: e.target.value })
                    }
                    className="border border-neutral-800 bg-white p-1 text-xs"
                  >
                    {supervisedChws.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleReassign(tsk.id)}
                    className="border border-neutral-950 bg-neutral-100 px-2 py-1 font-bold"
                  >
                    Reassign Task
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleSaveReport} className="border border-neutral-800 p-3 space-y-2 text-xs">
            <h3 className="font-bold text-sm">Complete Supervision Report (Offline-Capable)</h3>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-bold mb-1">CHW Code</label>
                <select
                  value={repChw}
                  onChange={(e) => setRepChw(e.target.value)}
                  className="w-full border border-neutral-800 p-1.5 bg-white"
                >
                  {supervisedChws.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Period</label>
                <input
                  value={repPeriod}
                  onChange={(e) => setRepPeriod(e.target.value)}
                  className="w-full border border-neutral-800 p-1.5 bg-white"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Completion %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={repPct}
                  onChange={(e) => setRepPct(Number(e.target.value))}
                  className="w-full border border-neutral-800 p-1.5 bg-white"
                />
              </div>
            </div>
            <input
              value={repSummary}
              onChange={(e) => setRepSummary(e.target.value)}
              placeholder="Supervision summary, coaching notes, caseload check"
              required
              className="w-full border border-neutral-800 p-1.5 bg-white"
            />
            <button
              type="submit"
              className="border border-neutral-950 bg-neutral-950 text-white px-3 py-1.5 font-bold"
            >
              Save Supervision Report
            </button>
            {dbState.supervisionReports.length > 0 && (
              <div className="pt-2 border-t border-neutral-300 space-y-1">
                {dbState.supervisionReports.slice(0, 5).map((rep) => (
                  <div key={rep.id} className="bg-neutral-100 p-1.5">
                    <strong>{rep.chwCode}</strong> ({rep.period}) - {rep.screeningCompletionPct}%: {rep.summary}
                  </div>
                ))}
              </div>
            )}
          </form>
        </>
      )}
    </div>
  );
};
