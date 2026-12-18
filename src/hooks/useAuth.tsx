import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dataStore, type Session } from '@/services';

interface AuthState {
  session: Session | null;
  loading: boolean;
  /** Supabase mode: leaves the app for Google's sign-in page and comes back signed in. */
  signInWithGoogle(): Promise<void>;
  /** Demo mode: opens this browser's demo account for that name. */
  signInDemo(displayName: string): Promise<void>;
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const sameSession = (a: Session | null, b: Session | null) => a?.user_id === b?.user_id && a?.email === b?.email;

function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSessionState] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  // Keep the same object when only the token was refreshed, so data does not reload.
  const setSession = useCallback((next: Session | null) => {
    setSessionState((prev) => (sameSession(prev, next) ? prev : next));
  }, []);

  useEffect(() => {
    let active = true;
    dataStore
      .getSession()
      .then((s) => active && setSession(s))
      .catch(() => active && setSession(null))
      .finally(() => active && setLoading(false));

    const unsubscribe = dataStore.onAuthStateChange((_event, s) => setSession(s));
    return () => {
      active = false;
      unsubscribe();
    };
  }, [setSession]);

  const signInWithGoogle = useCallback(() => dataStore.signInWithGoogle(browserTimezone()), []);

  const signInDemo = useCallback(async (name: string) => {
    setSession(await dataStore.signInDemo(name, browserTimezone()));
  }, [setSession]);

  const signOut = useCallback(async () => {
    await dataStore.signOut();
    setSession(null);
  }, [setSession]);

  const value = useMemo(
    () => ({ session, loading, signInWithGoogle, signInDemo, signOut }),
    [session, loading, signInWithGoogle, signInDemo, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
