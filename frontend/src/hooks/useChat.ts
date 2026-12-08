/**
 * useChat Hook
 * Custom hook for AI chat with SSE streaming
 */

import { useState, useCallback, useRef } from "react";
import { weatherApi } from "@/lib/weather";

export interface ChatEvent {
  type: "start" | "token" | "done" | "error" | "resolved_city" | "refusal";
  content?: string;
  detail?: string;
  session_id?: string | null;
  city?: string;
  message?: string;
  reason?: "off_topic" | "prompt_injection";
}

// Convert backend errors into friendly user-facing messages
function formatErrorMessage(errorDetail: string): string {
  const detail = errorDetail.toLowerCase();
  
  // Handle tool call validation errors (e.g., days as string instead of int)
  if (detail.includes("tool call validation failed") || detail.includes("parameters for tool")) {
    return "There was a technical issue processing your request. Please try asking differently, such as 'Show me the 3-day forecast for London'.";
  }
  
  // Handle city resolution errors
  if (detail.includes("cannot resolve") || detail.includes("city") && detail.includes("not found")) {
    return "I couldn't find that city. Please try a different city name or include the country.";
  }
  
  // Handle weather data fetch errors
  if (detail.includes("failed to fetch weather") || detail.includes("weather data")) {
    return "I'm having trouble fetching weather data. Please try again in a moment.";
  }
  
  // Handle rate limiting or API errors
  if (detail.includes("rate") || detail.includes("quota") || detail.includes("too many")) {
    return "The service is temporarily busy. Please wait a moment and try again.";
  }
  
  // Generic error fallback
  return "Something went wrong with your request. Please try again.";
}

// Remove tool-specific tags and code fences that may appear in tool outputs
function sanitizeText(s: string): string {
  if (!s) return s;
  let out = s;
  // Remove tags like <|python_tag|>
  out = out.replace(/<\|[^|>]+?\|>/g, "");
  // Remove fenced code block markers like ```python
  out = out.replace(/```[a-zA-Z0-9_-]*\n?/g, "");
  // Remove any remaining triple backticks
  out = out.replace(/```/g, "");
  out = out.replace(/[\u200B-\u200F\u2060\uFEFF]/g, "");
  out = out.replace(/\uFFFD/g, " ");
  // Normalize unicode spaces (narrow no-break U+202F, no-break U+00A0) to regular spaces
  out = out.replace(/[  ]/g, " ");
  // Do NOT trim — streamed tokens rely on their own whitespace
  return out;
}

export function useChat() {
  const [isStreaming, setIsStreaming] = useState(false);
  const [resolvedCity, setResolvedCity] = useState<string | null>(null);
  const [currentResponse, setCurrentResponse] = useState("");
  const abortControllerRef = useRef<AbortController | null>(null);
  const responseRef = useRef("");

  const sendMessage = useCallback(
    async (message: string, sessionId?: string, cityContext?: string, unit: string = "C") => {
      // Cancel any ongoing request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      setIsStreaming(true);
      setCurrentResponse("");
      responseRef.current = "";
      abortControllerRef.current = new AbortController();

      try {
        const stream = await weatherApi.chatStream(
          message,
          sessionId,
          cityContext,
          unit,
          abortControllerRef.current?.signal
        );

        const reader = stream.getReader();
        const decoder = new TextDecoder();

        // SSE events are delimited by a blank line ("\n\n") and can be split
        // across arbitrary chunk boundaries — carry the incomplete tail over.
        let buffer = "";

        const handleEvent = (raw: string) => {
          const line = raw.trim();
          if (!line.startsWith("data: ")) return;
          try {
            const event: ChatEvent = JSON.parse(line.slice(6));

            if (event.type === "resolved_city" && event.city) {
              setResolvedCity(event.city);
            } else if (event.type === "token" && event.content) {
              const sanitized = sanitizeText(event.content || "");
              responseRef.current += sanitized;
              setCurrentResponse(responseRef.current);
            } else if (event.type === "refusal" && event.message) {
              responseRef.current = sanitizeText(event.message);
              setCurrentResponse(responseRef.current);
            } else if (event.type === "done") {
              setIsStreaming(false);
            } else if (event.type === "error") {
              console.error("Chat error:", event.detail);
              const friendlyMessage = formatErrorMessage(sanitizeText(event.detail || "Unknown error"));
              responseRef.current += `\n\n${friendlyMessage}`;
              setCurrentResponse(responseRef.current);
              setIsStreaming(false);
            }
          } catch (e) {
            console.error("Failed to parse chat event:", e);
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split("\n\n");
          // Last element may be an incomplete event — keep it for next chunk
          buffer = events.pop() ?? "";

          for (const raw of events) {
            handleEvent(raw);
          }
        }

        buffer += decoder.decode();

        // Flush any trailing event that arrived without a final blank line
        if (buffer.trim()) {
          handleEvent(buffer);
        }
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          console.error("Chat streaming error:", error);
          const fallback = "Sorry, I encountered an error. Please try again.";
          responseRef.current = fallback;
          setCurrentResponse(fallback);
        }
      } finally {
        setIsStreaming(false);
        abortControllerRef.current = null;
      }

      return responseRef.current;
    },
    []
  );

  const stopChat = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsStreaming(false);
    }
  }, []);

  const clearResolvedCity = useCallback(() => {
    setResolvedCity(null);
  }, []);

  return {
    resolvedCity,
    clearResolvedCity,
    sendMessage,
    stopChat,
    isStreaming,
    currentResponse,
  };
}
