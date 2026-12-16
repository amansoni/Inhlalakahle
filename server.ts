import 'dotenv/config';
import express from 'express';
import compression from 'compression';
import path from 'path';
import zlib from 'zlib';
import { createServer as createViteServer } from 'vite';
import { parseAndValidateSms } from './server/sms/smsParser.ts';
import { handleUssdRequest, type UssdStore } from './server/ussd/ussdHandler.ts';

const MAX_PAYLOAD_BYTES = 256 * 1024;
const ALLOWED_COLLECTIONS = new Set(['screenings', 'tasks', 'referrals', 'sms_alerts']);

const app = express();
app.disable('x-powered-by');
app.use(compression());

// Bounded gzip decompression middleware for batched low-bandwidth sync payloads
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

const memoryStore: UssdStore & { sms_alerts: Map<string, Record<string, unknown>> } = {
  screenings: new Map(),
  tasks: new Map(),
  referrals: new Map(),
  sms_alerts: new Map(),
  callbacks: [],
  smsOptIns: new Map(),
};

async function dispatchSupervisorSms(to: string, message: string) {
  const safeTo = String(to || process.env.SUPERVISOR_PHONE || '+254700000999').slice(0, 24);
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

app.post('/api/sync/batch', (req, res) => {
  const body = req.body as { chwId?: unknown; records?: unknown } | undefined;
  const chwId = typeof body?.chwId === 'string' ? body.chwId.slice(0, 32) : 'UNKNOWN';
  const records = body?.records;

  if (!Array.isArray(records) || records.length > 50) {
    res.status(400).json({ error: 'records array (max 50) required' });
    return;
  }

  let accepted = 0;
  for (const item of records) {
    if (
      item &&
      typeof item === 'object' &&
      typeof item.collection === 'string' &&
      ALLOWED_COLLECTIONS.has(item.collection) &&
      typeof item.id === 'string' &&
      /^[A-Za-z0-9_-]{2,64}$/.test(item.id) &&
      item.payload &&
      typeof item.payload === 'object'
    ) {
      const col = memoryStore[item.collection as 'screenings' | 'tasks' | 'referrals' | 'sms_alerts'];
      col.set(item.id, { ...(item.payload as Record<string, unknown>), syncedBy: chwId });
      accepted += 1;
    }
  }

  res.json({ ok: true, accepted });
});

app.post('/api/sms/dispatch-alerts', async (req, res) => {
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
});

app.post('/api/sms/inbound', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const from = typeof body.from === 'string' ? body.from : typeof body.From === 'string' ? body.From : 'UNKNOWN';
  const text = typeof body.text === 'string' ? body.text : typeof body.Body === 'string' ? body.Body : '';

  const result = parseAndValidateSms(text, from);
  if (!result.valid || !result.record) {
    res.status(200).json({ valid: false, reply: result.reply });
    return;
  }

  if (result.formCode === 'SCR') {
    memoryStore.screenings.set(`SMS-SCR-${Date.now()}`, result.record);
  } else if (result.formCode === 'FU') {
    memoryStore.tasks.set(`SMS-FU-${Date.now()}`, result.record);
  } else if (result.formCode === 'REF') {
    memoryStore.referrals.set(`SMS-REF-${Date.now()}`, result.record);
  }

  if (result.highRisk && result.supervisorAlert) {
    const supervisorPhone = process.env.SUPERVISOR_PHONE || '+254700000999';
    await dispatchSupervisorSms(supervisorPhone, result.supervisorAlert);
  }

  res.status(200).json({
    valid: true,
    formCode: result.formCode,
    highRisk: Boolean(result.highRisk),
    reply: result.reply,
  });
});

app.post('/api/ussd', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
  const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber : '';
  const text = typeof body.text === 'string' ? body.text : '';

  const output = await handleUssdRequest({ sessionId, phoneNumber, text }, memoryStore, dispatchSupervisorSms);
  res.set('Content-Type', 'text/plain');
  res.send(output);
});

app.get('/api/supervisor/analytics', (_req, res) => {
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
    const chwCode = String(s.chw || s.syncedBy || s.senderPhone || 'CHW-001');
    const row = ensureChw(chwCode);
    row.screenings += 1;
    const inst = String(s.i || s.instrument || 'PHQ9');
    if (inst === 'GAD7') row.gad7Count += 1;
    else row.phq9Count += 1;
    if (s.hr === 1 || s.highRisk === true) row.highRiskCount += 1;
  }

  for (const r of memoryStore.referrals.values()) {
    const chwCode = String(r.chwId || r.syncedBy || r.senderPhone || 'CHW-001');
    const row = ensureChw(chwCode);
    row.referralsTotal += 1;
    const st = String(r.status || 'PENDING');
    if (st === 'ATTENDED' || st === 'COMPLETED' || st === 'ATT' || st === 'CMP') {
      row.referralsConverted += 1;
    } else if (st === 'MISSED' || st === 'MIS') {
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
  }> = [];

  for (const [id, t] of memoryStore.tasks.entries()) {
    const chwCode = String(t.chwId || t.syncedBy || t.senderPhone || 'CHW-001');
    const isRisk = t.type === 'RISK_ALERT' || t.outcome === 'WORSE';
    const isPending = t.status === 'PENDING' || !t.status;
    if (isRisk && isPending) {
      const row = ensureChw(chwCode);
      row.pendingRiskAlerts += 1;
      pendingEscalations.push({
        id,
        chwCode,
        clientCode: String(t.clientCode || ''),
        note: String(t.note || t.outcome || 'Urgent risk review'),
        dueDate: String(t.dueDate || String(t.ts || '').slice(0, 10)),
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
      ussdCallbacks: memoryStore.callbacks.length,
      smsOptIns: memoryStore.smsOptIns.size,
    },
    chwRows,
    pendingEscalations,
  });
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
    console.log(`UbuntuMind CHW server listening on port ${PORT}`);
  });
}

startServer();
