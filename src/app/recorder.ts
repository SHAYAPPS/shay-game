import type { Engine } from '../audio/engine';

const KINDS = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

/** Films the show: the picture from the cameras with the sound of the stadium. */
export class Recorder {
  private rec: MediaRecorder | null = null;
  private parts: Blob[] = [];
  private sound: { stop: () => void } | null = null;
  since = 0;

  static get possible() {
    return typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function' && KINDS.some((k) => MediaRecorder.isTypeSupported(k));
  }
  get running() {
    return this.rec !== null;
  }

  start(canvas: HTMLCanvasElement, e: Engine) {
    const type = KINDS.find((k) => MediaRecorder.isTypeSupported(k))!;
    const picture = canvas.captureStream(60);
    const sound = e.capture();
    const s = new MediaStream([...picture.getVideoTracks(), ...sound.stream.getAudioTracks()]);
    this.parts = [];
    const r = new MediaRecorder(s, { mimeType: type, videoBitsPerSecond: 18_000_000, audioBitsPerSecond: 192_000 });
    r.ondataavailable = (ev) => ev.data.size && this.parts.push(ev.data);
    r.start(1000);
    this.rec = r;
    this.sound = sound;
    this.since = performance.now();
  }

  stop(): Promise<{ blob: Blob; ext: string } | null> {
    const r = this.rec;
    if (!r) return Promise.resolve(null);
    return new Promise((done) => {
      r.onstop = () => {
        this.sound?.stop();
        r.stream.getTracks().forEach((t) => t.stop());
        this.rec = this.sound = null;
        const type = r.mimeType.split(';')[0] || 'video/webm';
        done(this.parts.length ? { blob: new Blob(this.parts, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm' } : null);
        this.parts = [];
      };
      r.stop();
    });
  }
}

interface Host {
  use(name: string): Promise<{ save(f: { filename: string; data: Blob }): Promise<unknown> } | null>;
}
/** Hand a file to the person, the way the page they are on allows it. */
export async function saveFile(name: string, blob: Blob): Promise<boolean> {
  const host = (window as { claude?: Host }).claude;
  if (host?.use) {
    const d = await host.use('downloads');
    if (!d) return false;
    await d.save({ filename: name, data: blob });
    return true;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
