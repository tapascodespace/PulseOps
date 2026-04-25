import { config } from "../config";
import { ExternalApiError, fetchJson } from "./http";

type TomTomIncidentDetailsResponse = {
    incidents?: Array<{
        geometry?: {
            type?: string;
            coordinates?: unknown;
        };
        properties?: {
            id?: string;
            iconCategory?: number;
            magnitudeOfDelay?: number;
            events?: Array<{
                description?: string;
                code?: number;
                iconCategory?: number;
            }>;
            startTime?: string;
            endTime?: string;
            from?: string;
            to?: string;
            length?: number;
            delay?: number;
            roadNumbers?: string[];
            timeValidity?: string;
            probabilityOfOccurrence?: string;
            numberOfReports?: number;
            lastReportTime?: string;
        };
    }>;
};

export type TomTomIncident = {
    id: string | null;
    iconCategory: number | null;
    magnitudeOfDelay: number | null;
    description: string | null;
    delaySeconds: number | null;
    roadNumbers: string[];
    from: string | null;
    to: string | null;
    startTime: string | null;
    endTime: string | null;
    lastReportTime: string | null;
};

const INCIDENT_FIELDS =
    "{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description,code,iconCategory},startTime,endTime,from,to,length,delay,roadNumbers,timeValidity,probabilityOfOccurrence,numberOfReports,lastReportTime}}}";

export const tomtomIncidentsClient = {
    configured(): boolean {
        return Boolean(config.tomtomApiKey);
    },

    async getIncidents(bbox: [number, number, number, number]): Promise<TomTomIncident[]> {
        if (!config.tomtomApiKey) {
            throw new ExternalApiError(503, "TomTom API key is not configured");
        }

        const response = await fetchJson<TomTomIncidentDetailsResponse>({
            baseUrl: config.tomtomBaseUrl,
            path: "/traffic/services/5/incidentDetails",
            query: {
                key: config.tomtomApiKey,
                bbox: bbox.join(","),
                fields: INCIDENT_FIELDS,
                language: "en-GB",
                timeValidityFilter: "present",
            },
            providerName: "TomTom",
        });

        return (response.incidents ?? []).map((incident) => ({
            id: incident.properties?.id ?? null,
            iconCategory:
                typeof incident.properties?.iconCategory === "number"
                    ? incident.properties.iconCategory
                    : null,
            magnitudeOfDelay:
                typeof incident.properties?.magnitudeOfDelay === "number"
                    ? incident.properties.magnitudeOfDelay
                    : null,
            description: incident.properties?.events?.[0]?.description ?? null,
            delaySeconds:
                typeof incident.properties?.delay === "number"
                    ? incident.properties.delay
                    : null,
            roadNumbers: incident.properties?.roadNumbers ?? [],
            from: incident.properties?.from ?? null,
            to: incident.properties?.to ?? null,
            startTime: incident.properties?.startTime ?? null,
            endTime: incident.properties?.endTime ?? null,
            lastReportTime: incident.properties?.lastReportTime ?? null,
        }));
    },
};
