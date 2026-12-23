import { analyzeSong } from './analysis/analyze';
import { hearTempo } from './analysis/tempo';
import type { SongMap } from './analysis/types';
import type { Excerpt, Verdict } from './live';
import AnalysisWorker from './analysis/worker.ts?worker&inline';

export type Progress = (p: number, step: string) => void;
interface Reply {
  id: number;
  p?: number;
  step?: string;
  result?: unknown;
  error?: string;
}

/** A helper thread that answers questions in any order. */
class Desk {
  /** Undefined: not started yet. Null: this page may not have one. */
  private w: Worker | null | undefined;
  private n = 1;
  private readonly jobs = new Map<number, { progress?: Progress; done: (v: unknown) => void; fail: (e: Error) => void }>();

  get works() {
    if (this.w === undefined) {
      try {
        this.w = new AnalysisWorker();
        this.w!.onmessage = (e: MessageEvent<Reply>) => {
          const { id, p, step, result, error } = e.data;
          const j = this.jobs.get(id);
          if (!j) return;
          if (p !== undefined) return j.progress?.(p, step!);
          this.jobs.delete(id);
          if (error) j.fail(new Error(error));
          else j.done(result);
        };
        this.w!.onerror = () => {
          this.w = null;
          for (const j of this.jobs.values()) j.fail(new Error('no worker'));
          this.jobs.clear();
        };
      } catch {
        this.w = null;
      }
    }
    return this.w !== null;
  }
  ask<T>(what: object, move: Transferable[], progress?: Progress) {
    return new Promise<T>((done, fail) => {
      const id = this.n++;
      this.jobs.set(id, { progress, done: done as (v: unknown) => void, fail });
      this.w!.postMessage({ id, ...what }, move);
    });
  }
}
// Separate desks, so learning a whole playlist never holds up the next song or the live beat.
const songs = new Desk();
const later = new Desk();
const beats = new Desk();
/** Whether songs can be learned beside the show without stopping the picture. */
export const canStudyAhead = () => later.works;

/** Learn a decoded song. Runs beside the show, so the picture never stops. */
export async function learn(b: AudioBuffer, progress: Progress, patient = false): Promise<SongMap> {
  const desk = patient ? later : songs;
  const copy = () => ({
    left: b.getChannelData(0).slice(),
    right: b.numberOfChannels > 1 ? b.getChannelData(1).slice() : null,
    sampleRate: b.sampleRate,
  });
  if (desk.works) {
    try {
      const d = copy();
      return await desk.ask<SongMap>(d, d.right ? [d.left.buffer, d.right.buffer] : [d.left.buffer], progress);
    } catch (e) {
      if (desk.works) throw e;
    }
  }
  return analyzeSong(copy(), async (p, step) => {
    progress(p, step);
    await new Promise<void>((r) => setTimeout(r, 0));
  });
}

/** The live ear's second opinion. */
export async function study(e: Excerpt): Promise<Verdict> {
  return beats.works ? beats.ask<Verdict>({ excerpt: e }, [e.onset.buffer, e.low.buffer, e.mid.buffer, e.high.buffer]) : hearTempo(e);
}
