import { useState } from 'react';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { Icon } from './Icons';

function friendly(code: string): string {
  const map: Record<string, string> = {
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/invalid-email': 'That email address looks invalid.',
    'auth/email-already-in-use': 'An account with this email already exists – try signing in.',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/popup-closed-by-user': 'Sign-in was cancelled.',
    'auth/operation-not-allowed': 'This sign-in method is not enabled in the Firebase console.',
    'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
  };
  return map[code] ?? 'Could not sign in. Please try again.';
}

export function AuthScreen() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr(friendly((e as { code?: string }).code ?? ''));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-paper p-4">
      <div className="w-full max-w-sm rounded-3xl border border-stone-200 bg-white p-7 shadow-xl">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-700 text-white">
            <Icon name="tree" size={24} />
          </span>
          <div>
            <h1 className="font-display text-2xl font-bold leading-tight text-stone-900">Family Tree</h1>
            <p className="text-xs text-stone-500">Your private family history</p>
          </div>
        </div>

        <button className="btn mb-4 w-full !py-2.5" disabled={busy} onClick={() => run(() => signInWithPopup(auth, googleProvider))}>
          <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
            <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
            <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
            <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
          </svg>
          Continue with Google
        </button>

        <div className="mb-4 flex items-center gap-3 text-[11px] uppercase tracking-wider text-stone-400">
          <span className="h-px flex-1 bg-stone-200" /> or <span className="h-px flex-1 bg-stone-200" />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(() => (mode === 'in' ? signInWithEmailAndPassword(auth, email, pw) : createUserWithEmailAndPassword(auth, email, pw)));
          }}
        >
          <label className="label">Email</label>
          <input className="field mb-3" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <label className="label">Password</label>
          <input
            className="field mb-4"
            type="password"
            required
            minLength={6}
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
          {err && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
          <button className="btn btn-primary w-full !py-2.5" disabled={busy} type="submit">
            {mode === 'in' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <button className="mt-4 w-full text-center text-sm text-stone-500 hover:text-stone-800" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? 'First time here? Create an account' : 'Already have an account? Sign in'}
        </button>
      </div>
    </div>
  );
}

export function SetupNotice() {
  return (
    <div className="flex min-h-full items-center justify-center bg-paper p-4">
      <div className="w-full max-w-lg rounded-3xl border border-amber-300 bg-white p-7 shadow-xl">
        <h1 className="mb-2 font-display text-2xl font-bold text-stone-900">Connect Firebase to get started</h1>
        <p className="mb-3 text-sm text-stone-600">
          Copy <code className="rounded bg-stone-100 px-1">.env.example</code> to <code className="rounded bg-stone-100 px-1">.env</code> and fill in your
          Firebase web-app config, then restart <code className="rounded bg-stone-100 px-1">npm run dev</code>.
        </p>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-stone-600">
          <li>Create a Firebase project and add a <b>Web app</b>.</li>
          <li>Enable <b>Authentication</b> (Email/Password and/or Google).</li>
          <li>Create a <b>Firestore</b> database and publish <code className="rounded bg-stone-100 px-1">firestore.rules</code>.</li>
        </ol>
        <p className="mt-3 text-sm text-stone-500">The README has the full walkthrough.</p>
      </div>
    </div>
  );
}
