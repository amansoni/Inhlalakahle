import type { InstrumentCode, ScreeningEvaluation } from '../data/screeningInstruments.ts';
import type { QueuedSyncItem } from '../firebase.ts';

const STORE_KEY = 'ubuntumind_local_db_v1';
const ANALYTICS_CACHE_KEY = 'ubuntumind_supervisor_cache_v1';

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
  chwId: string;
  type: 'RISK_ALERT' | 'FOLLOW_UP';
  dueDate: string;
  status: 'PENDING' | 'DONE';
  note: string;
  updatedAt?: string;
}

export interface LocalReferralRecord {
  id: string;
  clientCode: string;
  facility: string;
  urgency: 'ROUTINE' | 'PRIORITY' | 'EMERGENCY';
  reason: 'SUICIDAL_RISK' | 'SEVERE_DISTRESS' | 'MODERATE_DISTRESS';
  status: 'PENDING' | 'ATTENDED' | 'MISSED' | 'COMPLETED';
  chwId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface LocalSmsAlertRecord {
  id: string;
  to: string;
  body: string;
  status: 'QUEUED' | 'SENT';
  createdAt: string;
  sentAt?: string;
}

export interface LocalDbState {
  chwId: string;
  supervisorPhone: string;
  screenings: LocalScreeningRecord[];
  tasks: LocalTaskRecord[];
  referrals: LocalReferralRecord[];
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
  }>;
}

const DEFAULT_STATE: LocalDbState = {
  chwId: 'CHW-001',
  supervisorPhone: '+254700000999',
  screenings: [],
  tasks: [],
  referrals: [],
  syncQueue: [],
  smsQueue: [],
  lastSyncAt: null,
};

export function loadLocalState(): LocalDbState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    return { ...DEFAULT_STATE, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveLocalState(state: LocalDbState): LocalDbState {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
  return state;
}

export function updateChwProfileOffline(chwId: string, supervisorPhone: string): LocalDbState {
  const state = loadLocalState();
  const cleanChw = chwId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
  const cleanPhone = supervisorPhone.trim().slice(0, 24);
  if (cleanChw.length >= 2) state.chwId = cleanChw;
  if (cleanPhone.length >= 5) state.supervisorPhone = cleanPhone;
  return saveLocalState(state);
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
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
    chw: state.chwId,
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
    chwId: state.chwId,
    type: input.evaluation.highRisk ? 'RISK_ALERT' : 'FOLLOW_UP',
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
      type: task.type,
      dueDate: task.dueDate,
      status: task.status,
      note: task.note,
    },
  });

  let smsAlert: LocalSmsAlertRecord | null = null;
  if (input.evaluation.highRisk) {
    const smsId = makeId('SMS');
    const msg = `ALERT MH ${state.chwId} CLIENT:${input.clientCode} ${input.instrument}:${input.evaluation.total} SH:${input.evaluation.selfHarmFlag ? 'YES' : 'NO'} URGENT CALLBACK`.slice(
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
      payload: { status: task.status },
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
  const id = makeId('REF');
  const referral: LocalReferralRecord = {
    id,
    clientCode: input.clientCode,
    facility: input.facility,
    urgency: input.urgency,
    reason: input.reason,
    status: 'PENDING',
    chwId: state.chwId,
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
      facility: referral.facility,
      urgency: referral.urgency,
      reason: referral.reason,
      status: referral.status,
      chwId: referral.chwId,
    },
  });
  saveLocalState(state);
  return state;
}

export function updateReferralStatusOffline(
  refId: string,
  status: 'PENDING' | 'ATTENDED' | 'MISSED' | 'COMPLETED'
): LocalDbState {
  const state = loadLocalState();
  const ref = state.referrals.find((r) => r.id === refId);
  if (ref) {
    ref.status = status;
    ref.updatedAt = new Date().toISOString();
    state.syncQueue.push({
      collection: 'referrals',
      id: ref.id,
      op: 'update',
      payload: { status: ref.status },
    });
    saveLocalState(state);
  }
  return state;
}

export function computeLocalSupervisorAnalytics(state: LocalDbState): SupervisorAnalyticsSnapshot {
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

  for (const s of state.screenings) {
    const row = ensure(s.chw);
    row.screenings += 1;
    if (s.i === 'GAD7') row.gad7Count += 1;
    else row.phq9Count += 1;
    if (s.hr === 1) row.highRiskCount += 1;
  }

  for (const r of state.referrals) {
    const row = ensure(r.chwId);
    row.referralsTotal += 1;
    if (r.status === 'ATTENDED' || r.status === 'COMPLETED') row.referralsConverted += 1;
    else if (r.status === 'MISSED') row.referralsMissed += 1;
    else row.referralsPending += 1;
  }

  const pendingEscalations: SupervisorAnalyticsSnapshot['pendingEscalations'] = [];
  for (const t of state.tasks) {
    if (t.type === 'RISK_ALERT' && t.status === 'PENDING') {
      const row = ensure(t.chwId || state.chwId);
      row.pendingRiskAlerts += 1;
      pendingEscalations.push({
        id: t.id,
        chwCode: t.chwId || state.chwId,
        clientCode: t.clientCode,
        note: t.note,
        dueDate: t.dueDate,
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
