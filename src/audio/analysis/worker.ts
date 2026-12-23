import { analyzeSong } from './analyze.ts';
import { hearTempo } from './tempo.ts';
import type { Excerpt } from '../live.ts';

type Ask = { id: number; left: Float32Array; right: Float32Array | null; sampleRate: number } | { id: number; excerpt: Excerpt };

self.onmessage = async (e: MessageEvent<Ask>) => {
  const d = e.data;
  try {
    const result =
      'excerpt' in d
        ? hearTempo(d.excerpt)
        : await analyzeSong({ left: d.left, right: d.right, sampleRate: d.sampleRate }, (p, step) => self.postMessage({ id: d.id, p, step }));
    self.postMessage({ id: d.id, result });
  } catch (err) {
    self.postMessage({ id: d.id, error: String((err as Error)?.message ?? err) });
  }
};
