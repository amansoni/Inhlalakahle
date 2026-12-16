import React, { useEffect, useState } from 'react';
import {
  getVisibleReferrals,
  getVisibleTasks,
  loadLocalState,
  type LocalDbState,
} from '../services/offlineStore.ts';
import { pullRoleScopedState } from '../services/syncEngine.ts';

interface SpecialistWorkspaceProps {
  online: boolean;
  dbState: LocalDbState;
  onStateChange: (next: LocalDbState) => void;
}

export const SpecialistWorkspace: React.FC<SpecialistWorkspaceProps> = ({
  online,
  dbState,
  onStateChange,
}) => {
  const [guidanceById, setGuidanceById] = useState<Record<string, string>>({});
  const [outcomeById, setOutcomeById] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState('');

  async function refresh() {
    if (!online) return;
    await pullRoleScopedState();
    onStateChange(loadLocalState());
  }

  useEffect(() => {
    void refresh();
  }, [online, dbState.activeSession.uid]);

  const escalatedAlerts = getVisibleTasks(dbState).filter(
    (t) => t.escalationStage === 'ESCALATED_SPECIALIST'
  );
  const confirmedReferrals = getVisibleReferrals(dbState);

  async function handleCloseReferral(referralId: string, missed: boolean) {
    if (!online) {
      setStatusMsg('Mental Health Specialist actions require an active internet connection.');
      return;
    }
    const res = await fetch('/api/specialist/referrals/close', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-uid': dbState.activeSession.uid,
      },
      body: JSON.stringify({
        referralId,
        outcome: outcomeById[referralId] || (missed ? 'Client missed appointment' : 'Clinical assessment completed'),
        guidance: guidanceById[referralId] || 'Continue CHW weekly check-in.',
        missed,
      }),
    });
    if (res.ok) {
      await refresh();
      setStatusMsg(`Referral ${referralId} closed (${missed ? 'MISSED' : 'CLOSED_LOOP'}).`);
    }
  }

  async function handleSubmitAlertGuidance(taskId: string) {
    if (!online) {
      setStatusMsg('Internet connection required to send clinical guidance back to supervisor.');
      return;
    }
    const res = await fetch('/api/specialist/alerts/guidance', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-uid': dbState.activeSession.uid,
      },
      body: JSON.stringify({
        taskId,
        guidance: guidanceById[taskId] || 'Safety plan reviewed; schedule specialist clinic intake.',
      }),
    });
    if (res.ok) {
      await refresh();
      setStatusMsg(`Clinical guidance sent to supervisor for alert ${taskId}.`);
    }
  }

  return (
    <div className="space-y-3">
      <div className="border border-neutral-800 bg-neutral-50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-base">Mental Health Specialist Clinical Desk (Online Role)</h2>
            <p className="text-xs text-neutral-700">
              Visibility: Referred cases and supervisor-escalated risk alerts only. Routine community screenings are hidden.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={!online}
            className="border border-neutral-950 bg-neutral-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          >
            Refresh Cases
          </button>
        </div>
        {!online && (
          <div className="mt-2 border border-red-800 bg-red-50 p-2 text-xs font-bold text-red-900">
            OFFLINE: Specialist clinical updates and referral loop closure require internet connectivity.
          </div>
        )}
        {statusMsg && <div className="mt-2 border border-neutral-700 bg-white p-2 text-xs font-bold">{statusMsg}</div>}
      </div>

      <section className="border border-red-800 p-3 space-y-2">
        <h3 className="font-bold text-sm text-red-900">
          Escalated Risk Alerts from Supervisors ({escalatedAlerts.length})
        </h3>
        {!escalatedAlerts.length && (
          <p className="text-xs text-neutral-700">No escalated alerts awaiting specialist guidance.</p>
        )}
        {escalatedAlerts.map((t) => (
          <div key={t.id} className="border border-red-700 bg-red-50 p-2.5 text-xs space-y-1.5">
            <div className="font-bold">
              CHW: {t.chwCode} | Client: {t.clientCode} | {t.note}
            </div>
            {t.supervisorNote && (
              <div className="bg-white border border-neutral-400 p-1.5">
                <strong>Supervisor Note:</strong> {t.supervisorNote}
              </div>
            )}
            <input
              value={guidanceById[t.id] || ''}
              onChange={(e) => setGuidanceById({ ...guidanceById, [t.id]: e.target.value })}
              placeholder="Clinical guidance back to CHW Supervisor"
              className="w-full border border-neutral-800 bg-white p-1.5 text-xs"
            />
            <button
              type="button"
              disabled={!online}
              onClick={() => void handleSubmitAlertGuidance(t.id)}
              className="border border-neutral-950 bg-neutral-950 text-white px-3 py-1 font-bold disabled:opacity-50"
            >
              Send Guidance &amp; Resolve Alert
            </button>
          </div>
        ))}
      </section>

      <section className="border border-neutral-800 p-3 space-y-2">
        <h3 className="font-bold text-sm">
          Confirmed &amp; Closed-Loop Referrals ({confirmedReferrals.length})
        </h3>
        {!confirmedReferrals.length && (
          <p className="text-xs text-neutral-700">No confirmed referrals in specialist queue.</p>
        )}
        {confirmedReferrals.map((r) => (
          <div key={r.id} className="border border-neutral-600 p-2.5 text-xs space-y-1.5">
            <div className="font-bold">
              Client {r.clientCode} (CHW: {r.chwId}) -&gt; {r.facility} [{r.urgency}] | Status: {r.status}
            </div>
            <div>Reason: {r.reason}</div>
            {r.supervisorNote && (
              <div className="bg-neutral-100 p-1.5">
                <strong>Supervisor Confirmation:</strong> {r.supervisorNote}
              </div>
            )}
            {r.status === 'CONFIRMED_FOR_SPECIALIST' ? (
              <div className="space-y-1">
                <input
                  value={outcomeById[r.id] || ''}
                  onChange={(e) => setOutcomeById({ ...outcomeById, [r.id]: e.target.value })}
                  placeholder="Clinical outcome summary"
                  className="w-full border border-neutral-800 p-1.5 bg-white"
                />
                <input
                  value={guidanceById[r.id] || ''}
                  onChange={(e) => setGuidanceById({ ...guidanceById, [r.id]: e.target.value })}
                  placeholder="Follow-up guidance for CHW & Supervisor"
                  className="w-full border border-neutral-800 p-1.5 bg-white"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={!online}
                    onClick={() => void handleCloseReferral(r.id, false)}
                    className="border border-neutral-950 bg-blue-900 text-white px-3 py-1 font-bold disabled:opacity-50"
                  >
                    Close Referral Loop
                  </button>
                  <button
                    type="button"
                    disabled={!online}
                    onClick={() => void handleCloseReferral(r.id, true)}
                    className="border border-neutral-800 bg-neutral-100 px-3 py-1 font-bold disabled:opacity-50"
                  >
                    Mark Missed
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-neutral-100 p-1.5">
                <strong>Outcome:</strong> {r.specialistOutcome || 'Recorded'} |{' '}
                <strong>Guidance:</strong> {r.specialistGuidance || 'None'}
              </div>
            )}
          </div>
        ))}
      </section>
    </div>
  );
};
