import { promises as fs } from "node:fs";
import path from "node:path";
import { getStore } from "@netlify/blobs";

/**
 * Tiny key-value store. On Netlify it is Netlify Blobs. In local dev (the Vite
 * plugin sets LOCAL_STORE=1) it is JSON files in .data/, so no Netlify CLI is needed.
 */
export interface KV {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

let instance: KV | null = null;

export function kv(): KV {
  if (instance) return instance;
  instance = process.env.LOCAL_STORE === "1" ? fileStore(path.join(process.cwd(), ".data")) : blobStore();
  return instance;
}

/** For tests. */
export function setKv(next: KV | null): void {
  instance = next;
}

function blobStore(): KV {
  const store = getStore({ name: "growth-kit", consistency: "strong" });
  return {
    get: async <T>(key: string) => ((await store.get(key, { type: "json" })) as T | null) ?? null,
    set: async (key, value) => {
      await store.setJSON(key, value);
    },
    delete: async (key) => {
      await store.delete(key);
    },
  };
}

export function fileStore(dir: string): KV {
  const file = (key: string) => path.join(dir, `${encodeURIComponent(key)}.json`);
  return {
    async get<T>(key: string) {
      try {
        return JSON.parse(await fs.readFile(file(key), "utf8")) as T;
      } catch {
        return null;
      }
    },
    async set(key, value) {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(file(key), JSON.stringify(value));
    },
    async delete(key) {
      await fs.rm(file(key), { force: true });
    },
  };
}

export function memoryStore(): KV {
  const map = new Map<string, string>();
  return {
    get: async <T>(key: string) => (map.has(key) ? (JSON.parse(map.get(key)!) as T) : null),
    set: async (key, value) => {
      map.set(key, JSON.stringify(value));
    },
    delete: async (key) => {
      map.delete(key);
    },
  };
}
