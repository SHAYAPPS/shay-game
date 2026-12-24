interface Snapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
}
interface Doc {
  set(v: Record<string, unknown>): Promise<void>;
  onSnapshot(next: (s: Snapshot) => void, error: (e: { code?: string }) => void): () => void;
}
interface Host {
  use(name: 'db'): Promise<{ doc(path: string): Doc } | null>;
  use(name: 'user'): Promise<{ id(): Promise<string | null> } | null>;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * One thing that is kept with the page itself when it runs inside Claude. It is there again after the browser forgot
 * everything, and on the person's other devices. Everywhere else this does nothing.
 */
export class Kept {
  /** Settled once it is clear what lies there, or that there is no such place. */
  readonly answered: Promise<void>;
  private settle!: () => void;
  private doc: Doc | null = null;
  /** Nothing is written before it is known what would be overwritten. */
  private known = false;
  private next: object | null = null;
  private busy = false;
  private tries = 0;
  private readonly name: string;
  private readonly heard: (x: unknown, first: boolean) => void;

  /** `heard` gets what lies there: once at the start, and whenever another device changes it. */
  constructor(name: string, heard: (x: unknown, first: boolean) => void) {
    this.name = name;
    this.heard = heard;
    this.answered = new Promise((r) => (this.settle = r));
  }

  async open() {
    const host = (window as { claude?: Host }).claude;
    try {
      const [db, user] = host?.use ? await Promise.all([host.use('db'), host.use('user')]) : [null, null];
      const id = await user?.id();
      if (db && id) {
        this.doc = db.doc(`data/users/${id}/${this.name}`);
        return this.listen();
      }
    } catch {
      // Then it only stays in this browser.
    }
    this.settle();
  }
  private listen() {
    this.doc?.onSnapshot(
      (s) => {
        // An old copy, or an echo of what was just written, says nothing about what lies there.
        if (s.metadata.fromCache || s.metadata.hasPendingWrites) return;
        const first = !this.known;
        this.known = true;
        this.heard(s.exists ? structuredClone(s.data()) : null, first);
        this.settle();
        void this.flush();
      },
      (e) => {
        if (e?.code === 'unavailable' && this.tries++ < 5) setTimeout(() => this.listen(), 15000);
        else {
          this.doc = null;
          this.settle();
        }
      },
    );
  }

  keep(x: object) {
    this.next = structuredClone(x);
    void this.flush();
  }
  /** One at a time, and only the latest. */
  private async flush() {
    if (this.busy || !this.known) return;
    this.busy = true;
    for (let again = 0; this.next && this.doc; ) {
      const x = this.next;
      this.next = null;
      try {
        await this.doc.set(x as Record<string, unknown>);
        again = 0;
      } catch {
        // Once more after a moment. If that fails too, the next change brings everything.
        if (again++) break;
        this.next ??= x;
        await wait(1500 + Math.random() * 1500);
      }
    }
    this.busy = false;
  }
}
