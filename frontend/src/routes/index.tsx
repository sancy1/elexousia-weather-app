 import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState, useEffect, useCallback, useRef } from "react";
import { ArrowDown, CloudSun, AlertCircle, Check, RefreshCw } from "lucide-react";
import { Sidebar } from "@/components/weather/Sidebar";
import { TopBar } from "@/components/weather/TopBar";
import { HeroCard } from "@/components/weather/HeroCard";
import { ForecastStrip } from "@/components/weather/ForecastStrip";
import { DetailGrid } from "@/components/weather/DetailGrid";
import { WhatToWear } from "@/components/weather/WhatToWear";
import { CompareCities } from "@/components/weather/CompareCities";
import { ChatThread } from "@/components/weather/ChatThread";
import { PromptBar } from "@/components/weather/PromptBar";
import { initialChat, type ChatMessage } from "@/components/weather/data";
import { useLocationResolution } from "@/hooks/useLocationResolution";
import { useWeather } from "@/hooks/useWeather";
import { useForecast } from "@/hooks/useForecast";
import { useWeatherDetail } from "@/hooks/useWeatherDetail";
import { useClothingAdvice } from "@/hooks/useClothingAdvice";
import { useChat } from "@/hooks/useChat";
import { useChatScroll } from "@/hooks/useChatScroll";
import { useAuth } from "@/contexts/AuthContext";
import { optimisticAddConversation, conversationMessagesQueryOptions, chatHistoryApi } from "@/lib/chat-history";
import type { ConversationSummary } from "@/lib/api-types";
import type { Condition } from "@/components/weather/data";

// Note: the 'head' property is removed as it is only for SSR.
export const Route = createFileRoute("/")({
  component: Index,
});

function Index() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [unit, setUnit] = useState<"C" | "F">("C");
  const [activeHistory, setActiveHistory] = useState("1");
  const [selectedDay, setSelectedDay] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>(initialChat);
  const [mobileNav, setMobileNav] = useState(false);
  const {
    city,
    locationStatus,
    coords,
    locationLabel,
    geoLoading,
    geoError,
    handleLocate,
    selectCity,
  } = useLocationResolution();
  const [sessionId, setSessionId] = useState<string>("");
  const guestIdRef = useRef<string>("");

  // Guest identity is STABLE per browser (elexousia_guest_id); each chat
  // gets its own id (elexousia_chat_session_id). The wire session id is
  // "{guestId}:{chatId}" so the backend can list/clear ALL of a guest's
  // conversations (ChatGPT-style history) while keeping each chat's
  // memory isolated. Authenticated users ignore session ids entirely.
  useEffect(() => {
    try {
      const newId = () =>
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      let guestId = window.localStorage.getItem("elexousia_guest_id");
      if (!guestId) {
        guestId = newId();
        window.localStorage.setItem("elexousia_guest_id", guestId);
      }
      guestIdRef.current = guestId;

      let chatId = window.localStorage.getItem("elexousia_chat_session_id");
      if (!chatId) {
        chatId = newId();
        window.localStorage.setItem("elexousia_chat_session_id", chatId);
      } else if (chatId.includes(":")) {
        // Legacy composite value — keep only the chat part
        chatId = chatId.split(":").pop()!;
        window.localStorage.setItem("elexousia_chat_session_id", chatId);
      }
      setSessionId(`${guestId}:${chatId}`);
    } catch {
      // localStorage unavailable — chat still works without memory
      setSessionId("");
    }
  }, []);

  // 1. Client-side Meta Tag Management
  useEffect(() => {
    document.title = "Elexousia Weather — AI Weather Intelligence";
    const metaDesc = document.querySelector('meta[name="description"]');
    const content = "Real-time weather and conversational AI forecasts for any city in the world.";
    
    if (metaDesc) {
      metaDesc.setAttribute("content", content);
    } else {
      const meta = document.createElement('meta');
      meta.name = "description";
      meta.content = content;
      document.head.appendChild(meta);
    }
  }, []);

  // 2. Data Fetching Hooks — gated on resolved location (empty city = no fetch)
  const { data: weatherData, isLoading: weatherLoading, error: weatherError } = useWeather(city, true, coords ?? undefined);
  const today = new Date().toISOString().split('T')[0];
  const { data: detailData, isLoading: detailLoading } = useWeatherDetail(city, today, true, coords ?? undefined);
  const { data: clothingData } = useClothingAdvice(city, true, coords ?? undefined);
  const { data: forecastData } = useForecast(city, !!city, 7, coords ?? undefined);

  // 3. Chat functionality
  const { sendMessage, isStreaming, currentResponse, resolvedCity, clearResolvedCity } = useChat();
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const {
    contentRef: chatContentScrollRef,
    containerRef: chatScrollRef,
    handleScroll: handleChatScroll,
    handleContentScroll: handleChatContentScroll,
    scrollToLatest: scrollChatToLatest,
    showJumpToLatest,
  } = useChatScroll(messages.length, messages[messages.length - 1]?.text ?? "", isStreaming);

  const handleCitySelect = useCallback(
    (next: string) => {
      clearResolvedCity();
      selectCity(next);
    },
    [clearResolvedCity, selectCity]
  );

  // Only react when the chat stream emits a *new* resolved_city. Including `city`
  // in the dependency array caused this effect to re-run after sidebar / saved /
  // search picks and overwrite the user's choice with a stale `resolvedCity`.
  useEffect(() => {
    if (!resolvedCity) return;
    selectCity(resolvedCity);
  }, [resolvedCity, selectCity]);

  const scrollToChat = useCallback(() => {
    // Let React render the loaded messages, then bring the latest exchange into view.
    requestAnimationFrame(() => {
      setTimeout(() => {
        scrollChatToLatest("smooth");
      }, 50);
    });
  }, [scrollChatToLatest]);

  // Load a past conversation into the chat area and continue its session.
  const handleLoadConversation = useCallback(
    async (conv: ConversationSummary) => {
      try {
        // fetchQuery serves cached messages instantly on revisit; only the
        // first open (or after staleTime/invalidation) hits the network.
        const scope = user?.id != null ? `u${user.id}` : "guest";
        const opts = conversationMessagesQueryOptions(
          conv.id,
          conv.session_id || sessionId || undefined,
          scope
        );
        const toMessages = (exchanges: { user_message?: string | null; bot_response?: string | null; city_resolved?: string | null }[]) => {
          const loaded: ChatMessage[] = [];
          exchanges.forEach((ex, i) => {
            if (ex.user_message) {
              loaded.push({ id: `h${i}u`, role: "user", text: ex.user_message, time: "" });
            }
            if (ex.bot_response) {
              loaded.push({ id: `h${i}a`, role: "agent", text: ex.bot_response, time: "" });
            }
          });
          return loaded;
        };

        // Cache-first: if a prefetch (hover/touch) already warmed this
        // conversation, render it synchronously — zero perceived loading.
        const cached = queryClient.getQueryData<{ messages: Parameters<typeof toMessages>[0] }>(opts.queryKey);
        let exchanges: Parameters<typeof toMessages>[0];
        if (cached?.messages?.length) {
          exchanges = cached.messages;
          // Refresh in the background so the cache stays warm; the UI
          // does not wait on it.
          queryClient.fetchQuery(opts).catch(() => {});
        } else {
          exchanges = (await queryClient.fetchQuery(opts)).messages;
        }

        const loaded = toMessages(exchanges);
        setMessages(loaded.length ? loaded : initialChat);
        // Continue the loaded conversation's session so new messages
        // are appended to it rather than the previous session.
        setSessionId(conv.session_id);
        try {
          const chatPart = conv.session_id.includes(":")
            ? conv.session_id.split(":").pop()!
            : conv.session_id;
          window.localStorage.setItem("elexousia_chat_session_id", chatPart);
        } catch { /* ignore */ }
        // Restore the location this conversation was actually about. The
        // last exchange's city_resolved is authoritative (legacy rows may
        // have stored the ambient context city in city_name instead).
        const convCity =
          [...exchanges].reverse().find((e) => e.city_resolved)?.city_resolved ||
          conv.city_name;
        if (convCity) {
          selectCity(convCity);
        }
        clearResolvedCity();
        scrollToChat();
      } catch {
        // Leave current chat untouched on failure
      }
    },
    [sessionId, user?.id, queryClient, clearResolvedCity, selectCity, scrollToChat]
  );

  // Start a fresh conversation with a new chat id (same guest identity,
  // so the old conversation stays in history like ChatGPT).
  const handleNewChat = useCallback(() => {
    const chatId =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const guestId = guestIdRef.current;
    const next = guestId ? `${guestId}:${chatId}` : chatId;
    setSessionId(next);
    try {
      window.localStorage.setItem("elexousia_chat_session_id", chatId);
    } catch { /* ignore */ }
    setMessages(initialChat);
    clearResolvedCity();
    scrollToChat();
  }, [clearResolvedCity, scrollToChat]);

  // If the deleted conversation is the one currently open (or history was
  // cleared), start a fresh chat so the UI never shows a dead session.
  const handleConversationDeleted = useCallback(
    (conv: ConversationSummary) => {
      if (conv.id === -1 || conv.session_id === sessionId) {
        handleNewChat();
      }
    },
    [sessionId, handleNewChat]
  );

  const handleSend = async (text: string) => {
    const id = Date.now().toString();
    scrollChatToLatest("smooth");
    setMessages((m) => [...m, { id, role: "user", text, time: "now" }]);

    // Optimistically surface this session in Chat History the moment the
    // first message is accepted — the backend only creates the conversation
    // row after the response completes, so without this the entry would not
    // appear until a refresh. A negative temp id is replaced by the real row
    // on the post-response invalidation below.
    if (sessionId) {
      optimisticAddConversation(queryClient, sessionId, text, locationLabel || city || null);
    }

    const agentId = Date.now().toString() + "_agent";
    setStreamingMessageId(agentId);
    setMessages((m) => [...m, { id: agentId, role: "agent", text: "", time: "now" }]);
    
    try {
      const finalText = await sendMessage(text, sessionId || undefined, locationLabel || city, unit);
      const displayText = finalText && finalText.trim()
        ? finalText
        : "I'm sorry, I didn't receive a response from the weather agent. Please try asking again — for example, 'What's the weather in London?'";
      setMessages((m) =>
        m.map((msg) =>
          msg.id === agentId ? { ...msg, text: displayText } : msg
        )
      );
      setStreamingMessageId(null);
    } catch (error) {
      console.error("Chat error:", error);
      setMessages((m) =>
        m.map((msg) =>
          msg.id === agentId
            ? { ...msg, text: "Sorry, I encountered an error. Please try again." }
            : msg
        )
      );
      setStreamingMessageId(null);
    } finally {
      // Reconcile optimistic history entry with the real conversation row.
      // Poll the server until the row for THIS session appears (capped at
      // ~6s) before invalidating — otherwise a refetch that races the DB
      // commit wipes the optimistic entry and the history "disappears".
      const sentSession = sessionId;
      const guestToken = sentSession?.split(":")[0];
      const reconcile = async (attempt: number) => {
        try {
          const res = await chatHistoryApi.listConversations(
            user ? undefined : guestToken,
            ""
          );
          const found = sentSession
            ? res.conversations.some((c) => c.session_id === sentSession)
            : true;
          if (found || attempt >= 5) {
            queryClient.invalidateQueries({ queryKey: ["chat", "conversations"] });
          } else {
            setTimeout(() => void reconcile(attempt + 1), 1200);
          }
        } catch {
          queryClient.invalidateQueries({ queryKey: ["chat", "conversations"] });
        }
      };
      void reconcile(0);
      // The open conversation gained a new exchange — drop its cached
      // messages so the next visit reloads fresh history.
      queryClient.invalidateQueries({ queryKey: ["chat", "messages"] });
    }
  };

  useEffect(() => {
    if (streamingMessageId && currentResponse) {
      setMessages((m) =>
        m.map((msg) =>
          msg.id === streamingMessageId ? { ...msg, text: currentResponse } : msg
        )
      );
    }
  }, [currentResponse, streamingMessageId]);

  const mapCondition = (condition: string): Condition => {
    const lower = condition.toLowerCase();
    if (lower.includes("rain") || lower.includes("shower")) return "rainy";
    if (lower.includes("drizzle")) return "drizzle";
    if (lower.includes("cloud") || lower.includes("overcast")) return "cloudy";
    if (lower.includes("partly") || lower.includes("partial")) return "partly";
    if (lower.includes("fog") || lower.includes("mist")) return "fog";
    if (lower.includes("snow")) return "snow";
    if (lower.includes("sun") || lower.includes("clear")) return "sunny";
    return "sunny";
  };

  const isLoading =
    locationStatus === "initializing" || weatherLoading || detailLoading;
  const error = weatherError;
  const weather = weatherData;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute top-0 left-1/4 h-[500px] w-[500px] rounded-full bg-primary/10 blur-[120px]" />
        <div className="absolute bottom-0 right-1/4 h-[400px] w-[400px] rounded-full bg-primary-glow/8 blur-[120px]" />
      </div>

      <Sidebar
        activeId={activeHistory}
        onSelect={setActiveHistory}
        onCitySelect={handleCitySelect}
        mobileOpen={mobileNav}
        onMobileClose={() => setMobileNav(false)}
        currentCity={city}
        sessionId={sessionId || undefined}
        onLoadConversation={handleLoadConversation}
        onNewChat={handleNewChat}
        onConversationDeleted={handleConversationDeleted}
      />

      <main className="flex-1 flex flex-col min-w-0">
        <TopBar
          city={
            locationStatus === "initializing"
              ? "Detecting location…"
              : locationStatus === "needs_manual"
                ? "Choose your location"
                : locationLabel ||
                  (weather ? `${weather.city}, ${weather.country}` : city || "…")
          }
          unit={unit}
          onUnit={setUnit}
          onMenu={() => setMobileNav(true)}
          user={user}
          onLocate={handleLocate}
          locating={geoLoading}
          locationError={geoError}
          approximate={locationStatus === "resolved_approximate"}
        />

        <div
          ref={chatContentScrollRef}
          onScroll={handleChatContentScroll}
          className="flex-1 overflow-y-auto scrollbar-thin"
        >
          <div className="w-full max-w-[1100px] mx-auto px-4 sm:px-6 py-6 space-y-6 transition-all">
            {isLoading ? (
              <div className="flex items-center justify-center py-20">
                <div className="text-center">
                  <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4 animate-pulse">
                    <CloudSun className="h-6 w-6 text-primary" />
                  </div>
                  <p className="text-foreground font-medium">Loading weather data...</p>
                </div>
              </div>
            ) : error ? (
              <div className="flex items-center justify-center py-12 px-4">
                <div className="max-w-md w-full text-center">
                  <div className="rounded-2xl bg-gradient-to-br from-destructive/10 to-destructive/5 border border-destructive/20 p-6 shadow-lg">
                    <div className="h-14 w-14 rounded-full bg-destructive/15 flex items-center justify-center mx-auto mb-4">
                      <AlertCircle className="h-7 w-7 text-destructive" />
                    </div>
                    <h3 className="text-lg font-semibold text-foreground mb-2">Oops! We couldn't load the weather</h3>
                    <p className="text-sm text-muted-foreground mb-4">
                      Something went wrong while fetching data for "{city}".
                    </p>
                    <button
                      onClick={() => window.location.reload()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-all"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Try Again
                    </button>
                  </div>
                </div>
              </div>
            ) : locationStatus === "needs_manual" ? (
              <div className="flex items-center justify-center py-20">
                <div className="text-center max-w-sm">
                  <div className="h-14 w-14 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
                    <CloudSun className="h-7 w-7 text-primary" />
                  </div>
                  <h3 className="text-lg font-semibold text-foreground mb-2">Where are you?</h3>
                  <p className="text-sm text-muted-foreground mb-4">
                    We couldn't detect your location automatically. Search for your city in the sidebar,
                    or tap the location button for precise weather.
                  </p>
                </div>
              </div>
            ) : weather ? (
              <>
                <HeroCard
                  city={weather.city}
                  country={weather.country}
                  time={weather.local_time}
                  temp={weather.temperature_c}
                  feels={weather.feels_like_c}
                  condition={mapCondition(weather.condition)}
                  unit={unit}
                  humidity={weather.humidity_pct}
                  windKph={weather.wind_kph}
                  windDirection={weather.wind_direction}
                  uvIndex={weather.uv_index}
                  visibilityKm={weather.visibility_km}
                />
                <ForecastStrip
                  selected={selectedDay}
                  onSelect={setSelectedDay}
                  unit={unit}
                  data={forecastData}
                  city={city}
                />
                <DetailGrid data={detailData} cloudCoverPct={weather.cloud_cover_pct} />
                <WhatToWear data={clothingData} unit={unit} />
                <CompareCities unit={unit} />
              </>
            ) : null}
            <div>
              <div
                id="chat-thread"
                ref={chatScrollRef}
                onScroll={handleChatScroll}
                role="region"
                aria-label="Chat messages"
                className="max-h-[70vh] overflow-y-auto overscroll-contain scrollbar-thin"
              >
                <ChatThread
                  messages={messages}
                  isTyping={isStreaming}
                  agentName="Elexousia Weather Agent"
                  dataLocation={weatherData?.city || ""}
                />
              </div>
              {showJumpToLatest && (
                <button
                  type="button"
                  onClick={() => scrollChatToLatest("smooth")}
                  className="fixed bottom-28 left-1/2 z-50 inline-flex -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-background/95 px-4 py-2 text-xs font-medium text-foreground shadow-lg backdrop-blur transition-colors hover:bg-accent"
                  aria-label="Jump to latest message"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                  Jump to latest
                </button>
              )}
            </div>
          </div>
        </div>

        <PromptBar onSend={handleSend} isStreaming={isStreaming} currentCity={city} />
      </main>
    </div>
  );
}