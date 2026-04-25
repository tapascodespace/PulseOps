import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { listGtfsRouteShortNames } from "./gtfs";

const DEFAULT_ROUTE_PERFORMANCE_BASE_URL =
    "https://bus.data.tfl.gov.uk/boroughreports/routes";

export type RoutePerformanceDownloadStatus =
    | "downloaded"
    | "skipped_existing"
    | "missing"
    | "invalid_content_type"
    | "error";

export type RoutePerformanceDownloadResult = {
    routeId: string;
    url: string;
    filePath: string;
    status: RoutePerformanceDownloadStatus;
    httpStatus: number | null;
    contentType: string | null;
    message: string | null;
};

export type DownloadRoutePerformancePdfsResult = {
    outputDirectory: string;
    attemptedRoutes: number;
    results: RoutePerformanceDownloadResult[];
};

function sanitizeRouteFileName(routeId: string): string {
    return routeId.replace(/[^A-Za-z0-9_-]/g, "_");
}

function buildRoutePerformanceUrl(routeId: string): string {
    return `${DEFAULT_ROUTE_PERFORMANCE_BASE_URL}/performance-route-${encodeURIComponent(routeId)}.pdf`;
}

export async function downloadRoutePerformancePdfs(options?: {
    routeIds?: string[];
    outputDirectory?: string;
    refresh?: boolean;
}): Promise<DownloadRoutePerformancePdfsResult> {
    const routeIds = options?.routeIds?.length
        ? [...new Set(options.routeIds.map((routeId) => routeId.trim()).filter(Boolean))]
        : await listGtfsRouteShortNames();
    const outputDirectory = path.resolve(
        options?.outputDirectory ?? "./data/raw/routes",
    );
    const refresh = options?.refresh ?? false;

    mkdirSync(outputDirectory, { recursive: true });

    const results: RoutePerformanceDownloadResult[] = [];

    for (const routeId of routeIds) {
        const url = buildRoutePerformanceUrl(routeId);
        const fileName = `performance-route-${sanitizeRouteFileName(routeId)}.pdf`;
        const filePath = path.join(outputDirectory, fileName);

        if (!refresh && existsSync(filePath)) {
            results.push({
                routeId,
                url,
                filePath,
                status: "skipped_existing",
                httpStatus: null,
                contentType: null,
                message: "File already exists locally.",
            });
            continue;
        }

        try {
            const response = await fetch(url);
            const contentType = response.headers.get("content-type");

            if (response.status === 404) {
                results.push({
                    routeId,
                    url,
                    filePath,
                    status: "missing",
                    httpStatus: response.status,
                    contentType,
                    message: "Route-specific PDF was not found.",
                });
                continue;
            }

            if (!response.ok) {
                results.push({
                    routeId,
                    url,
                    filePath,
                    status: "error",
                    httpStatus: response.status,
                    contentType,
                    message: `Unexpected HTTP status ${response.status}.`,
                });
                continue;
            }

            if (!contentType?.toLowerCase().includes("application/pdf")) {
                results.push({
                    routeId,
                    url,
                    filePath,
                    status: "invalid_content_type",
                    httpStatus: response.status,
                    contentType,
                    message: "Response did not look like a PDF.",
                });
                continue;
            }

            const arrayBuffer = await response.arrayBuffer();
            writeFileSync(filePath, Buffer.from(arrayBuffer));

            results.push({
                routeId,
                url,
                filePath,
                status: "downloaded",
                httpStatus: response.status,
                contentType,
                message: null,
            });
        } catch (error) {
            results.push({
                routeId,
                url,
                filePath,
                status: "error",
                httpStatus: null,
                contentType: null,
                message: error instanceof Error ? error.message : "Unknown download failure.",
            });
        }
    }

    return {
        outputDirectory,
        attemptedRoutes: routeIds.length,
        results,
    };
}
