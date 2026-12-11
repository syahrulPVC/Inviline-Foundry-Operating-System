import { useSyncExternalStore } from 'react';
import { getSession, subscribe } from '../services/authService.js';
import { canAccessRoute, canDo, isAdmin } from '../services/accessPolicy.js';

/** Sesi login aktif ({ email, role, signedInAt }) atau null — ikut login/logout & tab lain. */
export function useSession() {
  return useSyncExternalStore(subscribe, getSession, getSession);
}

/** Hak akses sesi aktif: { role, isAdmin, can(action), canRoute({ mod, view }) }. */
export function useAccess() {
  const session = useSession();
  const role = session?.role ?? null;
  return {
    role,
    isAdmin: isAdmin(role),
    can: (action) => canDo(role, action),
    canRoute: (route) => canAccessRoute(role, route),
  };
}
