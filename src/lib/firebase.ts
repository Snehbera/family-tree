import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

/** False until the .env values are filled in; the app shows a setup screen instead of crashing. */
export const isConfigured = Boolean(cfg.apiKey && cfg.projectId && cfg.appId);

let _auth: Auth | undefined;
let _db: Firestore | undefined;

if (isConfigured) {
  const app = initializeApp(cfg);
  _auth = getAuth(app);
  _db = initializeFirestore(app, {
    // offline cache + multi-tab support; writes sync automatically when back online
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
}

export const auth = _auth as Auth;
export const db = _db as Firestore;
export const googleProvider = new GoogleAuthProvider();
