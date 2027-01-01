import { useCallback } from "react";
import { useNavigate } from "react-router-dom";

/**
 * Leaves this page for the one the person was on before. Someone who came
 * straight here, such as from a link, has none: `onNowhere` decides, or home.
 */
export function useGoBack(onNowhere) {
  const navigate = useNavigate();
  return useCallback(() => {
    // React Router counts our pages in `idx`. An open order counts as one page,
    // however many of its screens are open (see useStepHistory).
    const { idx = 0, usr } = window.history.state || {};
    const pages = 1 + (usr?.orderDepth ?? 0);
    if (idx >= pages) navigate(-pages);
    else if (onNowhere) onNowhere();
    else navigate("/", { replace: true });
  }, [navigate, onNowhere]);
}
