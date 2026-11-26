
import {
  createContext,
  useCallback,
  useContext,
  useState,
} from "react";

import { createPortal } from "react-dom";
import { AnimatePresence } from "framer-motion";
import ToastItem from "./ToastItem";

const ToastContext = createContext(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  const context = useContext(ToastContext);

  if (!context) {
    throw new Error("useToast must be used within ToastProvider");
  }

  return context;
}

export default function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback(
    ({
      title,
      message = "",
      type = "success",
      duration = 4000,
    }) => {
      const id = `${Date.now()}-${Math.random()}`;

      setToasts((prev) => [
        ...prev,
        { id, title, message, type, duration },
      ]);
    },
    []
  );

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}

      {createPortal(
        <div
          className="
            pointer-events-none fixed right-4 top-4 z-99999
            flex w-[calc(100%-2rem)] max-w-sm flex-col gap-3
            sm:right-6 sm:top-6
          "
        >
          <AnimatePresence mode="popLayout">
            {toasts.map((toast) => (
              <ToastItem
                key={toast.id}
                toast={toast}
                onRemove={removeToast}
              />
            ))}
          </AnimatePresence>
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  );
}
