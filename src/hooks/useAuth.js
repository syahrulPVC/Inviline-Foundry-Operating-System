import { useSyncExternalStore } from 'react';
import { getSession, subscribe } from '../services/authService.js';

/** Sesi login aktif ({ email, role, signedInAt }) atau null — ikut login/logout & tab lain. */
export function useSession() {
  return useSyncExternalStore(subscribe, getSession, getSession);
}
