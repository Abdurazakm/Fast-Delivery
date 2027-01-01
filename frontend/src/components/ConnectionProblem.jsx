import { WifiOff } from "lucide-react";

/** Shown when we can't reach the server to load an account that is still signed in. */
export default function ConnectionProblem({ onRetry }) {
  return (
    <div className="ui-page items-center justify-center p-4">
      <div role="alert" className="ui-card w-full max-w-sm p-6 text-center">
        <WifiOff
          className="w-16 h-16 p-4 mx-auto rounded-full bg-soft"
          aria-hidden="true"
        />
        <h1 className="ui-title mt-4">Can't connect right now</h1>
        <p className="mt-2 mb-5 text-muted">Check your internet.</p>
        <button type="button" onClick={onRetry} className="ui-main-button">
          Try again
        </button>
      </div>
    </div>
  );
}
