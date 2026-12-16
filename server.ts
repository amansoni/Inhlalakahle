import 'dotenv/config';
import express from 'express';
import compression from 'compression';
import path from 'path';
import zlib from 'zlib';
import { createServer as createViteServer } from 'vite';
import { parseAndValidateSms } from './server/sms/smsParser.ts';
import { handleUssdRequest, type UssdStore } from './server/ussd/ussdHandler.ts';
import {
  getActorFromRequest,
  requireRole,
  resolveChwForPatientMessage,
  type CaseloadMapping,
  type RequestActor,
  type ServerRole,
  type ServerUserAccount,
} from './server/rbac/rbacMiddleware.ts';

const MAX_PAYLOAD_BYTES = 256 * 1024;
const ALLOWED_COLLECTIONS = new Set([
  'households',
  'screenings',
  'tasks',
  'referrals',
  'sms_alerts',
  'supervision_reports',
]);

const app = express();
app.disable('x-powered-by');
app.use(compression());

app.use('/api/sync/batch', (req, res, next) => {
  if (req.headers['content-encoding'] === 'gzip') {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_PAYLOAD_BYTES) {
        aborted = true;
        res.status(413).json({ error: 'Compressed payload too large' });
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      zlib.gunzip(Buffer.concat(chunks), { maxOutputLength: MAX_PAYLOAD_BYTES * 2 }, (err, decoded) => {
        if (err) {
          res.status(400).json({ error: 'Invalid gzip payload' });
          return;
        }
        try {
          req.body = JSON.parse(decoded.toString('utf8'));
          next();
        } catch {
          res.status(400).json({ error: 'Invalid JSON inside gzip' });
        }
      });
    });
  } else {
    next();
  }
});

app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));

// Authenticated staff directory (never contains SMS/USSD-only patients)
const usersMap = new Map<string, ServerUserAccount>([
  [
    'chw-001',
    {
      uid: 'chw-001',
      email: 'chw1@district.health',
      displayName: 'CHW Amina (CHW-001)',
      role: 'chw',
      chwCode: 'CHW-001',
      supervisedChws: [],
      active: true,
    },
  ],
  [
    'chw-002',
    {
      uid: 'chw-002',
      email: 'chw2@district.health',
      displayName: 'CHW Musa (CHW-002)',
      role: 'chw',
      chwCode: 'CHW-002',
      supervisedChws: [],
      active: true,
    },
  ],
  [
    'sup-001',
    {
      uid: 'sup-001',
      email: 'supervisor@district.health',
      displayName: 'Supervisor Grace',
      role: 'supervisor',
      chwCode: '',
      supervisedChws: ['CHW-001', 'CHW-002'],
      active: true,
    },
  ],
  [
    'spec-001',
    {
      uid: 'spec-001',
      email: 'specialist@district.health',
      displayName: 'Dr. Okonkwo (MH Specialist)',
      role: 'specialist',
      chwCode: '',
      supervisedChws: [],
      active: true,
    },
  ],
  [
    'mgr-001',
    {
      uid: 'mgr-001',
      email: 'amansoni.za@gmail.com',
      displayName: 'District Health Officer',
      role: 'program_manager',
      chwCode: '',
      supervisedChws: [],
      active: true,
    },
  ],
]);

// Patient-to-CHW caseload index for SMS/USSD matching without patient accounts
const caseload: CaseloadMapping = {
  clientToChw: new Map<string, string>([
    ['C-102', 'CHW-001'],
    ['C-104', 'CHW-001'],
    ['C-201', 'CHW-002'],
  ]),
  phoneToClientAndChw: new Map<string, { clientCode: string; chwCode: string }>([
    ['+254711000104', { clientCode: 'C-104', chwCode: 'CHW-001' }],
    ['+254711000201', { clientCode: 'C-201', chwCode: 'CHW-002' }],
  ]),
  defaultChwCode: 'CHW-001',
};

const programSettings = {
  districtName: 'Kisumu Rural Health District',
  supervisorSms: process.env.SUPERVISOR_PHONE || '+254700000999',
  phq9EscalationThreshold: 15,
  gad7EscalationThreshold: 15,
  updatedAt: new Date().toISOString(),
};

const memoryStore: UssdStore & {
  households: Map<string, Record<string, unknown>>;
  sms_alerts: Map<string, Record<string, unknown>>;
  supervision_reports: Map<string, Record<string, unknown>>;
} = {
  households: new Map(),
  screenings: new Map(),
  tasks: new Map(),
  referrals: new Map(),
  sms_alerts: new Map(),
  supervision_reports: new Map(),
  callbacks: [],
  smsOptIns: new Map(),
};

async function dispatchSupervisorSms(to: string, message: string) {
  const safeTo = String(to || programSettings.supervisorSms).slice(0, 24);
  const safeMsg = String(message || '').slice(0, 160);
  const alertRecord: Record<string, unknown> = {
    to: safeTo,
    message: safeMsg,
    status: 'DISPATCHED',
    timestamp: new Date().toISOString(),
  };

  const atUser = process.env.AT_USERNAME;
  const atKey = process.env.AT_API_KEY;
  if (atUser && atKey) {
    try {
      const form = new URLSearchParams({
        username: atUser,
        to: safeTo,
        message: safeMsg,
      });
      await fetch('https://api.africastalking.com/version1/messaging', {
        method: 'POST',
        headers: {
          apiKey: atKey,
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
    } catch {
      alertRecord.status = 'QUEUED_RETRY';
    }
  }

  memoryStore.sms_alerts.set(`SRV-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, alertRecord);
  return alertRecord;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: 'offline-sync-gateway' });
});

// Returns role-scoped operational records synced to the gateway (never exposes unauthorized records)
app.get('/api/workspace/state', (req, res) => {
  const actor = getActorFromRequest(req, usersMap);
  if (!actor) {
    res.status(401).json({ error: 'Active staff account required' });
    return;
  }

  const allScreenings = Array.from(memoryStore.screenings.values());
  const allTasks = Array.from(memoryStore.tasks.values());
  const allReferrals = Array.from(memoryStore.referrals.values());
  const allHouseholds = Array.from(memoryStore.households.values());
  const allReports = Array.from(memoryStore.supervision_reports.values());

  if (actor.role === 'chw') {
    res.json({
      role: actor.role,
      households: allHouseholds.filter((h) => h.chwCode === actor.chwCode),
      screenings: allScreenings.filter((s) => s.chw === actor.chwCode),
      tasks: allTasks.filter((t) => (t.chwCode || t.chwId) === actor.chwCode),
      referrals: allReferrals.filter((r) => r.chwId === actor.chwCode),
      supervisionReports: [],
    });
    return;
  }

  if (actor.role === 'supervisor') {
    const allowed = new Set(actor.supervisedChws);
    res.json({
      role: actor.role,
      households: allHouseholds.filter((h) => allowed.has(String(h.chwCode))),
      screenings: allScreenings.filter((s) => allowed.has(String(s.chw))),
      tasks: allTasks.filter((t) => allowed.has(String(t.chwCode || t.chwId))),
      referrals: allReferrals.filter((r) => allowed.has(String(r.chwId))),
      supervisionReports: allReports.filter((rep) => rep.supervisorUid === actor.uid),
    });
    return;
  }

  if (actor.role === 'specialist') {
    // Specialists see ONLY escalated risk alerts and confirmed/closed referrals + clinical notes
    res.json({
      role: actor.role,
      households: [],
      screenings: [],
      tasks: allTasks.filter(
        (t) => t.escalationStage === 'ESCALATED_SPECIALIST' || t.type === 'REFERRAL_REVIEW'
      ),
      referrals: allReferrals.filter((r) =>
        ['CONFIRMED_FOR_SPECIALIST', 'CLOSED_LOOP', 'MISSED'].includes(String(r.status))
      ),
      supervisionReports: [],
    });
    return;
  }

  // program_manager: aggregate/anonymized only; zero patient-level rows
  res.json({
    role: actor.role,
    households: [],
    screenings: [],
    tasks: [],
    referrals: [],
    supervisionReports: allReports,
  });
});

app.post(
  '/api/sync/batch',
  requireRole(['chw', 'supervisor', 'specialist'], usersMap),
  (req, res) => {
    const actor = (req as express.Request & { actor: RequestActor }).actor;
    const body = req.body as { chwId?: unknown; records?: unknown } | undefined;
    const records = body?.records;

    if (!Array.isArray(records) || records.length > 50) {
      res.status(400).json({ error: 'records array (max 50) required' });
      return;
    }

    let accepted = 0;
    for (const item of records) {
      if (
        !item ||
        typeof item !== 'object' ||
        typeof item.collection !== 'string' ||
        !ALLOWED_COLLECTIONS.has(item.collection) ||
        typeof item.id !== 'string' ||
        !/^[A-Za-z0-9_-]{2,64}$/.test(item.id) ||
        !item.payload ||
        typeof item.payload !== 'object'
      ) {
        continue;
      }

      const payload = item.payload as Record<string, unknown>;

      if (actor.role === 'chw') {
        if (item.collection === 'supervision_reports') continue;
        if (item.collection === 'screenings') {
          const clientCode = String(payload.c || '').toUpperCase();
          if (clientCode) caseload.clientToChw.set(clientCode, actor.chwCode);
          if (typeof payload.p === 'string' && payload.p.trim()) {
            caseload.phoneToClientAndChw.set(payload.p.trim(), {
              clientCode,
              chwCode: actor.chwCode,
            });
          }
          memoryStore.screenings.set(item.id, { ...payload, chw: actor.chwCode, syncedBy: actor.uid });
          accepted += 1;
        } else if (item.collection === 'households') {
          const codes = Array.isArray(payload.clientCodes) ? payload.clientCodes : [];
          for (const c of codes) {
            caseload.clientToChw.set(String(c).toUpperCase(), actor.chwCode);
          }
          memoryStore.households.set(item.id, { ...payload, chwCode: actor.chwCode });
          accepted += 1;
        } else if (item.collection === 'tasks') {
          memoryStore.tasks.set(item.id, { ...payload, chwCode: actor.chwCode });
          accepted += 1;
        } else if (item.collection === 'referrals') {
          memoryStore.referrals.set(item.id, {
            ...payload,
            chwId: actor.chwCode,
            status: payload.status || 'PENDING_SUPERVISOR',
          });
          accepted += 1;
        } else if (item.collection === 'sms_alerts') {
          memoryStore.sms_alerts.set(item.id, { ...payload, chwCode: actor.chwCode });
          accepted += 1;
        }
      } else if (actor.role === 'supervisor') {
        if (item.collection === 'supervision_reports') {
          memoryStore.supervision_reports.set(item.id, { ...payload, supervisorUid: actor.uid });
          accepted += 1;
        } else if (item.collection === 'tasks') {
          const targetChw = String(payload.chwCode || '');
          if (actor.supervisedChws.includes(targetChw)) {
            const existing = memoryStore.tasks.get(item.id) || {};
            memoryStore.tasks.set(item.id, { ...existing, ...payload });
            accepted += 1;
          }
        } else if (item.collection === 'referrals') {
          const existing = memoryStore.referrals.get(item.id) || {};
          memoryStore.referrals.set(item.id, { ...existing, ...payload });
          accepted += 1;
        }
      } else if (actor.role === 'specialist') {
        if (item.collection === 'referrals') {
          const existing = memoryStore.referrals.get(item.id);
          if (existing && existing.status === 'CONFIRMED_FOR_SPECIALIST') {
            memoryStore.referrals.set(item.id, {
              ...existing,
              status: payload.status,
              specialistOutcome: payload.specialistOutcome,
              specialistGuidance: payload.specialistGuidance,
              updatedAt: new Date().toISOString(),
            });
            accepted += 1;
          }
        } else if (item.collection === 'tasks') {
          const existing = memoryStore.tasks.get(item.id);
          if (existing && existing.escalationStage === 'ESCALATED_SPECIALIST') {
            memoryStore.tasks.set(item.id, {
              ...existing,
              specialistGuidance: payload.specialistGuidance,
              escalationStage: payload.escalationStage || 'RESOLVED',
              status: payload.status || 'DONE',
              updatedAt: new Date().toISOString(),
            });
            accepted += 1;
          }
        }
      }
    }

    res.json({ ok: true, accepted });
  }
);

app.post(
  '/api/sms/dispatch-alerts',
  requireRole(['chw', 'supervisor'], usersMap),
  async (req, res) => {
    const alerts = (req.body as { alerts?: unknown })?.alerts;
    if (!Array.isArray(alerts) || alerts.length > 25) {
      res.status(400).json({ error: 'alerts array (max 25) required' });
      return;
    }

    let sent = 0;
    for (const a of alerts) {
      if (a && typeof a === 'object' && typeof a.to === 'string' && typeof a.body === 'string') {
        await dispatchSupervisorSms(a.to, a.body);
        sent += 1;
      }
    }
    res.json({ ok: true, sent });
  }
);

// Patient / CHW SMS-only inbound webhook: matches patient message to assigned CHW caseload without patient account
app.post('/api/sms/inbound', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const from = typeof body.from === 'string' ? body.from : typeof body.From === 'string' ? body.From : 'UNKNOWN';
  const text = typeof body.text === 'string' ? body.text : typeof body.Body === 'string' ? body.Body : '';

  const result = parseAndValidateSms(text, from);
  if (!result.valid || !result.record) {
    res.status(200).json({ valid: false, reply: result.reply });
    return;
  }

  const matched = resolveChwForPatientMessage(
    caseload,
    String(result.record.clientCode || ''),
    from
  );
  const nowIso = new Date().toISOString();

  if (result.formCode === 'SCR') {
    const id = `SMS-SCR-${Date.now()}`;
    memoryStore.screenings.set(id, {
      ...result.record,
      id,
      c: matched.clientCode,
      chw: matched.chwCode,
      i: result.record.instrument,
      s: result.record.total,
      hr: result.highRisk ? 1 : 0,
    });

    if (result.highRisk) {
      const taskId = `SMS-RISK-${Date.now().toString(36)}`;
      memoryStore.tasks.set(taskId, {
        id: taskId,
        clientCode: matched.clientCode,
        chwCode: matched.chwCode,
        type: 'RISK_ALERT',
        escalationStage: 'PENDING_SUPERVISOR',
        dueDate: nowIso.slice(0, 10),
        status: 'PENDING',
        note: `SMS ${String(result.record.instrument)}=${String(result.record.total)} HIGH RISK`,
        ts: nowIso,
      });
    }
  } else if (result.formCode === 'FU') {
    const tId = `SMS-FU-${Date.now()}`;
    memoryStore.tasks.set(tId, {
      id: tId,
      clientCode: matched.clientCode,
      chwCode: matched.chwCode,
      type: result.highRisk ? 'RISK_ALERT' : 'FOLLOW_UP',
      escalationStage: result.highRisk ? 'PENDING_SUPERVISOR' : 'NONE',
      dueDate: nowIso.slice(0, 10),
      status: 'PENDING',
      note: `SMS FU: ${String(result.record.outcome)}`,
    });
  } else if (result.formCode === 'REF') {
    const rId = `SMS-REF-${Date.now()}`;
    memoryStore.referrals.set(rId, {
      id: rId,
      clientCode: matched.clientCode,
      chwId: matched.chwCode,
      facility: String(result.record.facilityCode || 'HC01'),
      urgency: 'PRIORITY',
      reason: 'MODERATE_DISTRESS',
      status: 'PENDING_SUPERVISOR',
    });
  }

  if (result.highRisk && result.supervisorAlert) {
    await dispatchSupervisorSms(programSettings.supervisorSms, result.supervisorAlert);
  }

  res.status(200).json({
    valid: true,
    formCode: result.formCode,
    matchedChw: matched.chwCode,
    highRisk: Boolean(result.highRisk),
    reply: result.reply,
  });
});

// Patient / CHW USSD gateway (*384*200#)
app.post('/api/ussd', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
  const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber : '';
  const text = typeof body.text === 'string' ? body.text : '';

  const output = await handleUssdRequest(
    { sessionId, phoneNumber, text },
    memoryStore,
    caseload,
    dispatchSupervisorSms
  );
  res.set('Content-Type', 'text/plain');
  res.send(output);
});

// Supervisor / Program Manager analytics (strictly scoped by supervisedChws for Supervisors)
app.get(
  '/api/supervisor/analytics',
  requireRole(['supervisor', 'program_manager'], usersMap),
  (req, res) => {
    const actor = (req as express.Request & { actor: RequestActor }).actor;
    const allowedSet = actor.role === 'supervisor' ? new Set(actor.supervisedChws) : null;

    const byChw = new Map<
      string,
      {
        chwCode: string;
        screenings: number;
        phq9Count: number;
        gad7Count: number;
        highRiskCount: number;
        referralsTotal: number;
        referralsConverted: number;
        referralsMissed: number;
        referralsPending: number;
        pendingRiskAlerts: number;
      }
    >();

    const ensureChw = (code: string) => {
      const key = code || 'UNKNOWN';
      if (!byChw.has(key)) {
        byChw.set(key, {
          chwCode: key,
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
      return byChw.get(key)!;
    };

    for (const s of memoryStore.screenings.values()) {
      const chwCode = String(s.chw || 'CHW-001');
      if (allowedSet && !allowedSet.has(chwCode)) continue;
      const row = ensureChw(chwCode);
      row.screenings += 1;
      const inst = String(s.i || s.instrument || 'PHQ9');
      if (inst === 'GAD7') row.gad7Count += 1;
      else row.phq9Count += 1;
      if (s.hr === 1 || s.highRisk === true) row.highRiskCount += 1;
    }

    for (const r of memoryStore.referrals.values()) {
      const chwCode = String(r.chwId || 'CHW-001');
      if (allowedSet && !allowedSet.has(chwCode)) continue;
      const row = ensureChw(chwCode);
      row.referralsTotal += 1;
      const st = String(r.status || 'PENDING_SUPERVISOR');
      if (st === 'CLOSED_LOOP' || st === 'ATTENDED' || st === 'COMPLETED') {
        row.referralsConverted += 1;
      } else if (st === 'MISSED') {
        row.referralsMissed += 1;
      } else {
        row.referralsPending += 1;
      }
    }

    const pendingEscalations: Array<{
      id: string;
      chwCode: string;
      clientCode: string;
      note: string;
      dueDate: string;
      escalationStage: string;
    }> = [];

    for (const [id, t] of memoryStore.tasks.entries()) {
      const chwCode = String(t.chwCode || t.chwId || 'CHW-001');
      if (allowedSet && !allowedSet.has(chwCode)) continue;
      const isRisk = t.type === 'RISK_ALERT';
      const isPending = t.status === 'PENDING' || !t.status;
      if (isRisk && isPending) {
        const row = ensureChw(chwCode);
        row.pendingRiskAlerts += 1;
        // Program Manager sees anonymized escalation row (no client code)
        pendingEscalations.push({
          id,
          chwCode,
          clientCode: actor.role === 'program_manager' ? 'ANONYMIZED' : String(t.clientCode || ''),
          note: actor.role === 'program_manager' ? 'High-risk screening alert' : String(t.note || 'Urgent review'),
          dueDate: String(t.dueDate || ''),
          escalationStage: String(t.escalationStage || 'PENDING_SUPERVISOR'),
        });
      }
    }

    const chwRows = Array.from(byChw.values()).map((r) => ({
      ...r,
      referralConversionPct: r.referralsTotal > 0 ? Math.round((r.referralsConverted / r.referralsTotal) * 100) : 0,
    }));

    res.json({
      generatedAt: new Date().toISOString(),
      totals: {
        chwCount: chwRows.length,
        screenings: chwRows.reduce((a, b) => a + b.screenings, 0),
        highRiskCount: chwRows.reduce((a, b) => a + b.highRiskCount, 0),
        referralsTotal: chwRows.reduce((a, b) => a + b.referralsTotal, 0),
        referralsConverted: chwRows.reduce((a, b) => a + b.referralsConverted, 0),
        pendingRiskAlerts: pendingEscalations.length,
        ussdCallbacks: memoryStore.callbacks.filter((c) => !allowedSet || allowedSet.has(c.chwCode)).length,
        smsOptIns: memoryStore.smsOptIns.size,
      },
      chwRows,
      pendingEscalations,
    });
  }
);

// Supervisor actions: reassign task, escalate alert to specialist, confirm referral, submit report
app.post('/api/supervisor/tasks/reassign', requireRole(['supervisor'], usersMap), (req, res) => {
  const actor = (req as express.Request & { actor: RequestActor }).actor;
  const { taskId, targetChw } = (req.body || {}) as { taskId?: string; targetChw?: string };
  if (!taskId || !targetChw || !actor.supervisedChws.includes(targetChw)) {
    res.status(400).json({ error: 'Valid taskId and supervised targetChw required' });
    return;
  }
  const task = memoryStore.tasks.get(taskId);
  if (!task || !actor.supervisedChws.includes(String(task.chwCode))) {
    res.status(404).json({ error: 'Task not found in supervised caseload' });
    return;
  }
  task.chwCode = targetChw;
  task.updatedAt = new Date().toISOString();
  memoryStore.tasks.set(taskId, task);
  res.json({ ok: true, task });
});

app.post('/api/supervisor/alerts/escalate', requireRole(['supervisor'], usersMap), (req, res) => {
  const actor = (req as express.Request & { actor: RequestActor }).actor;
  const { taskId, supervisorNote, action } = (req.body || {}) as {
    taskId?: string;
    supervisorNote?: string;
    action?: 'ESCALATE' | 'RESOLVE';
  };
  const task = taskId ? memoryStore.tasks.get(taskId) : undefined;
  if (!task || !actor.supervisedChws.includes(String(task.chwCode))) {
    res.status(404).json({ error: 'Alert not found in supervised caseload' });
    return;
  }
  task.supervisorNote = String(supervisorNote || '').slice(0, 200);
  if (action === 'RESOLVE') {
    task.escalationStage = 'RESOLVED';
    task.status = 'DONE';
  } else {
    task.escalationStage = 'ESCALATED_SPECIALIST';
  }
  task.updatedAt = new Date().toISOString();
  memoryStore.tasks.set(taskId!, task);
  res.json({ ok: true, task });
});

app.post('/api/supervisor/referrals/confirm', requireRole(['supervisor'], usersMap), (req, res) => {
  const actor = (req as express.Request & { actor: RequestActor }).actor;
  const { referralId, supervisorNote } = (req.body || {}) as { referralId?: string; supervisorNote?: string };
  const ref = referralId ? memoryStore.referrals.get(referralId) : undefined;
  if (!ref || !actor.supervisedChws.includes(String(ref.chwId))) {
    res.status(404).json({ error: 'Referral not found in supervised caseload' });
    return;
  }
  ref.status = 'CONFIRMED_FOR_SPECIALIST';
  ref.supervisorNote = String(supervisorNote || '').slice(0, 200);
  ref.updatedAt = new Date().toISOString();
  memoryStore.referrals.set(referralId!, ref);
  res.json({ ok: true, referral: ref });
});

app.post('/api/supervisor/reports', requireRole(['supervisor'], usersMap), (req, res) => {
  const actor = (req as express.Request & { actor: RequestActor }).actor;
  const { chwCode, period, screeningCompletionPct, summary } = (req.body || {}) as {
    chwCode?: string;
    period?: string;
    screeningCompletionPct?: number;
    summary?: string;
  };
  if (!chwCode || !actor.supervisedChws.includes(chwCode)) {
    res.status(400).json({ error: 'Must specify a supervised CHW code' });
    return;
  }
  const id = `SUPREP-${Date.now().toString(36)}`;
  const report = {
    id,
    chwCode,
    supervisorUid: actor.uid,
    period: String(period || new Date().toISOString().slice(0, 7)).slice(0, 24),
    screeningCompletionPct: Math.max(0, Math.min(100, Number(screeningCompletionPct || 0))),
    summary: String(summary || '').slice(0, 300),
    createdAt: new Date().toISOString(),
  };
  memoryStore.supervision_reports.set(id, report);
  res.json({ ok: true, report });
});

// Specialist actions: review escalated alerts and close referral loops
app.post('/api/specialist/referrals/close', requireRole(['specialist'], usersMap), (req, res) => {
  const { referralId, outcome, guidance, missed } = (req.body || {}) as {
    referralId?: string;
    outcome?: string;
    guidance?: string;
    missed?: boolean;
  };
  const ref = referralId ? memoryStore.referrals.get(referralId) : undefined;
  if (!ref || ref.status !== 'CONFIRMED_FOR_SPECIALIST') {
    res.status(404).json({ error: 'Confirmed referral not found' });
    return;
  }
  ref.status = missed ? 'MISSED' : 'CLOSED_LOOP';
  ref.specialistOutcome = String(outcome || '').slice(0, 200);
  ref.specialistGuidance = String(guidance || '').slice(0, 300);
  ref.updatedAt = new Date().toISOString();
  memoryStore.referrals.set(referralId!, ref);
  res.json({ ok: true, referral: ref });
});

app.post('/api/specialist/alerts/guidance', requireRole(['specialist'], usersMap), (req, res) => {
  const { taskId, guidance } = (req.body || {}) as { taskId?: string; guidance?: string };
  const task = taskId ? memoryStore.tasks.get(taskId) : undefined;
  if (!task || task.escalationStage !== 'ESCALATED_SPECIALIST') {
    res.status(404).json({ error: 'Escalated alert not found' });
    return;
  }
  task.specialistGuidance = String(guidance || '').slice(0, 300);
  task.escalationStage = 'RESOLVED';
  task.status = 'DONE';
  task.updatedAt = new Date().toISOString();
  memoryStore.tasks.set(taskId!, task);
  res.json({ ok: true, task });
});

// Program Manager / District Health Officer admin endpoints
app.get('/api/admin/users', requireRole(['program_manager'], usersMap), (_req, res) => {
  // Never includes SMS/USSD patients
  res.json({ users: Array.from(usersMap.values()) });
});

app.post('/api/admin/users', requireRole(['program_manager'], usersMap), (req, res) => {
  const body = (req.body || {}) as Partial<ServerUserAccount>;
  const allowedRoles: ServerRole[] = ['chw', 'supervisor', 'specialist', 'program_manager'];
  if (!body.email || !body.displayName || !body.role || !allowedRoles.includes(body.role)) {
    res.status(400).json({ error: 'Valid staff email, displayName, and staff role required (patients cannot be app users)' });
    return;
  }
  const uid =
    body.uid && /^[A-Za-z0-9_-]{2,64}$/.test(body.uid)
      ? body.uid
      : `usr-${Date.now().toString(36)}`;
  const user: ServerUserAccount = {
    uid,
    email: String(body.email).slice(0, 120),
    displayName: String(body.displayName).slice(0, 80),
    role: body.role,
    chwCode: body.role === 'chw' ? String(body.chwCode || 'CHW-003').toUpperCase().slice(0, 32) : '',
    supervisedChws:
      body.role === 'supervisor' && Array.isArray(body.supervisedChws)
        ? body.supervisedChws.map((c) => String(c).toUpperCase().slice(0, 32)).slice(0, 25)
        : [],
    active: body.active !== false,
  };
  usersMap.set(uid, user);
  res.json({ ok: true, user });
});

app.get('/api/admin/settings', requireRole(['program_manager'], usersMap), (_req, res) => {
  res.json(programSettings);
});

app.post('/api/admin/settings', requireRole(['program_manager'], usersMap), (req, res) => {
  const body = (req.body || {}) as Partial<typeof programSettings>;
  if (typeof body.districtName === 'string' && body.districtName.trim()) {
    programSettings.districtName = body.districtName.trim().slice(0, 80);
  }
  if (typeof body.supervisorSms === 'string' && body.supervisorSms.trim()) {
    programSettings.supervisorSms = body.supervisorSms.trim().slice(0, 24);
  }
  if (typeof body.phq9EscalationThreshold === 'number') {
    programSettings.phq9EscalationThreshold = Math.max(5, Math.min(27, body.phq9EscalationThreshold));
  }
  if (typeof body.gad7EscalationThreshold === 'number') {
    programSettings.gad7EscalationThreshold = Math.max(5, Math.min(21, body.gad7EscalationThreshold));
  }
  programSettings.updatedAt = new Date().toISOString();
  res.json({ ok: true, settings: programSettings });
});

app.get('/api/admin/export', requireRole(['program_manager'], usersMap), (_req, res) => {
  const header = 'chwCode,screenings,highRisk,referralsTotal,referralsClosedLoop';
  const rows = new Map<string, { screenings: number; highRisk: number; refTotal: number; refClosed: number }>();
  const ensure = (k: string) => {
    if (!rows.has(k)) rows.set(k, { screenings: 0, highRisk: 0, refTotal: 0, refClosed: 0 });
    return rows.get(k)!;
  };
  for (const s of memoryStore.screenings.values()) {
    const r = ensure(String(s.chw || 'UNKNOWN'));
    r.screenings += 1;
    if (s.hr === 1) r.highRisk += 1;
  }
  for (const rf of memoryStore.referrals.values()) {
    const r = ensure(String(rf.chwId || 'UNKNOWN'));
    r.refTotal += 1;
    if (rf.status === 'CLOSED_LOOP') r.refClosed += 1;
  }
  const lines = [header];
  for (const [code, v] of rows.entries()) {
    lines.push(`${code},${v.screenings},${v.highRisk},${v.refTotal},${v.refClosed}`);
  }
  res.set('Content-Type', 'text/csv');
  res.send(lines.join('\n'));
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Inhlalakahle server listening on port ${PORT}`);
  });
}

startServer();
