import React, { useEffect, useState } from 'react';
import type { SupervisorAnalyticsSnapshot } from '../services/offlineStore.ts';
import { fetchSupervisorAnalytics } from '../services/syncEngine.ts';

interface SupervisorDashboardProps {
  online: boolean;
  syncVersion: number;
}

export const SupervisorDashboard: React.FC<SupervisorDashboardProps> = ({ online, syncVersion }) => {
  const [snapshot, setSnapshot] = useState<SupervisorAnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedChw, setSelectedChw] = useState('ALL');

  async function refresh() {
    setLoading(true);
    try {
      const data = await fetchSupervisorAnalytics();
      setSnapshot(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [online, syncVersion]);

  if (!snapshot) {
    return <div className="border border-neutral-400 p-3 text-sm">Loading catchment metrics...</div>;
  }

  const chwCodes = snapshot.chwRows.map((r) => r.chwCode);
  const filteredRows =
    selectedChw === 'ALL'
      ? snapshot.chwRows
      : snapshot.chwRows.filter((r) => r.chwCode === selectedChw);

  const filteredEscalations =
    selectedChw === 'ALL'
      ? snapshot.pendingEscalations
      : snapshot.pendingEscalations.filter((e) => e.chwCode === selectedChw);

  const totalReferrals = filteredRows.reduce((a, b) => a + b.referralsTotal, 0);
  const convertedReferrals = filteredRows.reduce((a, b) => a + b.referralsConverted, 0);
  const overallConversionPct =
    totalReferrals > 0 ? Math.round((convertedReferrals / totalReferrals) * 100) : 0;
  const totalScreenings = filteredRows.reduce((a, b) => a + b.screenings, 0);
  const totalHighRisk = filteredRows.reduce((a, b) => a + b.highRiskCount, 0);

  return (
    <div className="space-y-3">
      <div className="border border-neutral-800 bg-neutral-50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h2 className="font-bold text-base">Supervisor Catchment Analytics</h2>
            <p className="text-xs text-neutral-700">
              Source: {snapshot.source === 'synced-server' ? 'Synced Gateway (Multi-CHW)' : 'Offline Cached Snapshot'} | Updated: {snapshot.generatedAt.slice(0, 19).replace('T', ' ')}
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

        <label className="block text-xs font-bold mb-1">Filter by CHW Code</label>
        <select
          value={selectedChw}
          onChange={(e) => setSelectedChw(e.target.value)}
          className="w-full border border-neutral-800 bg-white p-2 text-sm"
        >
          <option value="ALL">ALL CHWs ({snapshot.chwRows.length})</option>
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
            {convertedReferrals} / {totalReferrals} attended
          </div>
        </div>
        <div className="border border-red-800 bg-red-50 p-2">
          <div className="text-xs text-red-900 font-bold">Pending Risk Escalations</div>
          <div className="text-lg font-bold text-red-900">{filteredEscalations.length}</div>
        </div>
        <div className="border border-neutral-800 p-2">
          <div className="text-xs text-neutral-700">USSD / SMS Opt-ins</div>
          <div className="text-lg font-bold">
            {snapshot.totals.ussdCallbacks} / {snapshot.totals.smsOptIns}
          </div>
          <div className="text-xs text-neutral-700">Callbacks / Subscribers</div>
        </div>
      </div>

      <div className="border border-neutral-800 p-3">
        <h3 className="font-bold text-sm mb-2">Metrics by CHW Code</h3>
        {!filteredRows.length ? (
          <p className="text-xs text-neutral-700">
            No synced screenings or referrals yet. Save records locally and tap Sync Now when online.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs text-left">
              <thead>
                <tr className="border-b border-neutral-800 bg-neutral-100">
                  <th className="p-1.5">CHW</th>
                  <th className="p-1.5">Screens</th>
                  <th className="p-1.5">High Risk</th>
                  <th className="p-1.5">Ref Conv</th>
                  <th className="p-1.5">Risk Open</th>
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

      <div className="border border-red-800 p-3">
        <h3 className="font-bold text-sm text-red-900 mb-2">
          Pending Risk Escalations ({filteredEscalations.length})
        </h3>
        {!filteredEscalations.length ? (
          <p className="text-xs text-neutral-700">No pending high-risk escalations.</p>
        ) : (
          <div className="space-y-2">
            {filteredEscalations.map((esc) => (
              <div key={esc.id} className="border border-red-700 bg-red-50 p-2 text-xs">
                <div className="font-bold">
                  {esc.chwCode} | Client {esc.clientCode} | Due {esc.dueDate}
                </div>
                <div>{esc.note}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
