/**
 * useForecast Hook
 * Custom hook for fetching weather forecast data
 */

import { useQuery } from "@tanstack/react-query";
import { weatherApi, type Coords } from "@/lib/weather";
import type { ForecastResponse } from "@/lib/api-types";

export function useForecast(city: string, enabled: boolean = true, days: number = 7, coords?: Coords) {
  return useQuery({
    queryKey: ["weather", "forecast", city, days, coords?.lat, coords?.lon],
    queryFn: async () => {
      try {
        const data = await weatherApi.getForecast(city, days, coords);
        return data;
      } catch (error) {
        console.error(`Failed to fetch forecast for ${city}:`, error);
        throw error;
      }
    },
    enabled: enabled && (!!city || !!coords),
    staleTime: 10 * 60 * 1000, // 10 minutes
    gcTime: 30 * 60 * 1000, // 30 minutes
    retry: 1,
  });
}
