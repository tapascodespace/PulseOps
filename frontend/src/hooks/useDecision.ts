"use client";

import { useEffect } from "react";
import { fetchRouteDecision, fetchVehicles } from "@/lib/api";
import { usePulseOpsStore } from "@/stores/pulseops-store";

export function useDecision() {
  const selectedRoute = usePulseOpsStore((s) => s.selectedRoute);
  const setDecision = usePulseOpsStore((s) => s.setDecision);
  const setDecisionLoading = usePulseOpsStore((s) => s.setDecisionLoading);
  const setDecisionError = usePulseOpsStore((s) => s.setDecisionError);
  const setRouteVehicles = usePulseOpsStore((s) => s.setRouteVehicles);
  const setRouteVehiclesLoading = usePulseOpsStore(
    (s) => s.setRouteVehiclesLoading
  );
  const setRouteVehiclesError = usePulseOpsStore((s) => s.setRouteVehiclesError);

  useEffect(() => {
    let cancelled = false;

    setDecisionLoading(true);
    setDecisionError(null);
    setRouteVehiclesLoading(true);
    setRouteVehiclesError(null);

    fetchRouteDecision(selectedRoute)
      .then((data) => {
        if (!cancelled) {
          setDecision(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDecision(null);
          setDecisionError(
            err instanceof Error ? err.message : "Failed to fetch route decision"
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDecisionLoading(false);
        }
      });

    fetchVehicles(selectedRoute)
      .then((data) => {
        if (!cancelled) {
          setRouteVehicles(data.vehicles);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRouteVehicles([]);
          setRouteVehiclesError(
            err instanceof Error ? err.message : "Failed to fetch route vehicles"
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRouteVehiclesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    selectedRoute,
    setDecision,
    setDecisionError,
    setDecisionLoading,
    setRouteVehicles,
    setRouteVehiclesError,
    setRouteVehiclesLoading,
  ]);

  return usePulseOpsStore.getState().decision;
}
