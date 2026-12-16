import type { AppSessionProfile } from '../config/rolesConfig.ts';
import type { InstrumentCode, ScreeningEvaluation } from '../data/screeningInstruments.ts';
import type { QueuedSyncItem } from '../firebase.ts';

const STORE_KEY = 'ubuntumind_local_db_v1';
const ANALYTICS_CACHE_KEY = 'ubuntumind_supervisor_cache_v1';

export type EscalationStage = 'NONE' | 'PENDING_SUPERVISOR' | 'ESCALATED_SPECIALIST' | 'RESOLVED';
export type ReferralStatus = 'PENDING_SUPERVISOR' | 'CONFIRMED_FOR_SPECIALIST' | 'CLOSED_LOOP' | 'MISSED';

export interface LocalHouseholdRecord {
  id: string;
  householdCode: string;
  chwCode: string;
  clientCodes: string[];
  updatedAt: string;
}

export interface LocalScreeningRecord {
  id: string;
  c: string;
  a: string;
  p?: string;
  i: InstrumentCode;
  ans: number[];
  s: number;
  sev: string;
  hr: number;
  sh: number;
  chw: string;
  ts: string;
}

export interface LocalTaskRecord {
  id: string;
  clientCode: string;
  chwCode: string;
  type: 'RISK_ALERT' | 'FOLLOW_UP' | 'USSD_CALLBACK' | 'REFERRAL_REVIEW';
  escalationStage: EscalationStage;
  dueDate: string;
  status: 'PENDING' | 'DONE';
  note: string;
  supervisorNote?: string;
  specialistGuidance?: string;
  updatedAt?: string;
}

export interface LocalReferralRecord {
  id: string;
  clientCode: string;
  chwId: string;
  facility: string;
  urgency: 'ROUTINE' | 'PRIORITY' | 'EMERGENCY';
  reason: 'SUICIDAL_RISK' | 'SEVERE_DISTRESS' | 'MODERATE_DISTRESS';
  status: ReferralStatus;
  supervisorNote?: string;
  specialistOutcome?: string;
  specialistGuidance?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface LocalSupervisionReport {
  id: string;
  chwCode: string;
  supervisorUid: string;
  period: string;
  screeningCompletionPct: number;
  summary: string;
  createdAt: string;
}

export interface LocalSmsAlertRecord {
  id: string;
  to: string;
  body: string;
  status: 'QUEUED' | 'SENT';
  createdAt: string;
  sentAt?: string;
}

export const STAFF_PROFILES: AppSessionProfile[] = [
  {
    uid: 'chw-001',
    email: 'chw1@district.health',
    displayName: 'CHW Amina (CHW-001)',
    role: 'chw',
    chwCode: 'CHW-001',
    supervisedChws: [],
    active: true,
  },
  {
    uid: 'chw-002',
    email: 'chw2@district.health',
    displayName: 'CHW Musa (CHW-002)',
    role: 'chw',
    chwCode: 'CHW-002',
    supervisedChws: [],
    active: true,
  },
  {
    uid: 'sup-001',
    email: 'supervisor@district.health',
    displayName: 'Supervisor Grace (CHW-001, CHW-002)',
    role: 'supervisor',
    chwCode: '',
    supervisedChws: ['CHW-001', 'CHW-002'],
    active: true,
  },
  {
    uid: 'spec-001',
    email: 'specialist@district.health',
    displayName: 'Dr. Okonkwo (MH Specialist)',
    role: 'specialist',
    chwCode: '',
    supervisedChws: [],
    active: true,
  },
  {
    uid: 'mgr-001',
    email: 'amansoni.za@gmail.com',
    displayName: 'District Health Officer',
    role: 'program_manager',
    chwCode: '',
    supervisedChws: [],
    active: true,
  },
];

export interface LocalDbState {
  activeSession: AppSessionProfile;
  supervisorPhone: string;
  households: LocalHouseholdRecord[];
  screenings: LocalScreeningRecord[];
  tasks: LocalTaskRecord[];
  referrals: LocalReferralRecord[];
  supervisionReports: LocalSupervisionReport[];
  syncQueue: QueuedSyncItem[];
  smsQueue: LocalSmsAlertRecord[];
  lastSyncAt: string | null;
}

export interface SupervisorChwRow {
  chwCode: string;
  screenings: number;
  phq9Count: number;
  gad7Count: number;
  highRiskCount: number;
  referralsTotal: number;
  referralsConverted: number;
  referralsMissed: number;
  referralsPending: number;
  referralConversionPct: number;
  pendingRiskAlerts: number;
}

export interface SupervisorAnalyticsSnapshot {
  generatedAt: string;
  source: 'synced-server' | 'local-offline';
  totals: {
    chwCount: number;
    screenings: number;
    highRiskCount: number;
    referralsTotal: number;
    referralsConverted: number;
    pendingRiskAlerts: number;
    ussdCallbacks: number;
    smsOptIns: number;
  };
  chwRows: SupervisorChwRow[];
  pendingEscalations: Array<{
    id: string;
    chwCode: string;
    clientCode: string;
    note: string;
    dueDate: string;
    escalationStage?: string;
  }>;
}

const DEFAULT_STATE: LocalDbState = {
  activeSession: STAFF_PROFILES[0],
  supervisorPhone: '+254700000999',
  households: [
    {
      id: 'HH-101',
      householdCode: 'HH-101',
      chwCode: 'CHW-001',
      clientCodes: ['C-102', 'C-104'],
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'HH-201',
      householdCode: 'HH-201',
      chwCode: 'CHW-002',
      clientCodes: ['C-201'],
      updatedAt: new Date().toISOString(),
    },
  ],
  screenings: [],
  tasks: [],
  referrals: [],
  supervisionReports: [],
  syncQueue: [],
  smsQueue: [],
  lastSyncAt: null,
};

export function loadLocalState(): LocalDbState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<LocalDbState>;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      activeSession: parsed.activeSession || DEFAULT_STATE.activeSession,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveLocalState(state: LocalDbState): LocalDbState {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
  return state;
}

export function switchActiveSession(profile: AppSessionProfile): LocalDbState {
  const state = loadLocalState();
  state.activeSession = profile;
  return saveLocalState(state);
}

export function updateSupervisorPhoneOffline(supervisorPhone: string): LocalDbState {
  const state = loadLocalState();
  const cleanPhone = supervisorPhone.trim().slice(0, 24);
  if (cleanPhone.length >= 5) state.supervisorPhone = cleanPhone;
  return saveLocalState(state);
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

// Role-based visibility filters enforced in client state
export function getVisibleHouseholds(state: LocalDbState): LocalHouseholdRecord[] {
  const s = state.activeSession;
  if (s.role === 'chw') return state.households.filter((h) => h.chwCode === s.chwCode);
  if (s.role === 'supervisor') return state.households.filter((h) => s.supervisedChws.includes(h.chwCode));
  return [];
}

export function getVisibleScreenings(state: LocalDbState): LocalScreeningRecord[] {
  const s = state.activeSession;
  if (s.role === 'chw') return state.screenings.filter((r) => r.chw === s.chwCode);
  if (s.role === 'supervisor') return state.screenings.filter((r) => s.supervisedChws.includes(r.chw));
  return [];
}

export function getVisibleTasks(state: LocalDbState): LocalTaskRecord[] {
  const s = state.activeSession;
  if (s.role === 'chw') return state.tasks.filter((t) => t.chwCode === s.chwCode);
  if (s.role === 'supervisor') return state.tasks.filter((t) => s.supervisedChws.includes(t.chwCode));
  if (s.role === 'specialist') {
    return state.tasks.filter(
      (t) => t.escalationStage === 'ESCALATED_SPECIALIST' || t.type === 'REFERRAL_REVIEW'
    );
  }
  return [];
}

export function getVisibleReferrals(state: LocalDbState): LocalReferralRecord[] {
  const s = state.activeSession;
  if (s.role === 'chw') return state.referrals.filter((r) => r.chwId === s.chwCode);
  if (s.role === 'supervisor') return state.referrals.filter((r) => s.supervisedChws.includes(r.chwId));
  if (s.role === 'specialist') {
    return state.referrals.filter((r) =>
      ['CONFIRMED_FOR_SPECIALIST', 'CLOSED_LOOP', 'MISSED'].includes(r.status)
    );
  }
  return [];
}

export function recordHouseholdOffline(householdCode: string, clientCode: string): LocalDbState {
  const state = loadLocalState();
  if (state.activeSession.role !== 'chw') return state;
  const hhCode = householdCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  const clCode = clientCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
  if (!hhCode || !clCode) return state;

  const now = new Date().toISOString();
  let hh = state.households.find((h) => h.householdCode === hhCode && h.chwCode === state.activeSession.chwCode);
  if (!hh) {
    hh = {
      id: hhCode,
      householdCode: hhCode,
      chwCode: state.activeSession.chwCode,
      clientCodes: [clCode],
      updatedAt: now,
    };
    state.households.unshift(hh);
  } else if (!hh.clientCodes.includes(clCode) && hh.clientCodes.length < 15) {
    hh.clientCodes = [...hh.clientCodes, clCode];
    hh.updatedAt = now;
  }

  state.syncQueue.push({
    collection: 'households',
    id: hh.id,
    op: 'create',
    payload: {
      id: hh.id,
      householdCode: hh.householdCode,
      chwCode: hh.chwCode,
      clientCodes: hh.clientCodes,
    },
  });
  return saveLocalState(state);
}

export function recordScreeningOffline(input: {
  clientCode: string;
  ageBand: string;
  phone: string;
  instrument: InstrumentCode;
  answers: number[];
  evaluation: ScreeningEvaluation;
}): { state: LocalDbState; record: LocalScreeningRecord; smsAlert: LocalSmsAlertRecord | null } {
  const state = loadLocalState();
  const chwCode = state.activeSession.chwCode || 'CHW-001';
  const now = new Date().toISOString();
  const screeningId = makeId('SCR');

  const record: LocalScreeningRecord = {
    id: screeningId,
    c: input.clientCode,
    a: input.ageBand,
    p: input.phone || '',
    i: input.instrument,
    ans: input.answers,
    s: input.evaluation.total,
    sev: input.evaluation.severity,
    hr: input.evaluation.highRisk ? 1 : 0,
    sh: input.evaluation.selfHarmFlag ? 1 : 0,
    chw: chwCode,
    ts: now,
  };

  state.screenings.unshift(record);
  state.syncQueue.push({
    collection: 'screenings',
    id: screeningId,
    op: 'create',
    payload: {
      id: record.id,
      c: record.c,
      a: record.a,
      p: record.p,
      i: record.i,
      ans: record.ans,
      s: record.s,
      sev: record.sev,
      hr: record.hr,
      sh: record.sh,
      chw: record.chw,
      ts: record.ts,
    },
  });

  const dueDays = input.evaluation.highRisk ? 1 : input.evaluation.total >= 10 ? 7 : 14;
  const dueDate = new Date(Date.now() + dueDays * 86400000).toISOString().slice(0, 10);
  const taskId = makeId('TSK');
  const task: LocalTaskRecord = {
    id: taskId,
    clientCode: input.clientCode,
    chwCode,
    type: input.evaluation.highRisk ? 'RISK_ALERT' : 'FOLLOW_UP',
    escalationStage: input.evaluation.highRisk ? 'PENDING_SUPERVISOR' : 'NONE',
    dueDate,
    status: 'PENDING',
    note: `${input.instrument}=${input.evaluation.total} (${input.evaluation.severity})`.slice(0, 160),
  };

  state.tasks.unshift(task);
  state.syncQueue.push({
    collection: 'tasks',
    id: taskId,
    op: 'create',
    payload: {
      id: task.id,
      clientCode: task.clientCode,
      chwCode: task.chwCode,
      type: task.type,
      escalationStage: task.escalationStage,
      dueDate: task.dueDate,
      status: task.status,
      note: task.note,
    },
  });

  let smsAlert: LocalSmsAlertRecord | null = null;
  if (input.evaluation.highRisk) {
    const smsId = makeId('SMS');
    const msg = `ALERT MH ${chwCode} CLIENT:${input.clientCode} ${input.instrument}:${input.evaluation.total} SH:${input.evaluation.selfHarmFlag ? 'YES' : 'NO'} URGENT CALLBACK`.slice(
      0,
      160
    );
    smsAlert = {
      id: smsId,
      to: state.supervisorPhone,
      body: msg,
      status: 'QUEUED',
      createdAt: now,
    };
    state.smsQueue.unshift(smsAlert);
    state.syncQueue.push({
      collection: 'sms_alerts',
      id: smsId,
      op: 'create',
      payload: {
        id: smsAlert.id,
        to: smsAlert.to,
        body: smsAlert.body,
        status: smsAlert.status,
      },
    });
  }

  saveLocalState(state);
  return { state, record, smsAlert };
}

export function updateTaskStatusOffline(taskId: string, status: 'PENDING' | 'DONE'): LocalDbState {
  const state = loadLocalState();
  const task = state.tasks.find((t) => t.id === taskId);
  if (task) {
    task.status = status;
    task.updatedAt = new Date().toISOString();
    state.syncQueue.push({
      collection: 'tasks',
      id: task.id,
      op: 'update',
      payload: { status: task.status, chwCode: task.chwCode },
    });
    saveLocalState(state);
  }
  return state;
}

export function reassignTaskOffline(taskId: string, targetChw: string): LocalDbState {
  const state = loadLocalState();
  if (state.activeSession.role !== 'supervisor') return state;
  if (!state.activeSession.supervisedChws.includes(targetChw)) return state;
  const task = state.tasks.find((t) => t.id === taskId);
  if (task && state.activeSession.supervisedChws.includes(task.chwCode)) {
    task.chwCode = targetChw;
    task.updatedAt = new Date().toISOString();
    state.syncQueue.push({
      collection: 'tasks',
      id: task.id,
      op: 'update',
      payload: { chwCode: targetChw },
    });
    saveLocalState(state);
  }
  return state;
}

export function escalateOrResolveAlertOffline(
  taskId: string,
  action: 'ESCALATE' | 'RESOLVE',
  supervisorNote: string
): LocalDbState {
  const state = loadLocalState();
  if (state.activeSession.role !== 'supervisor') return state;
  const task = state.tasks.find((t) => t.id === taskId);
  if (task && state.activeSession.supervisedChws.includes(task.chwCode)) {
    task.supervisorNote = supervisorNote.slice(0, 200);
    if (action === 'RESOLVE') {
      task.escalationStage = 'RESOLVED';
      task.status = 'DONE';
    } else {
      task.escalationStage = 'ESCALATED_SPECIALIST';
    }
    task.updatedAt = new Date().toISOString();
    state.syncQueue.push({
      collection: 'tasks',
      id: task.id,
      op: 'update',
      payload: {
        chwCode: task.chwCode,
        escalationStage: task.escalationStage,
        supervisorNote: task.supervisorNote,
        status: task.status,
      },
    });
    saveLocalState(state);
  }
  return state;
}

export function recordReferralOffline(input: {
  clientCode: string;
  facility: string;
  urgency: 'ROUTINE' | 'PRIORITY' | 'EMERGENCY';
  reason: 'SUICIDAL_RISK' | 'SEVERE_DISTRESS' | 'MODERATE_DISTRESS';
}): LocalDbState {
  const state = loadLocalState();
  const chwCode = state.activeSession.chwCode || 'CHW-001';
  const id = makeId('REF');
  const referral: LocalReferralRecord = {
    id,
    clientCode: input.clientCode,
    chwId: chwCode,
    facility: input.facility,
    urgency: input.urgency,
    reason: input.reason,
    status: 'PENDING_SUPERVISOR',
    createdAt: new Date().toISOString(),
  };
  state.referrals.unshift(referral);
  state.syncQueue.push({
    collection: 'referrals',
    id,
    op: 'create',
    payload: {
      id: referral.id,
      clientCode: referral.clientCode,
      chwId: referral.chwId,
      facility: referral.facility,
      urgency: referral.urgency,
      reason: referral.reason,
      status: referral.status,
    },
  });
  saveLocalState(state);
  return state;
}

export function confirmReferralOffline(referralId: string, supervisorNote: string): LocalDbState {
  const state = loadLocalState();
  if (state.activeSession.role !== 'supervisor') return state;
  const ref = state.referrals.find((r) => r.id === referralId);
  if (ref && state.activeSession.supervisedChws.includes(ref.chwId) && ref.status === 'PENDING_SUPERVISOR') {
    ref.status = 'CONFIRMED_FOR_SPECIALIST';
    ref.supervisorNote = supervisorNote.slice(0, 200);
    ref.updatedAt = new Date().toISOString();
    state.syncQueue.push({
      collection: 'referrals',
      id: ref.id,
      op: 'update',
      payload: { status: ref.status, supervisorNote: ref.supervisorNote },
    });
    saveLocalState(state);
  }
  return state;
}

export function recordSupervisionReportOffline(input: {
  chwCode: string;
  period: string;
  screeningCompletionPct: number;
  summary: string;
}): LocalDbState {
  const state = loadLocalState();
  if (state.activeSession.role !== 'supervisor') return state;
  if (!state.activeSession.supervisedChws.includes(input.chwCode)) return state;
  const id = makeId('SUPREP');
  const rep: LocalSupervisionReport = {
    id,
    chwCode: input.chwCode,
    supervisorUid: state.activeSession.uid,
    period: input.period.slice(0, 24),
    screeningCompletionPct: Math.max(0, Math.min(100, input.screeningCompletionPct)),
    summary: input.summary.slice(0, 300),
    createdAt: new Date().toISOString(),
  };
  state.supervisionReports.unshift(rep);
  state.syncQueue.push({
    collection: 'supervision_reports',
    id,
    op: 'create',
    payload: {
      id: rep.id,
      chwCode: rep.chwCode,
      period: rep.period,
      screeningCompletionPct: rep.screeningCompletionPct,
      summary: rep.summary,
    },
  });
  saveLocalState(state);
  return state;
}

export function mergeRemoteWorkspaceState(remote: {
  households?: LocalHouseholdRecord[];
  screenings?: LocalScreeningRecord[];
  tasks?: LocalTaskRecord[];
  referrals?: LocalReferralRecord[];
  supervisionReports?: LocalSupervisionReport[];
}): LocalDbState {
  const state = loadLocalState();
  const mergeById = <T extends { id: string }>(local: T[], incoming: T[] = []): T[] => {
    const map = new Map<string, T>();
    for (const item of local) map.set(item.id, item);
    for (const item of incoming) map.set(item.id, item);
    return Array.from(map.values());
  };

  if (remote.households) state.households = mergeById(state.households, remote.households);
  if (remote.screenings) state.screenings = mergeById(state.screenings, remote.screenings);
  if (remote.tasks) state.tasks = mergeById(state.tasks, remote.tasks);
  if (remote.referrals) state.referrals = mergeById(state.referrals, remote.referrals);
  if (remote.supervisionReports) {
    state.supervisionReports = mergeById(state.supervisionReports, remote.supervisionReports);
  }
  return saveLocalState(state);
}

export function computeLocalSupervisorAnalytics(state: LocalDbState): SupervisorAnalyticsSnapshot {
  const s = state.activeSession;
  const allowedSet = s.role === 'supervisor' ? new Set(s.supervisedChws) : null;
  const byChw = new Map<string, Omit<SupervisorChwRow, 'referralConversionPct'>>();
  const ensure = (code: string) => {
    const k = code || 'CHW-001';
    if (!byChw.has(k)) {
      byChw.set(k, {
        chwCode: k,
        screenings: 0,
        phq9Count: 0,
        gad7Count: 0,
        highRiskCount: 0,
        referralsTotal: 0,
        referralsConverted: 0,
        referralsMissed: 0,
        referralsPending: 0,
        pendingRiskAlerts: 0,
      });
    }
    return byChw.get(k)!;
  };

  for (const sc of state.screenings) {
    if (allowedSet && !allowedSet.has(sc.chw)) continue;
    const row = ensure(sc.chw);
    row.screenings += 1;
    if (sc.i === 'GAD7') row.gad7Count += 1;
    else row.phq9Count += 1;
    if (sc.hr === 1) row.highRiskCount += 1;
  }

  for (const r of state.referrals) {
    if (allowedSet && !allowedSet.has(r.chwId)) continue;
    const row = ensure(r.chwId);
    row.referralsTotal += 1;
    if (r.status === 'CLOSED_LOOP') row.referralsConverted += 1;
    else if (r.status === 'MISSED') row.referralsMissed += 1;
    else row.referralsPending += 1;
  }

  const pendingEscalations: SupervisorAnalyticsSnapshot['pendingEscalations'] = [];
  for (const t of state.tasks) {
    if (allowedSet && !allowedSet.has(t.chwCode)) continue;
    if (t.type === 'RISK_ALERT' && t.status === 'PENDING') {
      const row = ensure(t.chwCode);
      row.pendingRiskAlerts += 1;
      pendingEscalations.push({
        id: t.id,
        chwCode: t.chwCode,
        clientCode: s.role === 'program_manager' ? 'ANONYMIZED' : t.clientCode,
        note: s.role === 'program_manager' ? 'High-risk alert' : t.note,
        dueDate: t.dueDate,
        escalationStage: t.escalationStage,
      });
    }
  }

  const chwRows: SupervisorChwRow[] = Array.from(byChw.values()).map((r) => ({
    ...r,
    referralConversionPct: r.referralsTotal > 0 ? Math.round((r.referralsConverted / r.referralsTotal) * 100) : 0,
  }));

  return {
    generatedAt: new Date().toISOString(),
    source: 'local-offline',
    totals: {
      chwCount: chwRows.length,
      screenings: chwRows.reduce((a, b) => a + b.screenings, 0),
      highRiskCount: chwRows.reduce((a, b) => a + b.highRiskCount, 0),
      referralsTotal: chwRows.reduce((a, b) => a + b.referralsTotal, 0),
      referralsConverted: chwRows.reduce((a, b) => a + b.referralsConverted, 0),
      pendingRiskAlerts: pendingEscalations.length,
      ussdCallbacks: 0,
      smsOptIns: 0,
    },
    chwRows,
    pendingEscalations,
  };
}

export function saveCachedSupervisorAnalytics(snapshot: SupervisorAnalyticsSnapshot): void {
  localStorage.setItem(ANALYTICS_CACHE_KEY, JSON.stringify(snapshot));
}

export function loadCachedSupervisorAnalytics(): SupervisorAnalyticsSnapshot | null {
  try {
    const raw = localStorage.getItem(ANALYTICS_CACHE_KEY);
    return raw ? (JSON.parse(raw) as SupervisorAnalyticsSnapshot) : null;
  } catch {
    return null;
  }
}

export function triggerNativeSmsFallback(to: string, body: string): boolean {
  const w = window as unknown as {
    AndroidSmsBridge?: { sendDirectSms?: (phone: string, msg: string) => void };
  };
  if (typeof window !== 'undefined' && w.AndroidSmsBridge && typeof w.AndroidSmsBridge.sendDirectSms === 'function') {
    w.AndroidSmsBridge.sendDirectSms(to, body);
    return true;
  }
  if (typeof window !== 'undefined') {
    window.location.href = `sms:${encodeURIComponent(to)}?body=${encodeURIComponent(body)}`;
    return true;
  }
  return false;
}
