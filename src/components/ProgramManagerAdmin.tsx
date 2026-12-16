import React, { useEffect, useState } from 'react';
import type { AppSessionProfile, AppUserRole } from '../config/rolesConfig.ts';
import type { LocalDbState, SupervisorAnalyticsSnapshot } from '../services/offlineStore.ts';
import { fetchSupervisorAnalytics } from '../services/syncEngine.ts';

interface ProgramManagerAdminProps {
  online: boolean;
  dbState: LocalDbState;
}

export const ProgramManagerAdmin: React.FC<ProgramManagerAdminProps> = ({ online, dbState }) => {
  const [analytics, setAnalytics] = useState<SupervisorAnalyticsSnapshot | null>(null);
  const [users, setUsers] = useState<AppSessionProfile[]>([]);
  const [settings, setSettings] = useState({
    districtName: '',
    supervisorSms: '',
    phq9EscalationThreshold: 15,
    gad7EscalationThreshold: 15,
  });
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<AppUserRole>('chw');
  const [newChwCode, setNewChwCode] = useState('CHW-003');
  const [newSupervised, setNewSupervised] = useState('CHW-001, CHW-002');
  const [adminMsg, setAdminMsg] = useState('');

  async function loadAdminData() {
    const snap = await fetchSupervisorAnalytics();
    setAnalytics(snap);
    if (!online) return;
    const headers = { 'x-user-uid': dbState.activeSession.uid };
    const [uRes, sRes] = await Promise.all([
      fetch('/api/admin/users', { headers }),
      fetch('/api/admin/settings', { headers }),
    ]);
    if (uRes.ok) {
      const uData = (await uRes.json()) as { users: AppSessionProfile[] };
      setUsers(uData.users || []);
    }
    if (sRes.ok) {
      const sData = (await sRes.json()) as typeof settings;
      setSettings(sData);
    }
  }

  useEffect(() => {
    void loadAdminData();
  }, [online, dbState.activeSession.uid]);

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault();
    if (!online) return;
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-uid': dbState.activeSession.uid,
      },
      body: JSON.stringify({
        email: newEmail.trim(),
        displayName: newName.trim(),
        role: newRole,
        chwCode: newRole === 'chw' ? newChwCode.trim() : '',
        supervisedChws:
          newRole === 'supervisor'
            ? newSupervised
                .split(',')
                .map((x) => x.trim().toUpperCase())
                .filter(Boolean)
            : [],
      }),
    });
    if (res.ok) {
      setNewEmail('');
      setNewName('');
      setAdminMsg('Staff account assigned.');
      await loadAdminData();
    } else {
      const err = (await res.json()) as { error?: string };
      setAdminMsg(err.error || 'Failed to save user.');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!online) return;
    const res = await fetch('/api/admin/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-uid': dbState.activeSession.uid,
      },
      body: JSON.stringify(settings),
    });
    if (res.ok) {
      setAdminMsg('District program settings updated.');
    }
  }

  async function handleDownloadAnonymizedCsv() {
    if (!online) return;
    const res = await fetch('/api/admin/export', {
      headers: { 'x-user-uid': dbState.activeSession.uid },
    });
    if (!res.ok) return;
    const csv = await res.text();
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'inhlalakahle-anonymized-district-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3">
      <div className="border border-neutral-800 bg-neutral-50 p-3">
        <h2 className="font-bold text-base">Program Manager / District Health Officer (Online Admin)</h2>
        <p className="text-xs text-neutral-700">
          Aggregate anonymized district metrics, staff role assignments, and program settings. Patient-level screening entry is disabled for this role.
        </p>
        {!online && (
          <div className="mt-2 border border-red-800 bg-red-50 p-2 text-xs font-bold text-red-900">
            OFFLINE: User management, settings, and anonymized exports require an internet connection.
          </div>
        )}
        {adminMsg && <div className="mt-2 border border-neutral-700 bg-white p-2 text-xs font-bold">{adminMsg}</div>}
      </div>

      {analytics && (
        <div className="border border-neutral-800 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-sm">District Aggregate Dashboard (Anonymized)</h3>
            <button
              type="button"
              disabled={!online}
              onClick={() => void handleDownloadAnonymizedCsv()}
              className="border border-neutral-950 bg-neutral-950 text-white px-3 py-1 text-xs font-bold disabled:opacity-50"
            >
              Export Anonymized CSV
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="border border-neutral-400 p-2">
              <div>Active CHWs</div>
              <div className="text-base font-bold">{analytics.totals.chwCount}</div>
            </div>
            <div className="border border-neutral-400 p-2">
              <div>Total Screenings</div>
              <div className="text-base font-bold">{analytics.totals.screenings}</div>
            </div>
            <div className="border border-neutral-400 p-2">
              <div>Closed Referrals</div>
              <div className="text-base font-bold">
                {analytics.totals.referralsConverted}/{analytics.totals.referralsTotal}
              </div>
            </div>
            <div className="border border-neutral-400 p-2">
              <div>Open Risk Alerts</div>
              <div className="text-base font-bold text-red-800">{analytics.totals.pendingRiskAlerts}</div>
            </div>
          </div>
        </div>
      )}

      <div className="border border-neutral-800 p-3 space-y-2 text-xs">
        <h3 className="font-bold text-sm">Staff Accounts &amp; RBAC Assignments ({users.length})</h3>
        <p className="text-neutral-700">
          Note: Patients / Caregivers / Community Members use SMS/USSD only and never appear in this user directory.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-neutral-800 bg-neutral-100">
                <th className="p-1.5">Name</th>
                <th className="p-1.5">Email</th>
                <th className="p-1.5">Role</th>
                <th className="p-1.5">Scope</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.uid} className="border-b border-neutral-300">
                  <td className="p-1.5 font-bold">{u.displayName}</td>
                  <td className="p-1.5">{u.email}</td>
                  <td className="p-1.5">{u.role}</td>
                  <td className="p-1.5">
                    {u.role === 'chw'
                      ? u.chwCode
                      : u.role === 'supervisor'
                      ? u.supervisedChws.join(', ')
                      : u.role === 'specialist'
                      ? 'Referred/Escalated'
                      : 'District Admin'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleAddUser} className="pt-2 border-t border-neutral-300 space-y-1.5">
          <div className="font-bold">Assign Staff User Role</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full name / label"
              required
              className="border border-neutral-800 p-1.5 bg-white"
            />
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Staff Google email"
              required
              className="border border-neutral-800 p-1.5 bg-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as AppUserRole)}
              className="border border-neutral-800 p-1.5 bg-white"
            >
              <option value="chw">Community Health Worker (chw)</option>
              <option value="supervisor">CHW Supervisor (supervisor)</option>
              <option value="specialist">Mental Health Specialist (specialist)</option>
              <option value="program_manager">Program Manager (program_manager)</option>
            </select>
            {newRole === 'chw' && (
              <input
                value={newChwCode}
                onChange={(e) => setNewChwCode(e.target.value)}
                placeholder="Assigned CHW Code (e.g. CHW-003)"
                className="border border-neutral-800 p-1.5 bg-white"
              />
            )}
            {newRole === 'supervisor' && (
              <input
                value={newSupervised}
                onChange={(e) => setNewSupervised(e.target.value)}
                placeholder="Supervised CHWs (comma-separated)"
                className="border border-neutral-800 p-1.5 bg-white"
              />
            )}
          </div>
          <button
            type="submit"
            disabled={!online}
            className="border border-neutral-950 bg-blue-900 text-white px-3 py-1.5 font-bold disabled:opacity-50"
          >
            Save User Assignment
          </button>
        </form>
      </div>

      <form onSubmit={handleSaveSettings} className="border border-neutral-800 p-3 space-y-2 text-xs">
        <h3 className="font-bold text-sm">Program Settings</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className="block font-bold mb-1">District Name</label>
            <input
              value={settings.districtName}
              onChange={(e) => setSettings({ ...settings, districtName: e.target.value })}
              className="w-full border border-neutral-800 p-1.5 bg-white"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">District Supervisor SMS</label>
            <input
              value={settings.supervisorSms}
              onChange={(e) => setSettings({ ...settings, supervisorSms: e.target.value })}
              className="w-full border border-neutral-800 p-1.5 bg-white"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">PHQ-9 Escalation Threshold</label>
            <input
              type="number"
              min={5}
              max={27}
              value={settings.phq9EscalationThreshold}
              onChange={(e) =>
                setSettings({ ...settings, phq9EscalationThreshold: Number(e.target.value) })
              }
              className="w-full border border-neutral-800 p-1.5 bg-white"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">GAD-7 Escalation Threshold</label>
            <input
              type="number"
              min={5}
              max={21}
              value={settings.gad7EscalationThreshold}
              onChange={(e) =>
                setSettings({ ...settings, gad7EscalationThreshold: Number(e.target.value) })
              }
              className="w-full border border-neutral-800 p-1.5 bg-white"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={!online}
          className="border border-neutral-950 bg-neutral-950 text-white px-3 py-1.5 font-bold disabled:opacity-50"
        >
          Save Program Settings
        </button>
      </form>
    </div>
  );
};
