import { FastifyReply, FastifyRequest } from "fastify";

type RateLimitOptions = {
    maxRequests: number;
    windowMs: number;
};

type Entry = {
    count: number;
    resetAt: number;
};

export function createRateLimiter(options: RateLimitOptions) {
    const store = new Map<string, Entry>();

    return function rateLimit(
        request: FastifyRequest,
        reply: FastifyReply,
    ): boolean {
        const now = Date.now();
        const clientKey = request.ip || "unknown";
        const existing = store.get(clientKey);

        if (!existing || existing.resetAt <= now) {
            store.set(clientKey, {
                count: 1,
                resetAt: now + options.windowMs,
            });

            reply.header("x-ratelimit-limit", options.maxRequests);
            reply.header("x-ratelimit-remaining", options.maxRequests - 1);
            return true;
        }

        if (existing.count >= options.maxRequests) {
            const retryAfterSeconds = Math.max(
                1,
                Math.ceil((existing.resetAt - now) / 1000),
            );

            reply.header("retry-after", retryAfterSeconds);
            reply.code(429).send({
                error: "Too many requests",
                retryAfterSeconds,
            });
            return false;
        }

        existing.count += 1;
        reply.header("x-ratelimit-limit", options.maxRequests);
        reply.header(
            "x-ratelimit-remaining",
            options.maxRequests - existing.count,
        );
        return true;
    };
}
