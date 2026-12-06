import { isConfigured } from './lib/firebase';
import { useAuthUser } from './lib/hooks';
import { AuthScreen, SetupNotice } from './components/AuthScreen';
import { Workspace } from './Workspace';

function Gate() {
  const { user, loading } = useAuthUser();
  if (loading) {
    return <div className="flex h-full items-center justify-center text-sm text-stone-500">Loading…</div>;
  }
  if (!user) return <AuthScreen />;
  // key by uid so all per-user state resets on account switch
  return <Workspace key={user.uid} user={user} />;
}

export default function App() {
  if (!isConfigured) return <SetupNotice />;
  return <Gate />;
}
