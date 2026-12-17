import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { dataStore, type Session } from '@/services';

interface AuthState {
  session: Session | null;
  loading: boolean;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, displayName: string): Promise<void>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    dataStore.getSession().then((s) => {
      setSession(s);
      setLoading(false);
    });
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setSession(await dataStore.signIn(email, password));
  }, []);
  const signUp = useCallback(async (email: string, password: string, name: string) => {
    setSession(await dataStore.signUp(email, password, name));
  }, []);
  const signOut = useCallback(async () => {
    await dataStore.signOut();
    setSession(null);
  }, []);
  const requestPasswordReset = useCallback((email: string) => dataStore.requestPasswordReset(email), []);

  const value = useMemo(
    () => ({ session, loading, signIn, signUp, signOut, requestPasswordReset }),
    [session, loading, signIn, signUp, signOut, requestPasswordReset],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
