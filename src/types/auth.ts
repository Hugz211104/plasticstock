export interface UserProfile {
  id: string;
  full_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export function isActiveAccount(profile: UserProfile | null | undefined): boolean {
  return Boolean(profile?.is_active);
}
