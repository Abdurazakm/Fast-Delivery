import { WifiOff } from "lucide-react";

/** Shown when we can't reach the server to load an account that is still signed in. */
export default function ConnectionProblem({ onRetry }) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
      <div
        role="alert"
        className="bg-white rounded-3xl border border-gray-200 shadow-sm p-6 max-w-sm w-full text-center space-y-3"
      >
        <WifiOff className="w-10 h-10 mx-auto text-amber-700" aria-hidden="true" />
        <h1 className="text-lg font-bold text-gray-950">Can't connect right now</h1>
        <p className="text-sm text-gray-700">
          You're still signed in. We'll keep trying, or you can check your
          internet and try again.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="min-h-11 px-5 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-sm font-semibold"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
