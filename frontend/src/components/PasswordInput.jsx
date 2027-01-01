import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/** A password field that can show what is typed. */
export default function PasswordInput({ label, ...input }) {
  const id = useId();
  const [isShown, setIsShown] = useState(false);
  const Icon = isShown ? EyeOff : Eye;

  return (
    <div className="ui-field">
      <label htmlFor={id}>{label}</label>
      <span className="relative block">
        <input
          {...input}
          id={id}
          type={isShown ? "text" : "password"}
          className="ui-input pr-13"
        />
        <button
          type="button"
          onClick={() => setIsShown(!isShown)}
          className="absolute right-1 top-1/2 -translate-y-1/2 grid place-items-center w-11 h-11 rounded-full text-muted"
          aria-label={isShown ? "Hide password" : "Show password"}
        >
          <Icon className="w-5 h-5" aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
