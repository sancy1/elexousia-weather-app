import { MapPin, Settings, Menu, LocateFixed, Loader2, AlertCircle, CloudSun, LayoutGrid, MessageSquare } from "lucide-react";
import { Notifications } from "./Notifications";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface Props {
  city: string;
  unit: "C" | "F";
  onUnit: (u: "C" | "F") => void;
  onMenu?: () => void;
  user?: any;
  onLocate?: () => void;
  locating?: boolean;
  locationError?: string | null;
  approximate?: boolean;
}

function UnitToggle({ unit, onUnit }: { unit: "C" | "F"; onUnit: (u: "C" | "F") => void }) {
  return (
    <div className="flex items-center bg-secondary border border-border rounded-lg p-0.5">
      {(["C", "F"] as const).map((u) => (
        <button
          key={u}
          onClick={() => onUnit(u)}
          className={`h-7 w-9 text-[12px] font-medium rounded-md transition-all ${
            unit === u
              ? "bg-primary text-primary-foreground shadow-[0_0_12px_-4px_var(--primary)]"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          °{u}
        </button>
      ))}
    </div>
  );
}

export function TopBar({ city, unit, onUnit, onMenu, user, onLocate, locating, locationError, approximate }: Props) {
  return (
    <header className="h-[60px] shrink-0 flex items-center justify-between px-3 sm:px-5 border-b border-border bg-background/80 backdrop-blur-xl sticky top-0 z-20">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button onClick={onMenu} className="md:hidden h-9 w-9 flex items-center justify-center rounded-lg hover:bg-accent shrink-0">
          <Menu className="h-4 w-4" />
        </button>

        {/* Quick menu — brand, live status, location actions in one place.
            Always visible so mobile/tablet users (no sidebar) still get
            company identity, live indicator and location switching. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="h-9 w-9 flex items-center justify-center rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition-colors shrink-0 md:hidden"
              title="Quick menu"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64 bg-background-elevated border-border">
            <DropdownMenuLabel className="flex items-center gap-2.5 p-3 font-normal">
              <div className="h-8 w-8 shrink-0 rounded-lg bg-gradient-to-br from-primary to-primary-glow flex items-center justify-center shadow-[0_0_20px_-5px_var(--primary-glow)]">
                <CloudSun className="h-4 w-4 text-primary-foreground" strokeWidth={2.5} />
              </div>
              <div className="flex flex-col leading-tight min-w-0">
                <span className="text-[13px] font-semibold tracking-tight truncate">Elexousia Weather</span>
                <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground tracking-wider uppercase">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Live
                </span>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <div className="px-2 py-2 space-y-2">
              <div className="flex items-center gap-2 h-9 px-2.5 rounded-lg bg-secondary border border-border min-w-0">
                <MapPin className="h-3.5 w-3.5 text-primary-glow shrink-0" />
                <span className="text-[12px] font-medium truncate flex-1">
                  {approximate ? `≈ ${city}` : city}
                </span>
                {onLocate && (
                  <button
                    onClick={onLocate}
                    disabled={locating}
                    title={approximate ? "Get weather for your exact area" : "Use my location"}
                    className="h-7 w-7 flex items-center justify-center rounded-md hover:bg-accent text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50 shrink-0"
                  >
                    {locating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary-glow" />
                    ) : locationError ? (
                      <AlertCircle className="h-3.5 w-3.5 text-destructive" />
                    ) : (
                      <LocateFixed className="h-3.5 w-3.5 text-primary-glow" />
                    )}
                  </button>
                )}
              </div>
              {locationError && (
                <p className="text-[11px] text-destructive px-1 truncate" title={locationError}>
                  {locationError}
                </p>
              )}
              <div className="flex items-center justify-between px-1 pt-1">
                <span className="text-[11px] text-muted-foreground uppercase tracking-wider">Units</span>
                <UnitToggle unit={unit} onUnit={onUnit} />
              </div>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="md:hidden cursor-pointer"
              onSelect={() => onMenu?.()}
            >
              <MessageSquare className="h-4 w-4" />
              Locations & chat history
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Brand — always visible on every device */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-primary to-primary-glow flex items-center justify-center shadow-[0_0_16px_-6px_var(--primary-glow)] md:hidden">
            <CloudSun className="h-3.5 w-3.5 text-primary-foreground" strokeWidth={2.5} />
          </div>
          <span className="text-[14px] font-semibold tracking-tight whitespace-nowrap md:hidden">Elexousia</span>
          <span className="hidden sm:inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary-glow font-medium tracking-wider uppercase whitespace-nowrap">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Live
          </span>
        </div>

        {onLocate && (
          <button
            onClick={onLocate}
            disabled={locating}
            title={approximate ? "Get weather for your exact area" : "Use my location"}
            className="hidden sm:flex h-9 items-center justify-center gap-1.5 px-2.5 rounded-lg bg-secondary hover:bg-accent border border-border transition-all disabled:opacity-50 shrink-0"
          >
            {locating ? (
              <Loader2 className="h-4 w-4 animate-spin text-primary-glow" />
            ) : locationError ? (
              <AlertCircle className="h-4 w-4 text-destructive" />
            ) : (
              <LocateFixed className="h-4 w-4 text-primary-glow" />
            )}
            {approximate && !locating && (
              <span className="hidden md:inline text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                Exact location
              </span>
            )}
          </button>
        )}
        <button className="ml-1 flex items-center gap-2 h-9 px-3 rounded-lg bg-secondary hover:bg-accent border border-border transition-all group max-w-[110px] sm:max-w-[160px] md:max-w-[220px] shrink-0">
          <MapPin className="h-3.5 w-3.5 text-primary-glow group-hover:scale-110 transition-transform shrink-0" />
          <span className="text-[12px] font-medium truncate">
            {approximate ? `≈ ${city}` : city}
          </span>
        </button>
        {locationError && (
          <span className="hidden lg:inline text-[11px] text-destructive max-w-[180px] truncate" title={locationError}>
            {locationError}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div className="hidden md:block">
          <UnitToggle unit={unit} onUnit={onUnit} />
        </div>
        <Notifications user={user} />
        {/* <button className="h-9 w-9 flex items-center justify-center rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition-colors">   
          <Settings className="h-4 w-4" />
        </button> */}
      </div>
    </header>
  );
}
