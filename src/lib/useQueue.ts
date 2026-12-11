import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { backend } from './backend';
import type { Clinic, QueueState } from './queue';

/** Loads a clinic's queue and keeps it live (realtime, app resume, and a 60 s safety net). */
export function useQueue(slug: string | undefined, asStaff: boolean) {
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number>(0);
  const clinicRef = useRef<Clinic | null>(null);

  const refresh = useCallback(async () => {
    const c = clinicRef.current;
    if (!c) return;
    try { setQueue(await backend.loadQueue(c, asStaff)); setUpdatedAt(Date.now()); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load the queue.'); }
  }, [asStaff]);

  useEffect(() => {
    if (!slug) return;
    let stop = () => {};
    let alive = true;
    (async () => {
      try {
        const c = await backend.getClinic(slug);
        if (!alive) return;
        if (!c) { setError('No clinic found for this code.'); return; }
        clinicRef.current = c; setClinic(c);
        await refresh();
        stop = backend.watch(c, refresh);
      } catch (e) { setError(e instanceof Error ? e.message : 'Could not load the clinic.'); }
    })();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') refresh(); });
    const timer = setInterval(refresh, 60_000);
    return () => { alive = false; stop(); sub.remove(); clearInterval(timer); };
  }, [slug, refresh]);

  return { clinic, queue, error, updatedAt, refresh };
}
