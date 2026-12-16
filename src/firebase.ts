import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const app = initializeApp(firebaseConfig);

export const db = initializeFirestore(
  app,
  {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  },
  firebaseConfig.firestoreDatabaseId
);

export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export interface SignInResult {
  user: User | null;
  cancelled?: boolean;
  error?: string;
}

export async function signInChwWithGoogle(): Promise<SignInResult> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return { user: cred.user };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return { user: null, cancelled: true };
    }
    if (code === 'auth/popup-blocked') {
      return { user: null, error: 'Sign-in popup was blocked by the browser. Continuing in offline mode.' };
    }
    return { user: null, error: 'Cloud sign-in unavailable. Continuing in offline mode.' };
  }
}

export async function signOutChw(): Promise<void> {
  await signOut(auth);
}

export interface QueuedSyncItem {
  collection: 'screenings' | 'tasks' | 'referrals' | 'sms_alerts';
  id: string;
  op: 'create' | 'update';
  payload: Record<string, unknown>;
}

export async function writeBatchToFirestore(
  records: QueuedSyncItem[]
): Promise<{ syncedToFirestore: boolean; count: number }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !records.length) {
    return { syncedToFirestore: false, count: 0 };
  }

  const batch = writeBatch(db);
  const uid = user.uid;

  for (const rec of records) {
    const docPath = `chw/${uid}/${rec.collection}/${rec.id}`;
    const ref = doc(db, 'chw', uid, rec.collection, rec.id);

    if (rec.collection === 'screenings') {
      const p = rec.payload;
      batch.set(ref, {
        id: String(p.id),
        c: String(p.c),
        a: String(p.a),
        i: String(p.i),
        ans: Array.isArray(p.ans) ? p.ans.map(Number) : [],
        s: Number(p.s),
        sev: String(p.sev),
        hr: Number(p.hr),
        sh: Number(p.sh),
        chw: String(p.chw),
        ownerId: uid,
        ts: String(p.ts),
        createdAt: serverTimestamp(),
      });
    } else if (rec.op === 'create') {
      batch.set(ref, {
        ...rec.payload,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(ref, {
        status: rec.payload.status,
        updatedAt: serverTimestamp(),
      });
    }

    if (!docPath) {
      throw new Error('Invalid path');
    }
  }

  try {
    await batch.commit();
    return { syncedToFirestore: true, count: records.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `chw/${uid}`);
  }
}
