// Almacenamiento local en IndexedDB (funciona sin conexión).
// - draft:  el checklist en curso, con fotos y firma. localStorage tiene ~5 MB y las fotos no entran.
// - outbox: reportes terminados que todavía no se pudieron enviar (falta de señal).

const DB_NAME = 'sprai_field_ops';
const DB_VERSION = 1;
const DRAFT_STORE = 'draft';
const OUTBOX_STORE = 'outbox';
const DRAFT_KEY = 'current';
const LEGACY_DRAFT_LS_KEY = 'sprai_field_ops_state_v3'; // versiones anteriores guardaban el borrador en localStorage

export const OUTBOX_EVENT = 'sprai-outbox-changed';

export interface OutboxMeta {
  reportId: string;
  filename: string;
  clientName: string;
  sprAiNumber: string;
  createdAt: number;
  attempts: number;
  lastError?: string;
  definitiveError?: boolean; // Google respondió que el envío falló: no se reintenta solo, solo con "Enviar ahora"
}

export interface OutboxItem extends OutboxMeta {
  payload: any; // exactamente lo que espera el Apps Script
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB no disponible')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DRAFT_STORE)) db.createObjectStore(DRAFT_STORE);
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) db.createObjectStore(OUTBOX_STORE, { keyPath: 'reportId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB bloqueada'));
  });
}

async function run<T = any>(store: string, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = op(t.objectStore(store));
      t.oncomplete = () => resolve((req ? (req as IDBRequest).result : undefined) as T);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transacción cancelada'));
    });
  } finally {
    db.close();
  }
}

// ---------------- Borrador ----------------

export async function saveDraft(state: unknown): Promise<void> {
  try {
    await run(DRAFT_STORE, 'readwrite', s => s.put(state, DRAFT_KEY));
  } catch (e) {
    // IndexedDB no disponible: último recurso, localStorage
    try { localStorage.setItem(LEGACY_DRAFT_LS_KEY, JSON.stringify(state)); } catch { throw e; }
  }
}

export async function loadDraft(): Promise<any | null> {
  try {
    const d = await run(DRAFT_STORE, 'readonly', s => s.get(DRAFT_KEY));
    if (d) return d;
  } catch (e) { console.error(e); }
  // Migración: borrador guardado por la versión anterior de la app
  try {
    const saved = localStorage.getItem(LEGACY_DRAFT_LS_KEY);
    if (saved) return JSON.parse(saved);
  } catch (e) { console.error(e); }
  return null;
}

export async function clearDraft(): Promise<void> {
  try { localStorage.removeItem(LEGACY_DRAFT_LS_KEY); } catch { /* ignorar */ }
  await run(DRAFT_STORE, 'readwrite', s => s.delete(DRAFT_KEY));
}

// ---------------- Cola de envío ----------------

function notifyOutboxChanged() {
  try { window.dispatchEvent(new Event(OUTBOX_EVENT)); } catch { /* ignorar */ }
}

export function onOutboxChange(cb: () => void): () => void {
  window.addEventListener(OUTBOX_EVENT, cb);
  return () => window.removeEventListener(OUTBOX_EVENT, cb);
}

export async function addToOutbox(item: OutboxItem): Promise<void> {
  await run(OUTBOX_STORE, 'readwrite', s => s.put(item));
  notifyOutboxChanged();
}

// Lista SIN el contenido pesado (PDF y fotos), para mostrar en pantalla sin gastar memoria.
export async function listOutbox(): Promise<OutboxMeta[]> {
  try {
    const db = await openDb();
    try {
      return await new Promise<OutboxMeta[]>((resolve, reject) => {
        const out: OutboxMeta[] = [];
        const t = db.transaction(OUTBOX_STORE, 'readonly');
        const req = t.objectStore(OUTBOX_STORE).openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (c) {
            const { payload, ...meta } = c.value as OutboxItem;
            out.push(meta);
            c.continue();
          }
        };
        t.oncomplete = () => resolve(out.sort((a, b) => a.createdAt - b.createdAt));
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      });
    } finally {
      db.close();
    }
  } catch (e) {
    console.error(e);
    return [];
  }
}

export async function getOutboxItem(reportId: string): Promise<OutboxItem | null> {
  try {
    return (await run<OutboxItem | undefined>(OUTBOX_STORE, 'readonly', s => s.get(reportId))) || null;
  } catch (e) {
    console.error(e);
    return null;
  }
}

export async function removeFromOutbox(reportId: string): Promise<void> {
  await run(OUTBOX_STORE, 'readwrite', s => s.delete(reportId));
  notifyOutboxChanged();
}

export async function updateOutboxItem(reportId: string, patch: Partial<OutboxMeta>): Promise<void> {
  await run(OUTBOX_STORE, 'readwrite', s => {
    const g = s.get(reportId);
    g.onsuccess = () => { if (g.result) s.put({ ...g.result, ...patch }); };
    return g;
  });
  notifyOutboxChanged();
}

// Pide al navegador que no borre estos datos si falta espacio (ayuda en Android y escritorio).
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
  } catch { /* ignorar */ }
}
