import { createContext } from 'react';
import type { User } from '@supabase/supabase-js';
import type { UserProfile } from '@/types/auth';

export type AuthStatus =
  | 'unconfigured'
  | 'loading'
  | 'authenticated'
  | 'unauthenticated';

export interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  profile: UserProfile | null;
  sessionNotice: string | null;
  configIssues: string[];
  signIn: (email: string, password: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  signOut: (notice?: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  clearSessionNotice: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
