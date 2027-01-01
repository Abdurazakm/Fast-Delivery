import { Check } from "lucide-react";

/** Two answers side by side. The chosen one is dark, with a tick. */
export default function Pair({ name, answers }) {
  return (
    <div className="ow-pair" role="group" aria-label={name}>
      {answers.map(({ label, details = [], isChosen, onPick }) => (
        <button
          key={label}
          type="button"
          aria-pressed={isChosen}
          onClick={onPick}
        >
          {isChosen && <Check aria-hidden="true" />}
          <b>{label}</b>
          {details.map((detail) => (
            <small key={detail}>{detail}</small>
          ))}
        </button>
      ))}
    </div>
  );
}
