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
  const [reloadKey, setReloadKey] = useState(0);
  const [settledRequestKey, setSettledRequestKey] = useState(null);

  // A changed path, enabled state, or reload key represents a new request.
  // Loading is derived from the request identity, not reset in an effect.
  const requestKey =
    enabled && path
      ? `${path}::${reloadKey}`
      : null;

  useEffect(() => {
    if (!requestKey) {
      return undefined;
    }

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
        if (!cancelled) {
          setSettledRequestKey(requestKey);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [path, requestKey]);

  const reload = useCallback(() => {
    setReloadKey((n) => n + 1);
  }, []);

  const loading =
    requestKey !== null && settledRequestKey !== requestKey;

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
