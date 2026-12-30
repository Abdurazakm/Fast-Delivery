import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * Holds the open screens as a list (food, then choices, and so on) and gives
 * each one a browser history entry. The phone's Back button then goes back one
 * screen instead of leaving the order.
 */
export function useStepHistory(getFirstSteps, url) {
  const location = useLocation();
  const navigate = useNavigate();
  const [steps, setSteps] = useState(getFirstSteps);
  // How deep the browser history should be, once any "go back" has finished.
  const depthRef = useRef(0);
  const goingBackRef = useRef(false);
  const seenLocationRef = useRef(null);
  const startedRef = useRef(false);

  const moveHistory = useCallback(
    (from) => {
      const to = depthRef.current;
      if (to > from) {
        navigate(url, { state: { orderDepth: to } });
      } else if (to < from) {
        goingBackRef.current = true;
        navigate(to - from);
      }
    },
    [navigate, url],
  );

  const showSteps = useCallback(
    (next) => {
      const from = depthRef.current;
      depthRef.current = next.length - 1;
      setSteps(next);
      // Going back takes a moment. If it is still running, the effect below
      // catches up when it is done.
      if (!goingBackRef.current) moveHistory(from);
    },
    [moveHistory],
  );

  useEffect(() => {
    // Compare the object, not its key: after a very quick Back, the first
    // location we hear about can be the one we were already on.
    if (seenLocationRef.current === location) return;
    // The browser may already be further along than this render.
    const browserKey = window.history.state?.key;
    if (browserKey && browserKey !== location.key) return;
    seenLocationRef.current = location;

    const depth = location.state?.orderDepth ?? 0;
    if (goingBackRef.current) {
      goingBackRef.current = false;
      moveHistory(depth);
    } else if (depth < depthRef.current) {
      // The person pressed Back (or the Order tab): close the screens above.
      depthRef.current = depth;
      setSteps((current) => current.slice(0, depth + 1));
    } else if (depth > depthRef.current) {
      // Came back to an old entry whose screens are no longer open.
      navigate(url, {
        replace: true,
        state: { orderDepth: depthRef.current },
      });
    }
  }, [location, moveHistory, navigate, url]);

  // Each screen starts at the top. Left alone, the browser would scroll to
  // where an earlier screen was.
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    // Drop ?food= from the address, so a refresh does not add the food again.
    if (`${location.pathname}${location.search}` !== url) {
      navigate(url, { replace: true, state: { orderDepth: 0 } });
    }
    if (steps.length > 1) {
      depthRef.current = steps.length - 1;
      moveHistory(0);
    }
  }, [location, moveHistory, navigate, steps, url]);

  return [steps, showSteps];
}
