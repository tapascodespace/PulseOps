type QueryValue = string | number | boolean | Array<string | number | boolean>;

export class ExternalApiError extends Error {
    statusCode: number;
    details?: string;

    constructor(statusCode: number, message: string, details?: string) {
        super(message);
        this.name = "ExternalApiError";
        this.statusCode = statusCode;
        this.details = details;
    }
}

export function appendQueryParams(
    url: URL,
    query?: Record<string, QueryValue | undefined>,
): void {
    if (!query) {
        return;
    }

    for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) {
            continue;
        }

        if (Array.isArray(value)) {
            for (const item of value) {
                url.searchParams.append(key, String(item));
            }
            continue;
        }

        url.searchParams.append(key, String(value));
    }
}

export async function fetchJson<T>(options: {
    baseUrl: string;
    path: string;
    query?: Record<string, QueryValue | undefined>;
    headers?: Record<string, string>;
    timeoutMs?: number;
    providerName: string;
}): Promise<T> {
    const url = new URL(options.path, options.baseUrl);
    appendQueryParams(url, options.query);

    let response: Response;

    try {
        response = await fetch(url, {
            headers: {
                accept: "application/json",
                ...options.headers,
            },
            signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
        });
    } catch (error) {
        throw new ExternalApiError(
            502,
            `Failed to reach ${options.providerName}`,
            error instanceof Error ? error.message : undefined,
        );
    }

    if (!response.ok) {
        throw new ExternalApiError(
            response.status,
            `${options.providerName} request failed`,
            await response.text(),
        );
    }

    return (await response.json()) as T;
}
