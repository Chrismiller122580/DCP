// Temporary in-memory store. Neon/pg will be re-added once the lockfile is updated.
const store = new Map<string, any>();

export async function getTrading(key: string, fallback: any) {
  return store.has(key) ? store.get(key) : fallback;
}

export async function setTrading(key: string, value: any) {
  store.set(key, value);
  return true;
}
