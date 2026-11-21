/**
 * Loading data from the API, with the three states every screen needs.
 *
 * §26 asks every module to show loading, empty, and error states. Without a
 * shared hook, ten screens each invent their own - and the one that forgets
 * the error case shows an empty table when the server is down, which is the
 * worst possible lie to tell a receptionist.
 *
 * Returns { data, loading, error, reload }.
 */
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../lib/api.js";

export function useResource(path, { enabled = true, initial = null } = {}) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(enabled);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!enabled || !path) {
      return undefined;
    }

    /**
     * `cancelled` guards every setState.
     *
     * Navigate away while a request is in the air and the response still
     * arrives - updating state on a component that no longer exists. React's
     * cleanup flips this flag so the late response is ignored.
     *
     * No state is set in the effect BODY either: every setState lives in a
     * promise callback, which runs later. React 19 warns about synchronous
     * setState in an effect because it forces a second render before the
     * browser has painted the first.
     */
    let cancelled = false;

    api
      .get(path)
      .then((res) => {
        if (cancelled) return;
        setData(res.data);
        setError("");
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [path, enabled, reloadKey]);

  /** Call after a mutation, so the screen reflects what the server now holds. */
  const reload = useCallback(() => {
    setLoading(true);
    setReloadKey((n) => n + 1);
  }, []);

  return { data, loading, error, reload, setData };
}

/**
 * Running a mutation: POST/PUT/PATCH/DELETE with busy state and the server's
 * own error message.
 *
 * Deliberately returns the error rather than throwing. Every form needs to
 * show what the server said - "Room is already booked for the selected dates"
 * is the whole point of the backend work, and a thrown exception buries it in
 * the console.
 */
export function useMutation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = useCallback(async (request) => {
    setBusy(true);
    setError("");
    try {
      const res = await request(api);
      return { ok: true, data: res?.data };
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      // `details` carries structured data the UI can act on - the duplicate
      // guest candidates, for instance.
      return { ok: false, message, details: err.response?.data?.details };
    } finally {
      setBusy(false);
    }
  }, []);

  return { run, busy, error, setError };
}
