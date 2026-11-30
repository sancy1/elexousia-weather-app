/**
 * useAutoDetect Hook
 * Custom hook for auto-detecting location and getting weather
 */

import { useQuery } from "@tanstack/react-query";
import { weatherApi } from "@/lib/weather";
import type { AutoWeatherResponse } from "@/lib/api-types";

export function useAutoDetect(enabled: boolean = true) {
  return useQuery({
    queryKey: ["weather", "auto"],
    queryFn: async () => {
      try {
        const data = await weatherApi.autoDetect();
        return data;
      } catch (error) {
        console.error("Auto-detect failed:", error);
        throw error;
      }
    },
    enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
    retry: 2, // tolerate cold starts / transient proxy failures
  });
}
