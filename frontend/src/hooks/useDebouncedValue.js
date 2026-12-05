/**
 * A value that follows `value` only after it has stopped changing for `delay` ms.
 *
 * Instant search: the input updates on every keystroke, but the request is
 * built from the debounced value, so typing "priya" sends one request when the
 * typing pauses - not five, one per letter.
 */
import { useEffect, useState } from "react";

export function useDebouncedValue(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}
