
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

const BrandingContext = createContext(null);

const DEFAULT_PRIMARY = "#358D8C";
const DEFAULT_ACCENT = "#50AAA7";

export function BrandingProvider({ children }) {
  const { user } = useContext(AuthContext);

  const [branding, setBranding] = useState(null);
  const [brandingLoading, setBrandingLoading] = useState(false);

  // Tracks which authenticated user has finished loading branding.
  const [loadedForUser, setLoadedForUser] = useState(null);

  const brandingReady = !user || loadedForUser === user;

  // Fetch branding for the currently authenticated hotel.
  useEffect(() => {
    let cancelled = false;

    if (!user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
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

  // Apply CSS variables before the browser paints the updated screen.
  useLayoutEffect(() => {
    const root = document.documentElement;

    // Never show another hotel's branding while new branding is loading.
    const canApplyHotelBranding = user && loadedForUser === user;

    const primary = canApplyHotelBranding
      ? branding?.primary_color || DEFAULT_PRIMARY
      : DEFAULT_PRIMARY;

    const accent = canApplyHotelBranding
      ? branding?.accent_color || DEFAULT_ACCENT
      : DEFAULT_ACCENT;

    root.style.setProperty("--hotel-primary", primary);
    root.style.setProperty("--hotel-accent", accent);

    root.style.setProperty(
      "--focus-ring",
      `color-mix(in srgb, ${primary} 25%, transparent)`
    );
  }, [user, branding, loadedForUser]);

  const value = useMemo(
    () => ({
      branding,
      brandingLoading,
      updateBranding,
    }),
    [branding, brandingLoading]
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
