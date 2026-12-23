import { useCallback, useEffect, useRef, useState } from 'react';

/** Muat data async saat mount; `reload()` memuat ulang tanpa mengosongkan data lama. */
export function useAsync(fn) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const reload = useCallback(async () => {
    const my = (seq.current += 1);
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fnRef.current();
      if (my === seq.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (my === seq.current) setState((s) => ({ ...s, error, loading: false }));
    }
  }, []);
  useEffect(() => {
    reload();
    return () => {
      seq.current += 1;
    };
  }, [reload]);
  return { ...state, reload };
}
