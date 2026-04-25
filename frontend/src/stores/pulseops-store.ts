import { create } from "zustand";
import type { DecisionResponse, VehiclePosition } from "@/lib/api";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
};

type PulseOpsState = {
  decision: DecisionResponse | null;
  setDecision: (d: DecisionResponse | null) => void;
  decisionLoading: boolean;
  setDecisionLoading: (loading: boolean) => void;
  decisionError: string | null;
  setDecisionError: (error: string | null) => void;
  routeVehicles: VehiclePosition[];
  setRouteVehicles: (vehicles: VehiclePosition[]) => void;
  routeVehiclesLoading: boolean;
  setRouteVehiclesLoading: (loading: boolean) => void;
  routeVehiclesError: string | null;
  setRouteVehiclesError: (error: string | null) => void;
  selectedRoute: string;
  setSelectedRoute: (r: string) => void;
  chatMessages: ChatMessage[];
  addChatMessage: (msg: Omit<ChatMessage, "id" | "timestamp">) => void;
  copilotOpen: boolean;
  setCopilotOpen: (open: boolean) => void;
  dataLoaded: boolean;
  setDataLoaded: (loaded: boolean) => void;
};

export const usePulseOpsStore = create<PulseOpsState>((set) => ({
  decision: null,
  setDecision: (d) => set({ decision: d, dataLoaded: Boolean(d) }),
  decisionLoading: false,
  setDecisionLoading: (loading) => set({ decisionLoading: loading }),
  decisionError: null,
  setDecisionError: (error) => set({ decisionError: error }),
  routeVehicles: [],
  setRouteVehicles: (vehicles) => set({ routeVehicles: vehicles }),
  routeVehiclesLoading: false,
  setRouteVehiclesLoading: (loading) => set({ routeVehiclesLoading: loading }),
  routeVehiclesError: null,
  setRouteVehiclesError: (error) => set({ routeVehiclesError: error }),
  selectedRoute: "55",
  setSelectedRoute: (r) => set({ selectedRoute: r }),
  chatMessages: [],
  addChatMessage: (msg) =>
    set((state) => ({
      chatMessages: [
        ...state.chatMessages,
        { ...msg, id: crypto.randomUUID(), timestamp: Date.now() },
      ],
    })),
  copilotOpen: true,
  setCopilotOpen: (open) => set({ copilotOpen: open }),
  dataLoaded: false,
  setDataLoaded: (loaded) => set({ dataLoaded: loaded }),
}));
