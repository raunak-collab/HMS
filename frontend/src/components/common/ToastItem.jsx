
import { useEffect } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Info,
  X,
} from "lucide-react";

const toastStyles = {
  success: {
    icon: CheckCircle2,
    iconColor: "text-emerald-600",
    iconBg: "bg-emerald-50",
  },
  error: {
    icon: XCircle,
    iconColor: "text-red-600",
    iconBg: "bg-red-50",
  },
  warning: {
    icon: AlertTriangle,
    iconColor: "text-amber-600",
    iconBg: "bg-amber-50",
  },
  info: {
    icon: Info,
    iconColor: "text-blue-600",
    iconBg: "bg-blue-50",
  },
};

export default function ToastItem({ toast, onRemove }) {
  const style = toastStyles[toast.type] || toastStyles.info;
  const Icon = style.icon;

  useEffect(() => {
    const timer = setTimeout(() => {
      onRemove(toast.id);
    }, toast.duration || 4000);

    return () => clearTimeout(timer);
  }, [toast.id, toast.duration, onRemove]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 30, scale: 0.96 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: 20, scale: 0.96 }}
      transition={{ duration: 0.2 }}
      role={toast.type === "error" ? "alert" : "status"}
      className="
        pointer-events-auto flex w-full max-w-sm items-start gap-3
        rounded-2xl border border-(--border)
        bg-(--surface) p-4
        shadow-xl shadow-black/10
      "
    >
      <div
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${style.iconBg} ${style.iconColor}`}
      >
        <Icon size={21} />
      </div>

      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-sm font-bold text-(--text-primary)">
          {toast.title}
        </p>

        {toast.message && (
          <p className="mt-1 text-xs leading-relaxed text-(--text-secondary)">
            {toast.message}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={() => onRemove(toast.id)}
        aria-label="Close notification"
        className="
          rounded-lg p-1 text-(--text-secondary)
          transition-colors hover:bg-(--border)
        "
      >
        <X size={16} />
      </button>
    </motion.div>
  );
}
