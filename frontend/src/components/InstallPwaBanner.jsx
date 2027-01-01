import { useState, useEffect } from "react";
import { PlusSquare, Share2, X } from "lucide-react";
import Logo from "./Logo";

const DISMISS_KEY = "pwa_install_dismissed_until";
const DISMISS_DAYS = 7;

export default function InstallPwaBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);

  useEffect(() => {
    // Check if running in standalone mode (already installed)
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;

    if (isStandalone) return;

    // Check if dismissed recently
    const dismissedUntil = localStorage.getItem(DISMISS_KEY);
    if (dismissedUntil && Number(dismissedUntil) > Date.now()) {
      return;
    }

    // Detect iOS Safari
    const ua = window.navigator.userAgent.toLowerCase();
    const isIosDevice = /iphone|ipad|ipod/.test(ua);
    const isSafari =
      ua.includes("safari") && !ua.includes("chrome") && !ua.includes("crios");

    if (isIosDevice && isSafari) {
      setIsIos(true);
      setShowPrompt(true);
      return;
    }

    // Android / Desktop / Chrome / Edge install prompt listener
    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowPrompt(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
    };
  }, []);

  const handleInstallClick = async () => {
    if (isIos) {
      setShowIosGuide(true);
      return;
    }

    if (!deferredPrompt) return;

    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setShowPrompt(false);
    }
    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    const expireTime = Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000;
    localStorage.setItem(DISMISS_KEY, String(expireTime));
    setShowPrompt(false);
    setShowIosGuide(false);
  };

  if (!showPrompt) return null;

  return (
    <div className="pwa-install-banner ui-card fixed bottom-20 left-4 right-4 sm:bottom-4 sm:left-auto sm:right-6 sm:w-96 z-40 p-3">
      <div className="flex items-center gap-3">
        <Logo />
        <b className="flex-1">Install the app</b>
        {!showIosGuide && (
          <button type="button" onClick={handleInstallClick} className="ui-button">
            {isIos ? "Show how" : "Install"}
          </button>
        )}
        <button
          type="button"
          onClick={handleDismiss}
          className="grid place-items-center w-11 h-11 rounded-full"
          aria-label="Close"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {showIosGuide && (
        <ol className="mt-3 pt-3 border-t border-line space-y-2">
          <li>
            1. Tap <Share2 className="w-4 h-4 inline" aria-hidden="true" />{" "}
            <b>Share</b>
          </li>
          <li>
            2. Tap <PlusSquare className="w-4 h-4 inline" aria-hidden="true" />{" "}
            <b>Add to Home Screen</b>
          </li>
        </ol>
      )}
    </div>
  );
}
