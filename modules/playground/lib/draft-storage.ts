import { normalizeTemplateTree } from "./project-tree";
import type { TemplateFolder } from "./path-to-json";

export interface ProjectDraft {
  id: string;
  ownerId: string;
  projectId: string;
  scope: string;
  tree: TemplateFolder;
  baseRevision: string | null;
  updatedAt: number;
}
export interface DraftStorage {
  list(ownerId: string, projectId: string): Promise<ProjectDraft[]>;
  put(draft: ProjectDraft): Promise<void>;
  remove(id: string, ownerId: string, projectId: string): Promise<void>;
}
export const draftScope = (ownerId: string, projectId: string) => JSON.stringify([ownerId, projectId]);
const DATABASE = "vibecode-draft-recovery";
const STORE = "drafts";
const PRIVACY = "privacy";

async function connect(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") throw new Error("Browser draft storage is unavailable.");
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 2);
    let settled = false;
    const fail = () => { settled = true; clearTimeout(timer); reject(new Error("Browser draft storage is unavailable.")); };
    const timer = setTimeout(fail, 5000);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "id" }).createIndex("scope", "scope");
      }
      const drafts = request.transaction!.objectStore(STORE);
      if (!drafts.indexNames.contains("owner")) drafts.createIndex("owner", "ownerId");
      if (!request.result.objectStoreNames.contains(PRIVACY)) request.result.createObjectStore(PRIVACY, { keyPath: "ownerId" });
    };
    request.onerror = fail;
    request.onblocked = fail;
    request.onsuccess = () => {
      if (settled) { request.result.close(); return; }
      settled = true; clearTimeout(timer);
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

async function transaction<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, done: (value: T) => void) => void, writableOwner?: string): Promise<T> {
  const database = await connect();
  return new Promise((resolve, reject) => {
    let value: T;
    let tx: IDBTransaction;
    try { tx = database.transaction([STORE, PRIVACY], mode, { durability: "strict" }); }
    catch { database.close(); reject(new Error("Browser draft storage is unavailable.")); return; }
    const timer = setTimeout(() => { try { tx.abort(); } catch { /* Already completed. */ } }, 5000);
    const close = () => { clearTimeout(timer); database.close(); };
    tx.oncomplete = () => { close(); resolve(value); };
    tx.onabort = tx.onerror = () => { close(); reject(new Error("Browser draft storage is full or unavailable. Download your draft to keep a copy.")); };
    try {
      const run = () => work(tx.objectStore(STORE), (result) => { value = result; });
      if (writableOwner) {
        const blocked = tx.objectStore(PRIVACY).get(writableOwner);
        blocked.onsuccess = () => { if (blocked.result) tx.abort(); else run(); };
      } else run();
    }
    catch { tx.abort(); }
  });
}

export const browserDraftStorage: DraftStorage = {
  async list(ownerId, projectId) {
    const scope = draftScope(ownerId, projectId);
    const drafts = await transaction<ProjectDraft[]>("readonly", (store, done) => {
      const request = store.index("scope").getAll(scope);
      request.onsuccess = () => done(request.result);
    });
    return drafts.filter((draft) => draft.ownerId === ownerId && draft.projectId === projectId && draft.scope === scope)
      .map((draft) => ({ ...draft, tree: normalizeTemplateTree(draft.tree) }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async put(draft) {
    const safe = { ...draft, scope: draftScope(draft.ownerId, draft.projectId), tree: normalizeTemplateTree(draft.tree) };
    await transaction<void>("readwrite", (store, done) => {
      const request = store.index("scope").getAllKeys(safe.scope);
      request.onsuccess = () => {
        // Never evict another unsaved tab to make room for this one.
        if (request.result.length >= 16 && !request.result.includes(safe.id)) { store.transaction.abort(); return; }
        const existing = store.get(safe.id);
        existing.onsuccess = () => {
          if (existing.result && (existing.result.ownerId !== safe.ownerId || existing.result.projectId !== safe.projectId || existing.result.scope !== safe.scope)) { store.transaction.abort(); return; }
          store.put(safe); done();
        };
      };
    }, draft.ownerId);
  },
  async remove(id, ownerId, projectId) {
    await transaction<void>("readwrite", (store, done) => {
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result?.scope === draftScope(ownerId, projectId) && request.result.ownerId === ownerId && request.result.projectId === projectId) store.delete(id);
        done();
      };
    });
  },
};

// The deletion fence rejects writes queued in other tabs after account erasure.
// Ordinary cleanup permits future edits and warns the user to close other tabs.
export async function clearBrowserDrafts(ownerId: string, blockFutureWrites = false) {
  if (!ownerId) throw new Error("Sign in before clearing browser drafts.");
  return transaction<number>("readwrite", (store, done) => {
    if (blockFutureWrites) store.transaction.objectStore(PRIVACY).put({ ownerId });
    let count = 0;
    const cursor = store.index("owner").openKeyCursor(IDBKeyRange.only(ownerId));
    cursor.onsuccess = () => {
      const current = cursor.result;
      if (!current) { done(count); return; }
      store.delete(current.primaryKey); count++; current.continue();
    };
  });
}
