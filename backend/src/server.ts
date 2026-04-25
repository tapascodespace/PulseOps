import Fastify from "fastify";
import cors from "@fastify/cors";
import { config } from "./config";
import { ensureDuckDbSchema } from "./lib/duckdb";
import { createRateLimiter } from "./lib/rate-limit";
import { registerRoutes } from "./routes";

function buildApp() {
    const app = Fastify({ logger: true });
    const rateLimit = createRateLimiter({
        maxRequests: config.rateLimitMaxRequests,
        windowMs: config.rateLimitWindowMs,
    });

    app.register(cors, {
        origin: config.allowedOrigins?.length ? config.allowedOrigins : true,
    });

    app.addHook("onRequest", async (request, reply) => {
        if (!rateLimit(request, reply)) {
            return reply;
        }
    });

    app.addHook("onSend", async (_request, reply, payload) => {
        reply.header("x-content-type-options", "nosniff");
        reply.header("referrer-policy", "no-referrer");
        return payload;
    });

    app.setErrorHandler((error, _request, reply) => {
        if (reply.sent) {
            return;
        }

        const statusCode =
            typeof error === "object" &&
            error !== null &&
            "statusCode" in error &&
            typeof error.statusCode === "number" &&
            error.statusCode >= 400
                ? error.statusCode
                : 500;
        const message =
            error instanceof Error && error.message
                ? error.message
                : "Unexpected server error";

        reply.status(statusCode).send({
            error: message,
        });
    });

    void app.register(registerRoutes);

    return app;
}

async function main(): Promise<void> {
    await ensureDuckDbSchema();
    const app = buildApp();

    try {
        await app.listen({ port: config.port, host: "0.0.0.0" });
    } catch (error) {
        app.log.error(error);
        process.exit(1);
    }
}

void main();
