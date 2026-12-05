import { initializeApp, getApps } from 'firebase/app';
import { Auth, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import { getGmailProfileDirect } from '../services/gmailDirect';
import { isFirestoreOfflineError, isFirestorePermissionError } from './firestoreErrors';

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.modify',
];

interface FirebaseAppletConfig {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
}

const configModules = import.meta.glob<{ default: FirebaseAppletConfig }>(
  '../../firebase-applet-config.json',
  { eager: true },
);
const fileConfig = Object.values(configModules)[0]?.default ?? {};

const firebaseConfig: FirebaseAppletConfig = {
  projectId: fileConfig.projectId || import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  appId: fileConfig.appId || import.meta.env.VITE_FIREBASE_APP_ID || '',
  apiKey: fileConfig.apiKey || import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: fileConfig.authDomain || import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  firestoreDatabaseId:
    fileConfig.firestoreDatabaseId || import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '',
  storageBucket: fileConfig.storageBucket || import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId:
    fileConfig.messagingSenderId || import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  measurementId: fileConfig.measurementId || import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '',
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

const app = isFirebaseConfigured
  ? (getApps().length ? getApps()[0] : initializeApp(firebaseConfig))
  : null;
const firestoreDbId = firebaseConfig.firestoreDatabaseId || undefined;

export const db: Firestore = app
  ? (() => {
      try {
        return firestoreDbId
          ? initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, firestoreDbId)
          : initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
      } catch {
        return firestoreDbId ? getFirestore(app, firestoreDbId) : getFirestore(app);
      }
    })()
  : (null as unknown as Firestore);

export const auth: Auth = app ? getAuth(app) : (null as unknown as Auth);

let connectionChecked = false;
export async function validateFirestoreConnection(uid?: string | null): Promise<boolean> {
  if (!db) return false;
  if (connectionChecked) return true;
  connectionChecked = true;
  try {
    const targetRef = uid ? doc(db, 'users', uid) : doc(db, 'test', 'connection');
    await getDocFromServer(targetRef);
    return true;
  } catch (error) {
    if (isFirestorePermissionError(error)) {
      return true;
    }
    if (isFirestoreOfflineError(error)) {
      console.warn('Firestore connection check: client is offline. Using local workspace cache.');
      return false;
    }
    return true;
  }
}

const provider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory OAuth & sandbox token storage (never localStorage/sessionStorage).
let cachedGmailAccessToken: string | null = null;
let cachedGmailEmail: string | null = null;
let cachedSandboxToken: string | null = null;
let cachedSandboxEmail: string | null = null;

export interface AuthSessionState {
  authenticated: boolean;
  mode: 'google' | 'sandbox' | null;
  email: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  gmailConnected: boolean;
  gmailEmail: string | null;
}

export function initFirebaseAuthListener(
  onUpdate: (state: AuthSessionState) => void,
): () => void {
  if (!auth) {
    onUpdate({
      authenticated: Boolean(cachedSandboxToken),
      mode: cachedSandboxToken ? 'sandbox' : null,
      email: cachedSandboxToken ? cachedSandboxEmail : null,
      displayName: cachedSandboxToken ? 'Preview Sandbox User' : null,
      avatarUrl: cachedSandboxToken ? '' : null,
      gmailConnected: false,
      gmailEmail: null,
    });
    return () => undefined;
  }
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      cachedSandboxToken = null;
      cachedSandboxEmail = null;
      if (cachedGmailAccessToken && !cachedGmailEmail) {
        cachedGmailEmail = user.email;
      }
      onUpdate({
        authenticated: true,
        mode: 'google',
        email: user.email,
        displayName: user.displayName || user.email,
        avatarUrl: user.photoURL || '',
        gmailConnected: Boolean(cachedGmailAccessToken),
        gmailEmail: cachedGmailAccessToken ? (cachedGmailEmail || user.email) : null,
      });
    } else if (cachedSandboxToken) {
      onUpdate({
        authenticated: true,
        mode: 'sandbox',
        email: cachedSandboxEmail,
        displayName: 'Preview Sandbox User',
        avatarUrl: '',
        gmailConnected: Boolean(cachedGmailAccessToken),
        gmailEmail: cachedGmailAccessToken ? cachedGmailEmail : null,
      });
    } else {
      cachedGmailAccessToken = null;
      cachedGmailEmail = null;
      onUpdate({
        authenticated: false,
        mode: null,
        email: null,
        displayName: null,
        avatarUrl: null,
        gmailConnected: false,
        gmailEmail: null,
      });
    }
  });
}

export async function signInWithGoogle(): Promise<AuthSessionState> {
  if (!auth) {
    throw new Error('Firebase configuration is missing. Provide firebase-applet-config.json or VITE_FIREBASE_* environment variables.');
  }
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedGmailAccessToken = credential?.accessToken ?? null;
  cachedGmailEmail = cachedGmailAccessToken ? (result.user.email || null) : null;
  cachedSandboxToken = null;
  cachedSandboxEmail = null;

  return {
    authenticated: true,
    mode: 'google',
    email: result.user.email,
    displayName: result.user.displayName || result.user.email,
    avatarUrl: result.user.photoURL || '',
    gmailConnected: Boolean(cachedGmailAccessToken),
    gmailEmail: cachedGmailEmail,
  };
}

export async function authorizeGmailAccess(): Promise<{ token: string; email: string | null }> {
  if (!auth) {
    throw new Error('Firebase configuration is missing. Provide firebase-applet-config.json or VITE_FIREBASE_* environment variables.');
  }
  const gmailProvider = new GoogleAuthProvider();
  for (const scope of GMAIL_SCOPES) {
    gmailProvider.addScope(scope);
  }
  gmailProvider.setCustomParameters({ prompt: 'consent select_account' });
  const result = await signInWithPopup(auth, gmailProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google did not return a Gmail OAuth access token.');
  }
  cachedGmailAccessToken = credential.accessToken;
  cachedGmailEmail = result.user.email || cachedGmailEmail || null;

  // Resolve exact authenticated Gmail profile address directly from Gmail API first
  let resolvedEmail = false;
  try {
    const directProfile = await getGmailProfileDirect(cachedGmailAccessToken);
    if (directProfile.emailAddress) {
      cachedGmailEmail = directProfile.emailAddress;
      resolvedEmail = true;
    }
  } catch {
    // Fallback to backend proxy check below
  }

  if (!resolvedEmail) {
    try {
      const idToken = await result.user.getIdToken();
      const profileResp = await fetch('/api/outreach/gmail/status', {
        signal: AbortSignal.timeout(8_000),
        headers: {
          Authorization: `Bearer ${idToken}`,
          'X-Gmail-Access-Token': cachedGmailAccessToken,
        },
      });
      if (profileResp.ok) {
        const profileData = (await profileResp.json()) as { gmailEmail?: string | null };
        if (profileData.gmailEmail) {
          cachedGmailEmail = profileData.gmailEmail;
        }
      }
    } catch {
      // Non-fatal fallback to result.user.email
    }
  }

  return {
    token: cachedGmailAccessToken,
    email: cachedGmailEmail,
  };
}

export async function authorizeGmailSendScope(): Promise<string> {
  const res = await authorizeGmailAccess();
  return res.token;
}

export function disconnectGmailAccess(): void {
  cachedGmailAccessToken = null;
  cachedGmailEmail = null;
}

export function getInMemoryGmailState(): { connected: boolean; email: string | null } {
  return {
    connected: Boolean(cachedGmailAccessToken),
    email: cachedGmailAccessToken ? cachedGmailEmail : null,
  };
}

export async function signInSandbox(): Promise<AuthSessionState> {
  const resp = await fetch('/api/auth/sandbox', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!resp.ok) {
    throw new Error('Failed to start local sandbox session.');
  }
  const data = (await resp.json()) as { token: string; email: string };
  cachedSandboxToken = data.token;
  cachedSandboxEmail = data.email;
  cachedGmailAccessToken = null;
  cachedGmailEmail = null;
  return {
    authenticated: true,
    mode: 'sandbox',
    email: data.email,
    displayName: 'Preview Sandbox User',
    avatarUrl: '',
    gmailConnected: false,
    gmailEmail: null,
  };
}

export async function getAuthBearerToken(): Promise<string | null> {
  if (auth?.currentUser) {
    return auth.currentUser.getIdToken();
  }
  return cachedSandboxToken;
}

export function getInMemoryGmailToken(): string | null {
  return cachedGmailAccessToken;
}

export async function logoutAll(): Promise<void> {
  cachedGmailAccessToken = null;
  cachedGmailEmail = null;
  cachedSandboxToken = null;
  cachedSandboxEmail = null;
  if (auth?.currentUser) {
    await signOut(auth);
  }
}
