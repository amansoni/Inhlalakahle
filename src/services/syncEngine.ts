import { writeBatchToFirestore } from '../firebase.ts';
import {
  computeLocalSupervisorAnalytics,
  loadCachedSupervisorAnalytics,
  loadLocalState,
  saveCachedSupervisorAnalytics,
  saveLocalState,
  type SupervisorAnalyticsSnapshot,
} from './offlineStore.ts';

const BATCH_LIMIT = 25;

async function buildCompressedBody(
  payloadObj: Record<string, unknown>
): Promise<{ body: BodyInit; headers: Record<string, string> }> {
  const jsonStr = JSON.stringify(payloadObj);
  if (typeof CompressionStream !== 'undefined') {
    const stream = new Blob([jsonStr]).stream().pipeThrough(new CompressionStream('gzip'));
    const compressedBuf = await new Response(stream).arrayBuffer();
    return {
      body: compressedBuf,
      headers: {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      },
    };
  }
  return {
    body: jsonStr,
    headers: { 'Content-Type': 'application/json' },
  };
}

export async function runBatchedSync(): Promise<{
  ok: boolean;
  reason?: string;
  uploaded: number;
  firestoreSynced: boolean;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, reason: 'offline', uploaded: 0, firestoreSynced: false };
  }

  const state = loadLocalState();
  if (!state.syncQueue.length && !state.smsQueue.some((s) => s.status === 'QUEUED')) {
    return { ok: true, uploaded: 0, firestoreSynced: false };
  }

  const batchItems = state.syncQueue.slice(0, BATCH_LIMIT);
  let uploaded = 0;
  let firestoreSynced = false;

  if (batchItems.length) {
    try {
      const fsRes = await writeBatchToFirestore(batchItems);
      firestoreSynced = fsRes.syncedToFirestore;
    } catch {
      // Keep sync flowing through Node sync gateway even if user is not signed into Google Auth yet
    }

    const { body, headers } = await buildCompressedBody({
      chwId: state.chwId,
      records: batchItems,
    });

    const res = await fetch('/api/sync/batch', {
      method: 'POST',
      headers,
      body,
    });

    if (!res.ok) {
      throw new Error(`Sync failed: ${res.status}`);
    }

    state.syncQueue = state.syncQueue.slice(batchItems.length);
    uploaded = batchItems.length;
  }

  const queuedAlerts = state.smsQueue.filter((s) => s.status === 'QUEUED');
  if (queuedAlerts.length) {
    const res = await fetch('/api/sms/dispatch-alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alerts: queuedAlerts }),
    });
    if (res.ok) {
      const now = new Date().toISOString();
      for (const a of queuedAlerts) {
        a.status = 'SENT';
        a.sentAt = now;
      }
    }
  }

  state.lastSyncAt = new Date().toISOString();
  saveLocalState(state);
  return { ok: true, uploaded, firestoreSynced };
}

export async function fetchSupervisorAnalytics(): Promise<SupervisorAnalyticsSnapshot> {
  const localState = loadLocalState();
  if (typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const res = await fetch('/api/supervisor/analytics');
      if (res.ok) {
        const data = (await res.json()) as Omit<SupervisorAnalyticsSnapshot, 'source'>;
        const snapshot: SupervisorAnalyticsSnapshot = {
          ...data,
          source: 'synced-server',
        };
        saveCachedSupervisorAnalytics(snapshot);
        return snapshot;
      }
    } catch {
      // Fallback to cached or local offline calculation
    }
  }

  const cached = loadCachedSupervisorAnalytics();
  if (cached && cached.totals.screenings >= localState.screenings.length) {
    return { ...cached, source: 'local-offline' };
  }
  return computeLocalSupervisorAnalytics(localState);
}
