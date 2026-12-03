import { FirebaseApp, initializeApp } from 'firebase/app';
import { Auth, getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, Firestore, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { IS_PORTAL_BUILD } from './services/portalSdk';

export let db: Firestore | null = null;
export let auth: Auth | null = null;
export let googleProvider: GoogleAuthProvider | null = null;

if (!IS_PORTAL_BUILD) {
  try {
    const app: FirebaseApp = initializeApp(firebaseConfig);
    db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    auth = getAuth(app);
    googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });
  } catch (error) {
    console.error('Firebase initialization failed; running in local fallback mode:', error);
  }
}

export function getFirestoreDb(): Firestore {
  if (!db) {
    throw new Error('Cloud Vault is unavailable in this environment.');
  }
  return db;
}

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
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerIds?: (string | null)[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errorMessage = error instanceof Error ? error.message : String(error);
  if (import.meta.env.DEV) {
    const errInfo: FirestoreErrorInfo = {
      error: errorMessage,
      authInfo: {
        userId: auth?.currentUser?.uid,
        emailVerified: auth?.currentUser?.emailVerified,
        isAnonymous: auth?.currentUser?.isAnonymous,
        tenantId: auth?.currentUser?.tenantId,
        providerIds:
          auth?.currentUser?.providerData?.map((provider) => provider.providerId) || [],
      },
      operationType,
      path,
    };
    console.error('Firestore Error:', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  }
  throw new Error(
    JSON.stringify({
      error: errorMessage,
      operationType,
      path,
    })
  );
}

export function formatFirestoreErrorForUi(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!raw) return fallback;

  let innerMessage = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      innerMessage = parsed.error.trim();
    }
  } catch {
    // Plain error string
  }

  const lower = innerMessage.toLowerCase();
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    return 'Could not sync with Cloud Vault due to a permissions error. Please refresh or sign in again.';
  }
  if (lower.includes('quota exceeded')) {
    return 'Cloud Vault daily quota reached. Your progress will sync once the daily quota resets.';
  }
  if (lower.includes('the client is offline') || lower.includes('network')) {
    return 'Cloud Vault is temporarily unreachable. Please check your connection and try again.';
  }
  return innerMessage.length > 180 ? `${innerMessage.slice(0, 177)}...` : innerMessage;
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (!IS_PORTAL_BUILD && db) {
  testConnection();
}
