import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { backend, type PlaceBundle } from './backend';
import type { Queue, QueueState } from './queue';

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** Loads a place and its queues. */
export function usePlace(slug: string | undefined) {
  const [data, setData] = useState<PlaceBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!slug) return;
    try {
      const b = await backend.getPlace(slug);
      if (!b) { setError('No place found for this code. Please check the poster or ask at the desk.'); return; }
      setData(b); setError(null);
    } catch (e) { setError(message(e, 'Could not load this place.')); }
  }, [slug]);
  useEffect(() => { reload(); }, [reload]);
  return { place: data?.place ?? null, queues: data?.queues ?? [], error, reload };
}

/** Keeps one queue live: realtime changes, app resume, and a 60 second safety net. */
export function useQueueState(queue: Queue | null | undefined, asStaff: boolean) {
  const [state, setState] = useState<QueueState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState(0);
  const ref = useRef<Queue | null>(null);
  ref.current = queue ?? null;

  const refresh = useCallback(async () => {
    const q = ref.current;
    if (!q) return;
    try { setState(await backend.loadQueue(q, asStaff)); setUpdatedAt(Date.now()); setError(null); }
    catch (e) { setError(message(e, 'Could not load the queue.')); }
  }, [asStaff]);

  const id = queue?.id;
  useEffect(() => {
    if (!id || !ref.current) return;
    setState(null);
    refresh();
    const stop = backend.watch(ref.current, refresh);
    const sub = AppState.addEventListener('change', s => { if (s === 'active') refresh(); });
    const timer = setInterval(refresh, 60_000);
    return () => { stop(); sub.remove(); clearInterval(timer); };
  }, [id, refresh]);

  return { state, error, updatedAt, refresh };
}
