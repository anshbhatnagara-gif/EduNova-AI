import type { User } from '@supabase/supabase-js';

export function getUserFullName(user: User | null): string | null {
  const metadata = user?.user_metadata;
  if (!metadata) return null;

  const rawName =
    typeof metadata.full_name === 'string' && metadata.full_name.trim()
      ? metadata.full_name.trim()
      : typeof metadata.name === 'string' && metadata.name.trim()
        ? metadata.name.trim()
        : null;

  return rawName;
}

export function getUserFirstName(user: User | null): string {
  const fullName = getUserFullName(user);
  if (!fullName) return 'Student';
  return fullName.split(/\s+/)[0] || 'Student';
}
