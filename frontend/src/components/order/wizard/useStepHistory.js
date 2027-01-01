import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

const getBrowserUrl = () => window.location.pathname + window.location.search;

/**
 * How many screens deep the browser is right now. Asked from the browser itself
 * (React Router keeps our state in `usr`), because on a slow phone
 * useLocation() can still give the place we just left.
 */
const getBrowserDepth = () => window.history.state?.usr?.orderDepth ?? 0;
/** A place we have not opened yet, such as after a tap on the Order tab. */
const isNewPlace = () => window.history.state?.usr?.orderDepth === undefined;

/** The screens that were open here before a refresh or a visit elsewhere. */
function readOpenSteps(url) {
  if (isNewPlace() || getBrowserUrl() !== url) return [];
  try {
    const steps = JSON.parse(sessionStorage.getItem(`order_steps:${url}`));
    return Array.isArray(steps) ? steps.slice(0, getBrowserDepth() + 1) : [];
  } catch {
    return [];
  }
}

/**
 * Holds the open screens as a list (food, then choices, and so on) and gives
 * each one a browser history entry. The phone's Back button then goes back one
 * screen instead of leaving the order. `home` is what the Order tab opens, and
 * `getFirstSteps` gets the screens that were open here before, if any.
 *
 * Call the third thing it returns when the order is sent. The next page takes a
 * moment to show. Someone who presses Back in that moment starts at `home`, and
 * what was passed is called, instead of finding the sent order still open.
 */
export function useStepHistory(getFirstSteps, url, home) {
  const location = useLocation();
  const navigate = useNavigate();
  const [steps, setSteps] = useState(() => getFirstSteps(readOpenSteps(url)));
  // How deep the browser should be, once any "go back" has finished.
  const depthRef = useRef(steps.length - 1);
  const goingBackRef = useRef(false);
  const startedRef = useRef(false);
  const onBackRef = useRef(null);

  /** Brings the browser to the screen that is open. */
  const moveBrowser = useCallback(() => {
    const to = depthRef.current;
    const from = getBrowserDepth();
    for (let depth = from + 1; depth <= to; depth++) {
      navigate(url, { state: { orderDepth: depth } });
    }
    if (to < from) {
      goingBackRef.current = true;
      navigate(to - from);
    }
  }, [navigate, url]);

  /** Opens the screen the browser is on. */
  const followBrowser = useCallback(() => {
    if (getBrowserUrl() !== url) return; // On the way to another page.
    if (isNewPlace()) {
      // The Order tab took the place of the open screen. Close them all.
      const above = depthRef.current;
      depthRef.current = 0;
      setSteps(home);
      if (above > 0) {
        goingBackRef.current = true;
        navigate(-above);
      } else {
        navigate(url, { replace: true, state: { orderDepth: 0 } });
      }
      return;
    }
    const depth = getBrowserDepth();
    if (depth < depthRef.current) {
      // The person pressed Back: close the screens above.
      depthRef.current = depth;
      setSteps((current) => current.slice(0, depth + 1));
    } else if (depth > depthRef.current) {
      // Came back to an old entry whose screens are no longer open.
      navigate(url, { replace: true, state: { orderDepth: depthRef.current } });
    }
  }, [navigate, url, home]);

  const showSteps = useCallback(
    (next) => {
      depthRef.current = next.length - 1;
      setSteps(next);
      // Going back takes a moment. If it is still running, onPopState below
      // catches up when it is done.
      if (!goingBackRef.current) moveBrowser();
    },
    [moveBrowser],
  );

  const finishSteps = useCallback((onBack) => {
    onBackRef.current = onBack;
  }, []);

  // Has to run before the effects below, which expect the browser to be in step.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    // Drop ?food= from the address, so a refresh does not add the food again.
    if (getBrowserUrl() !== url || isNewPlace()) {
      navigate(url, { replace: true, state: { orderDepth: 0 } });
    }
    moveBrowser();
  }, [moveBrowser, navigate, url]);

  useEffect(() => {
    try {
      sessionStorage.setItem(`order_steps:${url}`, JSON.stringify(steps));
    } catch {
      // Without it, a refresh opens the food list.
    }
  }, [steps, url]);

  useEffect(() => {
    const onPopState = () => {
      const startOver = onBackRef.current;
      onBackRef.current = null;
      if (startOver) {
        startOver();
        showSteps(home);
      } else if (goingBackRef.current) {
        goingBackRef.current = false;
        moveBrowser();
      } else {
        followBrowser();
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [followBrowser, moveBrowser, showSteps, home]);

  // The Order tab changes the location without a popstate.
  useEffect(() => {
    if (!goingBackRef.current) followBrowser();
  }, [followBrowser, location]);

  // Each screen starts at the top. Left alone, the browser would scroll to
  // where an earlier screen was.
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  return [steps, showSteps, finishSteps];
}
