import { Minus, Plus, Trash2 } from "lucide-react";

/** − 1 +, the same everywhere. With onRemove, − becomes a bin at the minimum. */
export default function Stepper({ count, name, onChange, onRemove, min = 1, max = Infinity }) {
  const isLast = count <= min;
  const canRemove = isLast && Boolean(onRemove);

  return (
    <div className="ow-stepper">
      <button
        type="button"
        className={canRemove ? "is-remove" : ""}
        onClick={canRemove ? onRemove : () => onChange(count - 1)}
        disabled={isLast && !onRemove}
        aria-label={canRemove ? `Remove ${name}` : `One less ${name}`}
      >
        {canRemove ? <Trash2 aria-hidden="true" /> : <Minus aria-hidden="true" />}
      </button>
      <span aria-live="polite">
        {/* A new key per number replays its little jump. */}
        <b key={count}>{count}</b>
      </span>
      <button
        type="button"
        onClick={() => onChange(count + 1)}
        disabled={count >= max}
        aria-label={`One more ${name}`}
      >
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
}
