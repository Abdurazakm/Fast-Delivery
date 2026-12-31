import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

const getBrowserUrl = () => window.location.pathname + window.location.search;

/**
 * How many screens deep the browser is right now. Asked from the browser itself
 * (React Router keeps our state in `usr`), because on a slow phone
 * useLocation() can still give the place we just left.
 */
const getBrowserDepth = () => window.history.state?.usr?.orderDepth ?? 0;

/**
 * Holds the open screens as a list (food, then choices, and so on) and gives
 * each one a browser history entry. The phone's Back button then goes back one
 * screen instead of leaving the order.
 */
export function useStepHistory(getFirstSteps, url) {
  const location = useLocation();
  const navigate = useNavigate();
  const [steps, setSteps] = useState(getFirstSteps);
  // How deep the browser should be, once any "go back" has finished.
  const depthRef = useRef(steps.length - 1);
  const goingBackRef = useRef(false);
  const startedRef = useRef(false);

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
    const depth = getBrowserDepth();
    if (depth < depthRef.current) {
      // The person pressed Back (or the Order tab): close the screens above.
      depthRef.current = depth;
      setSteps((current) => current.slice(0, depth + 1));
    } else if (depth > depthRef.current) {
      // Came back to an old entry whose screens are no longer open.
      navigate(url, { replace: true, state: { orderDepth: depthRef.current } });
    }
  }, [navigate, url]);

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

  // Has to run before the effects below, which expect the browser to be in step.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    // Drop ?food= from the address, so a refresh does not add the food again.
    // A refresh also closes the screens, but the browser remembers the depth.
    if (getBrowserUrl() !== url || getBrowserDepth() > 0) {
      navigate(url, { replace: true, state: { orderDepth: 0 } });
    }
    moveBrowser();
  }, [moveBrowser, navigate, url]);

  useEffect(() => {
    const onPopState = () => {
      if (goingBackRef.current) {
        goingBackRef.current = false;
        moveBrowser();
      } else {
        followBrowser();
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [followBrowser, moveBrowser]);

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

  return [steps, showSteps];
}
