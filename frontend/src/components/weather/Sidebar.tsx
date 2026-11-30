import { useEffect, useRef, useState } from "react";
import {
  Plus, Search, MapPin, Briefcase, Home, Plane,
  Trash2, Loader2, MessageSquare,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { LoginButton } from "@/components/auth/LoginButton";
import { UserMenu } from "@/components/auth/UserMenu";
import { weatherApi } from "@/lib/weather";
import { toast } from "sonner";
import { ChatHistoryPanel } from "@/components/weather/ChatHistoryPanel";
import { SidebarHeader } from "@/components/weather/SidebarHeader";
import type { ConversationSummary } from "@/lib/api-types";

interface SavedLocation {
  id: number;
  city_name: string;
  country_code: string;
  label: string;
  latitude: number;
  longitude: number;
  timezone: string;
  display_order: number;
  is_default: boolean;
}

interface SearchHistoryItem {
  id: number;
  user_id: number;
  city_name: string;
  country_code: string;
  searched_at: string;
  temperature: number | null;
  condition: string | null;
}

interface Props {
  activeId: string;
  onSelect: (id: string) => void;
  onCitySelect: (city: string) => void;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
  currentCity?: string;
  sessionId?: string;
  onLoadConversation?: (conv: ConversationSummary) => void;
  onNewChat?: () => void;
  onConversationDeleted?: (conv: ConversationSummary) => void;
}

const formatSearchDate = (dateString: string): string => {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  return date.toLocaleDateString();
};

const labelIcon = (l: string) => {
  if (l === "Home") return Home;
  if (l === "Work") return Briefcase;
  return Plane;
};

const MIN_W = 220;
const MAX_W = 420;
const COLLAPSED_W = 68;

const readStored = <T,>(key: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
};

export function Sidebar({ activeId, onSelect, onCitySelect, mobileOpen, onMobileClose, currentCity, sessionId, onLoadConversation, onNewChat, onConversationDeleted }: Props) {
  const [width, setWidth] = useState(() => readStored("elexousia_sidebar_width", 280));
  const [collapsed, setCollapsed] = useState(() => readStored("elexousia_sidebar_collapsed", false));
  const [sidebarView, setSidebarView] = useState<"main" | "history">("main");
  const [searchQuery, setSearchQuery] = useState("");
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [showAddLocation, setShowAddLocation] = useState(false);
  const [addLocationQuery, setAddLocationQuery] = useState("");
  const [addLocationLabel, setAddLocationLabel] = useState("Home");
  const [isSaving, setIsSaving] = useState(false); 
  const dragging = useRef(false);
  const { user, loading } = useAuth();

  useEffect(() => {
    try {
      window.localStorage.setItem("elexousia_sidebar_width", JSON.stringify(width));
      window.localStorage.setItem("elexousia_sidebar_collapsed", JSON.stringify(collapsed));
    } catch { /* ignore */ }
  }, [width, collapsed]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragging.current) return;
      const w = Math.min(MAX_W, Math.max(MIN_W, e.clientX));
      setWidth(w);
      if (collapsed) setCollapsed(false);
    };
    const onUp = () => {
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [collapsed]);

  useEffect(() => {
    if (user && !loading) {
      fetchSavedLocations();
      fetchSearchHistory();
    }
  }, [user, loading]);

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    dragging.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const sortedSavedLocations = [...savedLocations].sort((a, b) => {
    if (currentCity) {
      const aMatch = a.city_name.toLowerCase() === currentCity.toLowerCase();
      const bMatch = b.city_name.toLowerCase() === currentCity.toLowerCase();
      if (aMatch && !bMatch) return -1;
      if (!aMatch && bMatch) return 1;
    }
    return a.display_order - b.display_order;
  });

  const effectiveWidth = collapsed ? COLLAPSED_W : width;

  const handleCitySelect = (city: string) => {
    onCitySelect(city);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (query) {
      onCitySelect(query);
      addToSearchHistory(query);
      setSearchQuery("");
    }
  };

  const addToSearchHistory = async (city: string) => {
    if (!user) {
      return;
    }
    
    try {
      let temperature: number | undefined;
      let condition: string | undefined;
      try {
        const weatherData = await weatherApi.getCurrentWeather(city);
        temperature = weatherData.temperature_c;
        condition = weatherData.condition;
      } catch (error) {
        // Weather lookup is best-effort; save history without it.
      }
      
      await weatherApi.addSearchHistory({
        city_name: city,
        country_code: "",
        temperature,
        condition
      });
      await fetchSearchHistory();
    } catch (error: any) {
      console.error("Search history: Failed to add to search history:", error);
      console.error("Search history: Error details:", {
        message: error.message,
        detail: error.detail,
        status: error.status,
        stack: error.stack
      });
    }
  };

  const fetchSavedLocations = async () => {
    try {
      setLoadingLocations(true);
      const data = await weatherApi.getSavedLocations();
      setSavedLocations(data.locations);
    } catch (error: any) {
      console.error("Failed to fetch saved locations:", error);
    } finally {
      setLoadingLocations(false);
    }
  };

  const fetchSearchHistory = async () => {
    if (!user) return;
    
    try {
      setLoadingHistory(true);
      const data = await weatherApi.getSearchHistory();
      setSearchHistory(data);
    } catch (error: any) {
      console.error("Failed to fetch search history:", error);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleDeleteLocation = async (locationId: number) => {
    try {
      await weatherApi.deleteLocation(locationId);
      await fetchSavedLocations();
    } catch (error) {
      console.error("Failed to delete location:", error);
    }
  };



  const handleAddLocation = async () => {
    const city = addLocationQuery.trim();
    if (!city) {
      toast.error("Please enter a city name");
      return;
    }

    if (!user) {
      toast.error("Please log in to save locations");
      return;
    }

    try {
      setIsSaving(true); // Start loading
      
      await weatherApi.saveLocation({
        city_name: city,
        country_code: "",
        label: addLocationLabel,
      });
      
      await fetchSavedLocations();
      setAddLocationQuery("");
      setShowAddLocation(false);
      toast.success("Location saved successfully!");
    } catch (error: any) {
      console.error("Saved location: Failed to save location:", error);
      toast.error("Failed to save location. Please try again.");
    } finally {
      setIsSaving(false); // Stop loading regardless of success or failure
    }
  };



  const handleDeleteSearchHistory = async (id: number) => {
    try {
      await weatherApi.deleteSearchHistory(id);
      await fetchSearchHistory();
    } catch (error) {
      console.error("Failed to delete search history item:", error);
    }
  };

  const handleClearSearchHistory = async () => {
    try {
      await weatherApi.clearSearchHistory();
      await fetchSearchHistory();
    } catch (error) {
      console.error("Failed to clear search history:", error);
    }
  };

  const content = (showLabels: boolean) => (
    <>
      {sidebarView === "history" ? (
        <ChatHistoryPanel
          onBack={() => setSidebarView("main")}
          onSelectConversation={(conv) => {
            // Keep the history panel open — only Back returns to main.
            onLoadConversation?.(conv);
          }}
          onNewChat={() => {
            onNewChat?.();
          }}
          onConversationDeleted={(conv) => {
            onConversationDeleted?.(conv);
          }}
          sessionId={sessionId}
          activeSessionId={sessionId}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((c) => !c)}
          onMobileClose={onMobileClose}
          showLabels={showLabels}
        />
      ) : (
      <>
      <SidebarHeader
        showLabels={showLabels}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        onMobileClose={onMobileClose}
      />

      {showLabels && (
        <button
          onClick={() => setShowAddLocation(!showAddLocation)}
          className="mx-3 mt-3 flex items-center justify-center gap-2 h-10 rounded-lg bg-primary/10 hover:bg-primary/20 border border-primary/40 text-primary text-sm font-medium transition-all hover:shadow-[0_0_20px_-8px_var(--primary)] group"
          title="Add location"
        >
          <Plus className="h-4 w-4 transition-transform group-hover:rotate-90" />
          Add location
        </button>
      )}

      {showLabels && (
        <button
          onClick={() => setSidebarView("history")}
          className="mx-3 mt-2 flex items-center justify-center gap-2 h-10 rounded-lg bg-secondary/60 hover:bg-secondary border border-border text-foreground text-sm font-medium transition-all"
          title="Chat history"
        >
          <MessageSquare className="h-4 w-4 text-primary-glow" />
          Chat History
        </button>
      )}

      {!showLabels && (
        <div className="mx-2 mt-3 flex flex-col items-center gap-2">
          <button
            onClick={() => setSidebarView("history")}
            className="h-10 w-10 flex items-center justify-center rounded-lg bg-secondary/60 hover:bg-secondary border border-border text-foreground transition-all"
            title="Chat history"
          >
            <MessageSquare className="h-4 w-4 text-primary-glow" />
          </button>
          <button
            onClick={() => { setCollapsed(false); setShowAddLocation(true); }}
            className="h-10 w-10 flex items-center justify-center rounded-lg bg-primary/10 hover:bg-primary/20 border border-primary/40 text-primary transition-all"
            title="Add location"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      )}

      {showLabels && showAddLocation && (
        <div className="mx-3 mt-3 space-y-2 p-3 rounded-lg bg-accent/30 border border-primary/30 backdrop-blur-sm">
          <input
            type="text"
            value={addLocationQuery}
            onChange={(e) => setAddLocationQuery(e.target.value)}
            placeholder="Search cities..."
            className="w-full h-9 px-3 rounded-lg bg-black/40 text-white placeholder:text-gray-400 border border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-transparent transition-all"
          />
          <select
            value={addLocationLabel}
            onChange={(e) => setAddLocationLabel(e.target.value)}
            className="w-full h-9 px-3 rounded-lg bg-black/40 text-white border border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-transparent transition-all cursor-pointer"
          >
            <option value="Home" className="text-white bg-gray-800">Home</option>
            <option value="Work" className="text-white bg-gray-800">Work</option>
            <option value="Travel" className="text-white bg-gray-800">Travel</option>
          </select>

          <button
            onClick={handleAddLocation}
            disabled={isSaving}
            className="w-full h-9 rounded-lg bg-gradient-to-r from-primary to-primary-glow hover:from-primary/90 hover:to-primary-glow/90 text-primary-foreground text-xs font-medium transition-all shadow-[0_0_15px_-5px_var(--primary)] flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                Saving...
              </>
            ) : (
              "Save location"
            )}
          </button>

        </div>
      )}
      

      {showLabels && (
        <form onSubmit={handleSearch} className="mx-3 mt-3 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search cities..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-black/40 text-white placeholder:text-gray-400 border border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-transparent transition-all"
          />
        </form>
      )}

      <div className="flex-1 overflow-y-auto scrollbar-thin px-2 mt-4 pb-4">
        {showLabels && (
          <div className="px-2 mb-2 flex items-center justify-between">
            <span className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Search History
            </span>
            <button
              onClick={handleClearSearchHistory}
              className="text-[10px] text-muted-foreground hover:text-foreground transition-colors"
              title="Clear all"
            >
              Clear
            </button>
          </div>
        )}
        <div className="space-y-1">
          {loadingHistory ? (
            <div className="px-3 py-2 text-xs text-muted-foreground">Loading...</div>
          ) : searchHistory.length === 0 ? (
            <div className="px-3 py-2 text-xs text-muted-foreground">No search history</div>
          ) : (
            searchHistory.map((item) => {
              const active = item.id.toString() === activeId;
              if (!showLabels) {
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelect(item.id.toString());
                      handleCitySelect(item.city_name);
                    }}
                    title={item.city_name}
                    className={`w-full flex justify-center py-2 rounded-lg transition-all group ${
                      active ? "bg-accent/80" : "hover:bg-accent/40"
                    }`}
                  >
                    <div className="h-7 w-7 rounded-md bg-secondary flex items-center justify-center text-[10px] font-semibold text-white">
                      {item.city_name.slice(0, 2).toUpperCase()}
                    </div>
                  </button>
                );
              }
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onSelect(item.id.toString());
                    handleCitySelect(item.city_name);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect(item.id.toString());
                      handleCitySelect(item.city_name);
                    }
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-1.5 rounded-lg transition-all group relative cursor-pointer ${
                    active ? "bg-accent/80 shadow-[inset_0_0_0_1px_var(--border)]" : "hover:bg-accent/40"
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-0.5 rounded-r bg-primary-glow" />
                  )}
                  <div className="flex-1 text-left min-w-0">
                    <div className="text-[13px] font-medium truncate text-white">{item.city_name}</div>
                    <div className="text-[11px] text-gray-400 mt-0.5 truncate">
                      {formatSearchDate(item.searched_at)}
                      {item.temperature && item.condition && (
                        <span className="ml-2">· {item.temperature}°C · {item.condition}</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSearchHistory(item.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-accent rounded transition-all"
                    title="Remove"
                  >
                    <Trash2 className="h-3 w-3 text-gray-400 hover:text-red-400" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className={`mt-6 mb-2 px-2 ${showLabels ? "" : "hidden"}`}>
          <span className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
            Saved Locations
          </span>
        </div>
        <div className={`space-y-1 ${showLabels ? "" : "mt-4"}`}>
          {loadingLocations ? (
            <div className="px-3 py-2 text-xs text-muted-foreground">Loading...</div>
          ) : savedLocations.length === 0 ? (
            <div className="px-3 py-2 text-xs text-muted-foreground">No saved locations</div>
          ) : (
            savedLocations.map((loc) => {
              const Icon = labelIcon(loc.label);
              if (!showLabels) {
                return (
                  <button
                    key={loc.id}
                    onClick={() => handleCitySelect(loc.city_name)}
                    title={loc.city_name}
                    className="w-full flex justify-center py-2 rounded-lg hover:bg-accent/40 transition-all group"
                  >
                    <div className="h-7 w-7 rounded-md bg-secondary flex items-center justify-center">
                      <Icon className="h-3.5 w-3.5 text-gray-300" />
                    </div>
                  </button>
                );
              }
              return (
                <div
                  key={loc.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleCitySelect(loc.city_name)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleCitySelect(loc.city_name);
                    }
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-accent/40 transition-all group cursor-pointer"
                >
                  <div className="h-7 w-7 rounded-md bg-secondary flex items-center justify-center">
                    <Icon className="h-3.5 w-3.5 text-gray-300" />
                  </div>
                  <div className="flex-1 text-left min-w-0">
                    <div className="text-[13px] font-medium truncate text-white">{loc.city_name}</div>
                    <div className="text-[10px] text-gray-400 truncate">{loc.label}</div>
                  </div>
                  <MapPin className="h-3 w-3 text-gray-500" />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteLocation(loc.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-accent rounded transition-all"
                    title="Remove"
                  >
                    <Trash2 className="h-3 w-3 text-gray-400 hover:text-red-400" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="border-t border-border p-3 shrink-0">
        {!loading && user ? (
          <div className={`flex items-center gap-3 ${showLabels ? "" : "justify-center"}`}>
            <div className="h-8 w-8 rounded-full bg-gradient-to-br from-primary-glow to-primary flex items-center justify-center text-[11px] font-semibold shrink-0 overflow-hidden">
              {user.avatar_url ? (
                <img src={user.avatar_url} alt={user.name} className="h-full w-full object-cover" />
              ) : (
                <span className="text-white">{user.initials}</span>
              )}
            </div>
            {showLabels && (
              <>
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-medium truncate text-white">{user.name}</div>
                  <div className="text-[10px] text-gray-400">{user.email}</div>
                </div>
                <UserMenu />
              </>
            )}
          </div>
        ) : !loading && !user ? (
          <div className={showLabels ? "" : "flex justify-center"}>
            <LoginButton compact={!showLabels} />
          </div>
        ) : null}
      </div>
      </>
      )}
    </>
  );

  return (
    <>
      <aside
        className="hidden md:flex relative shrink-0 flex-col border-r border-border bg-background-elevated/40 backdrop-blur-xl transition-[width] duration-200"
        style={{ width: effectiveWidth }}
      >
        {content(!collapsed)}
        <div
          onPointerDown={startDrag}
          onDoubleClick={() => setWidth(280)}
          className="absolute top-0 right-0 h-full w-2 cursor-col-resize group z-30 touch-none"
          title="Drag to resize"
        >
          <div className="absolute inset-y-0 right-0 w-px bg-border group-hover:bg-primary-glow transition-colors" />
          <div className="absolute top-1/2 -translate-y-1/2 right-[-3px] h-10 w-1.5 rounded-full bg-primary/0 group-hover:bg-primary/40 transition-colors" />
        </div>
      </aside>

      {mobileOpen && (
      <div className="md:hidden fixed inset-0 z-50 flex animate-fade-in">
        {/* Darker backdrop to focus attention on the sidebar */}
        <div
          onClick={onMobileClose}
          className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        />
        
        {/* 95% opacity ensures the background content is hidden enough to read sidebar text */}
        <aside className="relative w-[280px] max-w-[80vw] flex flex-col border-r border-border bg-background/95 backdrop-blur-xl animate-slide-up shadow-2xl">
          {content(true)}
        </aside>
      </div>
    )}

    </>
  );
}
