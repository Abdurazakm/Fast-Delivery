import { useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Bell, Check, CircleAlert, X } from "lucide-react";

const ICONS = { success: Check, error: CircleAlert };

function Toast({ message, type = "success", onClick, onClose, duration = 3000 }) {
  useEffect(() => {
    const timer = setTimeout(() => {
      onClose();
    }, duration);

    return () => clearTimeout(timer);
  }, [duration, onClose]);

  const Icon = ICONS[type] || Bell;
  const words = (
    <>
      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span className="flex-1 min-w-0 text-left font-semibold leading-snug break-words">
        {message}
      </span>
    </>
  );

  return (
    <AnimatePresence>
      <motion.div
        role="status"
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -20 }}
        transition={{ duration: 0.25 }}
        className={`fixed top-4 left-4 right-4 sm:left-auto sm:max-w-md z-50 flex items-center gap-2 pl-4 pr-1.5 py-1.5 rounded-small shadow-card text-white ${
          type === "error" ? "bg-bad" : "bg-ink"
        }`}
      >
        {onClick ? (
          <button
            type="button"
            onClick={onClick}
            className="flex flex-1 min-w-0 items-center gap-3 min-h-11"
          >
            {words}
            <b className="underline underline-offset-4">See</b>
          </button>
        ) : (
          <span className="flex flex-1 min-w-0 items-center gap-3">{words}</span>
        )}
        <button
          type="button"
          onClick={onClose}
          className="grid place-items-center w-11 h-11 shrink-0 rounded-full"
          aria-label="Close message"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </motion.div>
    </AnimatePresence>
  );
}

export default Toast;
