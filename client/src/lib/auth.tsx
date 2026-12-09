import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get, post, session } from './api';
import type { Role, Tokens, User } from './types';

interface RegisterInput {
  fullName: string;
  phone: string;
  password: string;
  role: Exclude<Role, 'ADMIN'>;
  county?: string;
  subCounty?: string;
}

interface Auth {
  user: User | null;
  ready: boolean;
  signIn: (identifier: string, password: string) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
}

const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    session.onSignedOut(() => setUser(null));
    (async () => {
      if (session.hasRefreshToken() && (await session.restore())) {
        try {
          setUser(await get<User>('/auth/me'));
        } catch {
          session.clear();
        }
      }
      setReady(true);
    })();
  }, []);

  const signIn = useCallback(async (identifier: string, password: string) => {
    const res = await post<{ user: User } & Tokens>('/auth/login', { identifier, password });
    session.set(res);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const res = await post<{ user: User } & Tokens>('/auth/register', input);
    session.set(res);
    setUser(res.user);
    return res.user;
  }, []);

  const signOut = useCallback(async () => {
    await session.logout();
    setUser(null);
  }, []);

  const reload = useCallback(async () => {
    setUser(await get<User>('/auth/me'));
  }, []);

  const value = useMemo(() => ({ user, ready, signIn, register, signOut, reload }), [user, ready, signIn, register, signOut, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const value = useContext(Ctx);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
