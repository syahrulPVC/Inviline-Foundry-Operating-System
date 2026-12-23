import { useSyncExternalStore } from 'react';
import { getSession, subscribe } from '../services/authService.js';
import { canAccessRoute, canDo, canReview, isAdmin } from '../services/accessPolicy.js';

/** Sesi login aktif ({ email, role, signedInAt }) atau null — ikut login/logout & tab lain. */
export function useSession() {
  return useSyncExternalStore(subscribe, getSession, getSession);
}

/** Hak akses sesi aktif: { role, isAdmin, isDesigner, canReview, can(action), canRoute({ mod, view }) }. */
export function useAccess() {
  const session = useSession();
  const role = session?.role ?? null;
  return {
    role,
    isAdmin: isAdmin(role),
    isDesigner: role === 'font_designer',
    canReview: canReview(session?.foundryRole),
    can: (action) => canDo(role, action),
    canRoute: (route) => canAccessRoute(role, route, session?.foundryRole),
  };
}
