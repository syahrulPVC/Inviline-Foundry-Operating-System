import { useEffect, useState, useSyncExternalStore } from 'react';
import storage from '../services/storageService.js';
import { getStorageStatus, subscribeStorageStatus, canStorage } from '../lib/foundryStorage.js';
import { getRealtimeStatus, subscribeRealtimeStatus } from '../lib/realtimeSync.js';
import { useSession } from './useAuth.js';

/** Status Real-Time Database (koneksi, peran server, antrean simpan, migrasi). */
export function useRealtimeStatus() {
  return useSyncExternalStore(subscribeRealtimeStatus, getRealtimeStatus, getRealtimeStatus);
}

/** Status Storage file biner (backend, bucket, busy, error). */
export function useStorageStatus() {
  return useSyncExternalStore(subscribeStorageStatus, getStorageStatus, getStorageStatus);
}

/** Apakah kuota localStorage pernah penuh di sesi ini? */
export function useLocalQuota() {
  const [exceeded, setExceeded] = useState(() => storage.health().quotaExceeded);
  useEffect(
    () =>
      storage.subscribe((e) => {
        if (e === '__quota') setExceeded(storage.health().quotaExceeded);
      }),
    [],
  );
  return exceeded;
}

/** Hak storage sesi aktif: can(action, path). */
export function useStorageAccess() {
  const role = useSession()?.role ?? null;
  return { role, can: (action, path) => canStorage(role, action, path) };
}
