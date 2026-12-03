// Storage layer: Netlify Blobs in production, an in-memory map in tests.
import { getStore } from "@netlify/blobs";

export interface KV {
  get(key: string): Promise<any | null>;
  set(key: string, val: any, opts?: { onlyIfNew?: boolean }): Promise<boolean>;
  del(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
  getBin(key: string): Promise<{ data: ArrayBuffer; type: string } | null>;
  setBin(key: string, data: ArrayBuffer, type: string): Promise<void>;
}

const REGION = "ap-southeast-2"; // Sydney, closest to the Sunshine Coast. Must be passed on every call.

function blobsKV(): KV {
  const data = getStore({ name: "summer-six", region: REGION, consistency: "strong" } as any);
  const files = getStore({ name: "summer-six-files", region: REGION, consistency: "strong" } as any);
  return {
    async get(key) {
      return await data.get(key, { type: "json", consistency: "strong" } as any);
    },
    async set(key, val, opts) {
      const r: any = await data.setJSON(key, val, opts?.onlyIfNew ? { onlyIfNew: true } : undefined);
      return opts?.onlyIfNew ? !!r?.modified : true;
    },
    async del(key) {
      await data.delete(key);
    },
    async list(prefix) {
      const { blobs } = await data.list({ prefix });
      return blobs.map((b: any) => b.key);
    },
    async getBin(key) {
      const r: any = await files.getWithMetadata(key, { type: "arrayBuffer", consistency: "strong" } as any);
      if (r === null) return null;
      return { data: r.data, type: r.metadata?.type || "image/jpeg" };
    },
    async setBin(key, buf, type) {
      await files.set(key, buf, { metadata: { type } });
    },
  };
}

export function memoryKV(): KV {
  const m = new Map<string, string>();
  const b = new Map<string, { data: ArrayBuffer; type: string }>();
  return {
    async get(k) {
      const v = m.get(k);
      return v === undefined ? null : JSON.parse(v);
    },
    async set(k, v, o) {
      if (o?.onlyIfNew && m.has(k)) return false;
      m.set(k, JSON.stringify(v));
      return true;
    },
    async del(k) {
      m.delete(k);
    },
    async list(p) {
      return [...m.keys()].filter((k) => k.startsWith(p)).sort();
    },
    async getBin(k) {
      return b.get(k) ?? null;
    },
    async setBin(k, d, t) {
      b.set(k, { data: d, type: t });
    },
  };
}

let kv: KV | null = null;
export function db(): KV {
  if ((globalThis as any).__SS_KV) return (globalThis as any).__SS_KV;
  if (!kv) kv = blobsKV();
  return kv;
}

/** Read many keys in parallel with a concurrency limit. */
export async function getMany(keys: string[], limit = 40): Promise<any[]> {
  const out: any[] = new Array(keys.length);
  let i = 0;
  const store = db();
  async function worker() {
    while (i < keys.length) {
      const idx = i++;
      out[idx] = await store.get(keys[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, keys.length) }, worker));
  return out;
}

export async function getPrefix<T = any>(prefix: string): Promise<T[]> {
  const keys = await db().list(prefix);
  return (await getMany(keys)).filter((x) => x !== null);
}
