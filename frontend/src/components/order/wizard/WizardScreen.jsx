import { AlertCircle, ArrowLeft, X } from "lucide-react";

/** The frame every order screen shares: back, one question, one main button. */
export default function WizardScreen({
  title,
  onBack,
  message,
  onCloseMessage,
  bar,
  children,
}) {
  const messageBox = message && (
    <div className="ow-message" role="alert">
      <AlertCircle aria-hidden="true" />
      <span>{message}</span>
      <button type="button" onClick={onCloseMessage} aria-label="Close message">
        <X aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <section className="ow-screen">
      <header className="ow-top">
        {onBack && (
          <button
            type="button"
            className="ow-back"
            onClick={onBack}
            aria-label="Back"
          >
            <ArrowLeft aria-hidden="true" />
          </button>
        )}
        <h1 tabIndex={-1}>{title}</h1>
      </header>

      {!bar && messageBox}
      {children}
      {/* The message is beside the button, where it is always in view. */}
      {bar && (
        <div className="ow-bar">
          {messageBox}
          {bar}
        </div>
      )}
    </section>
  );
}
