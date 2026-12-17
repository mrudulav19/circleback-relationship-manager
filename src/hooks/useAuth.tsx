import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dataStore, type Session } from '@/services';

interface AuthState {
  session: Session | null;
  loading: boolean;
  /** True after the user opened a password-reset link, until they set a new password. */
  recovering: boolean;
  signIn(email: string, password: string): Promise<void>;
  /** Resolves to false when the account must confirm its email before signing in. */
  signUp(email: string, password: string, displayName: string): Promise<{ signedIn: boolean }>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const sameSession = (a: Session | null, b: Session | null) => a?.user_id === b?.user_id && a?.email === b?.email;

function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSessionState] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);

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

    const unsubscribe = dataStore.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') setRecovering(false);
      setSession(s);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [setSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    setSession(await dataStore.signIn(email, password));
  }, [setSession]);

  const signUp = useCallback(async (email: string, password: string, name: string) => {
    const { session: s } = await dataStore.signUp(email, password, name, browserTimezone());
    if (s) setSession(s);
    return { signedIn: Boolean(s) };
  }, [setSession]);

  const signOut = useCallback(async () => {
    await dataStore.signOut();
    setSession(null);
    setRecovering(false);
  }, [setSession]);

  const requestPasswordReset = useCallback((email: string) => dataStore.requestPasswordReset(email), []);

  const updatePassword = useCallback(async (password: string) => {
    await dataStore.updatePassword(password);
    setRecovering(false);
  }, []);

  const value = useMemo(
    () => ({ session, loading, recovering, signIn, signUp, signOut, requestPasswordReset, updatePassword }),
    [session, loading, recovering, signIn, signUp, signOut, requestPasswordReset, updatePassword],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
