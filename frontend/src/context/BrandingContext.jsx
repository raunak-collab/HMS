import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

import { AuthContext } from "./AuthContext.jsx";
import { api } from "../lib/api.js";
import { applyHotelTheme } from "../lib/theme.js";

const BrandingContext = createContext(null);

const DEFAULT_PRIMARY = "#358D8C";
const DEFAULT_ACCENT = "#50AAA7";

const THEME_STORAGE_KEY = "hms_theme_mode";

function getSavedThemeMode() {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

export function BrandingProvider({ children }) {
  const { user } = useContext(AuthContext);

  const [branding, setBranding] = useState(null);
  const [brandingLoading, setBrandingLoading] = useState(false);

  const [loadedForUser, setLoadedForUser] = useState(null);

  const [themeMode, setThemeModeState] = useState(getSavedThemeMode);

  const brandingReady = !user || loadedForUser === user;

  // Fetch branding for the currently authenticated hotel.
  useEffect(() => {
    let cancelled = false;

    if (!user) {
      setBranding(null);
      setBrandingLoading(false);
      setLoadedForUser(null);
      return;
    }

    async function loadBranding() {
      setBrandingLoading(true);

      try {
        const { data } = await api.get("/hotel/branding");

        if (!cancelled) {
          setBranding(data);
          setLoadedForUser(user);
        }
      } catch (error) {
        console.error("Could not load hotel branding:", error);

        if (!cancelled) {
          setBranding(null);
          setLoadedForUser(user);
        }
      } finally {
        if (!cancelled) {
          setBrandingLoading(false);
        }
      }
    }

    loadBranding();

    return () => {
      cancelled = true;
    };
  }, [user]);

  // Update branding globally after a successful save.
  function updateBranding(updatedBranding) {
    setBranding(updatedBranding);
  }

  // Change and persist Light / Dark mode.
  function setThemeMode(nextMode) {
    const normalizedMode = nextMode === "dark" ? "dark" : "light";

    setThemeModeState(normalizedMode);

    try {
      localStorage.setItem(THEME_STORAGE_KEY, normalizedMode);
    } catch (error) {
      console.warn("Could not save HMS theme preference:", error);
    }
  }

  function toggleTheme() {
    setThemeMode(themeMode === "dark" ? "light" : "dark");
  }

  // Generate and apply the current hotel's complete theme.
  useLayoutEffect(() => {
    const root = document.documentElement;

    const canApplyHotelBranding = user && loadedForUser === user;

    const primary = canApplyHotelBranding
      ? branding?.primary_color || DEFAULT_PRIMARY
      : DEFAULT_PRIMARY;

    const accent = canApplyHotelBranding
      ? branding?.accent_color || DEFAULT_ACCENT
      : DEFAULT_ACCENT;

    applyHotelTheme(root, primary, accent, themeMode);
  }, [user, branding, loadedForUser, themeMode]);

  const value = useMemo(
    () => ({
      branding,
      brandingLoading,
      updateBranding,
      themeMode,
      setThemeMode,
      toggleTheme,
    }),
    [branding, brandingLoading, themeMode]
  );

  return (
    <BrandingContext.Provider value={value}>
      {user && !brandingReady ? (
        <div
          className="flex min-h-screen items-center justify-center bg-(--app-bg)"
          role="status"
          aria-live="polite"
        >
          <div className="flex flex-col items-center gap-3">
            <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-(--border) border-t-brand-600 motion-reduce:animate-none" />

            <p className="text-sm font-medium text-(--text-secondary)">
              Loading your hotel workspace...
            </p>
          </div>
        </div>
      ) : (
        children
      )}
    </BrandingContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useBranding() {
  const context = useContext(BrandingContext);

  if (!context) {
    throw new Error(
      "useBranding must be used inside BrandingProvider."
    );
  }

  return context;
}