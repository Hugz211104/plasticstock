import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { envResult } from '@/lib/env';
import { getSupabaseClient } from '@/lib/supabase';
import { isSessionExpiredError, logDiagnosticError, mapAppError } from '@/lib/errors';
import { queryClient } from '@/lib/queryClient';
import type { UserProfile } from '@/types/auth';
import { AuthContext, type AuthContextValue, type AuthStatus } from '@/app/providers/authContext';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() =>
    envResult.ok ? 'loading' : 'unconfigured',
  );
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const clearAuthState = useCallback((notice?: string) => {
    setUser(null);
    setProfile(null);
    setStatus('unauthenticated');
    queryClient.clear();
    if (notice) {
      setSessionNotice(notice);
    }
  }, []);

  const loadVerifiedUser = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setStatus('unconfigured');
      return;
    }

    // Use server-validated getUser() rather than trusting local storage via getSession()
    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError) {
      if (isSessionExpiredError(userError)) {
        await supabase.auth.signOut().catch(() => undefined);
        clearAuthState('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        return;
      }

      // AuthSessionMissingError is expected for visitors who have not logged in yet
      if (userError.name !== 'AuthSessionMissingError') {
        logDiagnosticError('auth.getUser', userError);
      }
      clearAuthState();
      return;
    }

    if (!userData.user) {
      clearAuthState();
      return;
    }

    const { data: profileData, error: profileError } = await supabase
      .from('user_profiles')
      .select('id, full_name, role, is_active, created_at, updated_at')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (profileError) {
      logDiagnosticError('auth.loadProfile', profileError);
      if (isSessionExpiredError(profileError)) {
        await supabase.auth.signOut().catch(() => undefined);
        clearAuthState('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
        return;
      }
      // Keep authenticated session null-safe if DB migrations have not been deployed yet
      setUser(userData.user);
      setProfile(null);
      setStatus('authenticated');
      return;
    }

    if (profileData && !profileData.is_active) {
      await supabase.auth.signOut().catch(() => undefined);
      clearAuthState('Tài khoản của bạn đã bị vô hiệu hóa. Vui lòng liên hệ chủ cửa hàng.');
      return;
    }

    setUser(userData.user);
    setProfile(profileData);
    setStatus('authenticated');
  }, [clearAuthState]);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        clearAuthState();
      } else if (
        event === 'INITIAL_SESSION' ||
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'USER_UPDATED'
      ) {
        void loadVerifiedUser();
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [clearAuthState, loadVerifiedUser]);

  const signIn = useCallback(
    async (
      email: string,
      password: string,
    ): Promise<{ ok: true } | { ok: false; message: string }> => {
      const supabase = getSupabaseClient();
      if (!supabase) {
        return {
          ok: false,
          message: 'Chưa cấu hình kết nối Supabase. Vui lòng kiểm tra biến môi trường.',
        };
      }

      setSessionNotice(null);
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        logDiagnosticError('auth.signIn', error);
        return { ok: false, message: mapAppError(error).userMessage };
      }

      await loadVerifiedUser();
      return { ok: true };
    },
    [loadVerifiedUser],
  );

  const signOut = useCallback(
    async (notice?: string) => {
      const supabase = getSupabaseClient();
      if (supabase) {
        const { error } = await supabase.auth.signOut();
        if (error) {
          logDiagnosticError('auth.signOut', error);
        }
      }
      clearAuthState(notice);
    },
    [clearAuthState],
  );

  const clearSessionNotice = useCallback(() => setSessionNotice(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      profile,
      sessionNotice,
      configIssues: envResult.ok ? [] : envResult.issues,
      signIn,
      signOut,
      refreshUser: loadVerifiedUser,
      clearSessionNotice,
    }),
    [status, user, profile, sessionNotice, signIn, signOut, loadVerifiedUser, clearSessionNotice],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
