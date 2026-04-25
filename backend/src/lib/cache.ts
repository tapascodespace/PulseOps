type CacheEntry<T> = {
    value: T;
    fetchedAt: number;
    expiresAt: number;
};

export type CacheResultMeta = {
    cached: boolean;
    stale: boolean;
    cachedAt: string | null;
    expiresAt: string | null;
};

export class MemoryCache<T> {
    private store = new Map<string, CacheEntry<T>>();

    get(key: string): CacheEntry<T> | undefined {
        return this.store.get(key);
    }

    set(key: string, value: T, ttlMs: number): CacheEntry<T> {
        const fetchedAt = Date.now();
        const entry = {
            value,
            fetchedAt,
            expiresAt: fetchedAt + ttlMs,
        };

        this.store.set(key, entry);
        return entry;
    }
}

export async function fetchWithCache<T>(options: {
    cache: MemoryCache<T>;
    key: string;
    ttlMs: number;
    refresh: boolean;
    load: () => Promise<T>;
}): Promise<{ value: T; meta: CacheResultMeta }> {
    const existing = options.cache.get(options.key);
    const now = Date.now();

    if (!options.refresh && existing && existing.expiresAt > now) {
        return {
            value: existing.value,
            meta: {
                cached: true,
                stale: false,
                cachedAt: new Date(existing.fetchedAt).toISOString(),
                expiresAt: new Date(existing.expiresAt).toISOString(),
            },
        };
    }

    try {
        const value = await options.load();
        const stored = options.cache.set(options.key, value, options.ttlMs);

        return {
            value,
            meta: {
                cached: false,
                stale: false,
                cachedAt: new Date(stored.fetchedAt).toISOString(),
                expiresAt: new Date(stored.expiresAt).toISOString(),
            },
        };
    } catch (error) {
        if (existing) {
            return {
                value: existing.value,
                meta: {
                    cached: true,
                    stale: true,
                    cachedAt: new Date(existing.fetchedAt).toISOString(),
                    expiresAt: new Date(existing.expiresAt).toISOString(),
                },
            };
        }

        throw error;
    }
}
