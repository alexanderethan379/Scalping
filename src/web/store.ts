import { useEffect, useState } from 'react';

/* A small slice of the artifact `db` API, plus an in-memory stand-in with the same shape for previews and tests. */

export interface Snap {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
}
interface QuerySnap {
  docs: Snap[];
  metadata: { fromCache: boolean };
}
type Unsub = () => void;
export interface DocRef {
  id: string;
  get(): Promise<Snap>;
  set(data: Record<string, unknown>): Promise<void>;
  update(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  onSnapshot(next: (s: Snap) => void, error?: (e: { code: string; message: string }) => void): Unsub;
}
export interface CollRef {
  doc(id?: string): DocRef;
  onSnapshot(next: (s: QuerySnap) => void, error?: (e: { code: string; message: string }) => void): Unsub;
}
export interface Db {
  doc(path: string): DocRef;
  collection(path: string): CollRef;
}

export class MemoryDb implements Db {
  private docs = new Map<string, Record<string, unknown>>();
  private listeners = new Set<() => void>();

  constructor(seed: Record<string, Record<string, unknown>> = {}) {
    for (const [path, body] of Object.entries(seed)) this.docs.set(path, structuredClone(body));
  }
  private emit() {
    for (const l of this.listeners) l();
  }
  private snap(path: string): Snap {
    const body = this.docs.get(path);
    return {
      id: path.split('/').pop()!,
      exists: body !== undefined,
      data: () => (body ? Object.freeze(structuredClone(body)) : undefined),
      metadata: { fromCache: false, hasPendingWrites: false },
    };
  }
  doc(path: string): DocRef {
    return {
      id: path.split('/').pop()!,
      get: async () => this.snap(path),
      set: async (data) => {
        this.docs.set(path, structuredClone(data));
        this.emit();
      },
      update: async (data) => {
        const cur = this.docs.get(path);
        if (!cur) throw { code: 'invalid_argument', message: 'missing' };
        this.docs.set(path, { ...cur, ...structuredClone(data) });
        this.emit();
      },
      delete: async () => {
        this.docs.delete(path);
        this.emit();
      },
      onSnapshot: (next) => {
        const fire = () => next(this.snap(path));
        this.listeners.add(fire);
        queueMicrotask(fire);
        return () => this.listeners.delete(fire);
      },
    };
  }
  collection(path: string): CollRef {
    const prefix = `${path}/`;
    return {
      doc: (id) => this.doc(`${prefix}${id ?? Math.random().toString(36).slice(2, 12)}`),
      onSnapshot: (next) => {
        const fire = () => {
          const docs = [...this.docs.keys()]
            .filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
            .sort()
            .map((k) => this.snap(k));
          next({ docs, metadata: { fromCache: false } });
        };
        this.listeners.add(fire);
        queueMicrotask(fire);
        return () => this.listeners.delete(fire);
      },
    };
  }
}

export type DbState = { db: Db; mode: 'live' | 'memory' } | null;

/** Resolves the artifact db, or an in-memory one when this view has none. */
export function useDb(): DbState {
  const [state, setState] = useState<DbState>(null);
  useEffect(() => {
    let done = false;
    const c = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
    if (!c?.use) {
      setState({ db: new MemoryDb(), mode: 'memory' });
      return;
    }
    c.use('db')
      .then((db) => {
        done = true;
        setState(db ? { db: db as Db, mode: 'live' } : { db: new MemoryDb(), mode: 'memory' });
      })
      .catch(() => setState({ db: new MemoryDb(), mode: 'memory' }));
    return () => {
      done = true;
      void done;
    };
  }, []);
  return state;
}

export interface Loaded<T> {
  value: T;
  loaded: boolean;
  slow: boolean;
  error?: string;
}

/** Subscribe once to a collection; rows are {id, ...data}. */
export function useCollection<T>(db: Db | undefined, path: string): Loaded<(T & { id: string })[]> {
  const [state, setState] = useState<Loaded<(T & { id: string })[]>>({ value: [], loaded: false, slow: false });
  useEffect(() => {
    if (!db) return;
    const timer = setTimeout(() => setState((s) => (s.loaded ? s : { ...s, slow: true })), 10_000);
    const unsub = db.collection(path).onSnapshot(
      (snap) => {
        const rows = snap.docs.filter((d) => d.exists).map((d) => ({ ...(d.data() as T), id: d.id }));
        if (!snap.metadata.fromCache) clearTimeout(timer);
        setState({ value: rows, loaded: !snap.metadata.fromCache, slow: false });
      },
      (e) => {
        clearTimeout(timer);
        setState((s) => ({ ...s, loaded: true, error: e.message }));
      },
    );
    return () => {
      clearTimeout(timer);
      unsub();
    };
  }, [db, path]);
  return state;
}

/** Subscribe once to a document; value is undefined until it exists. */
export function useDocument<T>(db: Db | undefined, path: string): Loaded<T | undefined> {
  const [state, setState] = useState<Loaded<T | undefined>>({ value: undefined, loaded: false, slow: false });
  useEffect(() => {
    if (!db) return;
    const timer = setTimeout(() => setState((s) => (s.loaded ? s : { ...s, slow: true })), 10_000);
    const unsub = db.doc(path).onSnapshot(
      (snap) => {
        if (!snap.metadata.fromCache) clearTimeout(timer);
        setState({ value: snap.exists ? (snap.data() as T) : undefined, loaded: !snap.metadata.fromCache, slow: false });
      },
      (e) => {
        clearTimeout(timer);
        setState((s) => ({ ...s, loaded: true, error: e.message }));
      },
    );
    return () => {
      clearTimeout(timer);
      unsub();
    };
  }, [db, path]);
  return state;
}
