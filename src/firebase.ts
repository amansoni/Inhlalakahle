import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import type { AppSessionProfile } from './config/rolesConfig.ts';

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

const localConfigModules = import.meta.glob<{ default: FirebaseAppletConfig }>(
  '../firebase-applet-config.json',
  { eager: true }
);
const localConfig = Object.values(localConfigModules)[0]?.default;

const firebaseConfig: FirebaseAppletConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || localConfig?.apiKey || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || localConfig?.authDomain || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || localConfig?.projectId || '',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || localConfig?.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || localConfig?.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || localConfig?.appId || '',
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_DATABASE_ID || localConfig?.firestoreDatabaseId,
};

const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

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

let app: FirebaseApp | null = null;
export let db: Firestore | null = null;
export let auth: Auth | null = null;

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  db = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId
  );
  auth = getAuth(app);
}

const googleProvider = new GoogleAuthProvider();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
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
  if (!db || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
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
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export interface SignInResult {
  user: User | null;
  cancelled?: boolean;
  error?: string;
}

export async function signInChwWithGoogle(): Promise<SignInResult> {
  if (!auth) {
    return {
      user: null,
      error: 'Firebase config not set. Continuing in offline mode.',
    };
  }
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
  if (!auth) return;
  await signOut(auth);
}

export async function fetchUserProfileFromFirestore(uid: string): Promise<AppSessionProfile | null> {
  if (!db) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: String(d.uid || uid),
      email: String(d.email || ''),
      displayName: String(d.displayName || ''),
      role: d.role,
      chwCode: String(d.chwCode || ''),
      supervisedChws: Array.isArray(d.supervisedChws) ? d.supervisedChws.map(String) : [],
      active: d.active !== false,
    };
  } catch {
    return null;
  }
}

export interface QueuedSyncItem {
  collection:
    | 'households'
    | 'screenings'
    | 'tasks'
    | 'referrals'
    | 'sms_alerts'
    | 'supervision_reports';
  id: string;
  op: 'create' | 'update';
  payload: Record<string, unknown>;
}

export async function writeBatchToFirestore(
  records: QueuedSyncItem[]
): Promise<{ syncedToFirestore: boolean; count: number }> {
  if (!auth || !db) {
    return { syncedToFirestore: false, count: 0 };
  }
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !records.length) {
    return { syncedToFirestore: false, count: 0 };
  }

  const batch = writeBatch(db);
  const uid = user.uid;

  for (const rec of records) {
    if (rec.collection === 'sms_alerts') {
      // SMS dispatch queue is handled via the Express gateway, not top-level Firestore
      continue;
    }

    const ref = doc(db, rec.collection, rec.id);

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
    } else if (rec.collection === 'households') {
      batch.set(ref, {
        ...rec.payload,
        ownerId: uid,
        updatedAt: serverTimestamp(),
      });
    } else if (rec.collection === 'supervision_reports') {
      batch.set(ref, {
        ...rec.payload,
        supervisorUid: uid,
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
        ...rec.payload,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
    return { syncedToFirestore: true, count: records.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch');
  }
}
