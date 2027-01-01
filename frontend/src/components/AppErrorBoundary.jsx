import { Component } from "react";

// Without this, one rendering error anywhere removes the whole app and leaves a
// blank screen, which looks like a crash in the installed app. Styles are inline
// so the message is readable even if the stylesheet did not load.
const buttonStyle = {
  display: "inline-block",
  margin: "0 6px",
  padding: "12px 20px",
  border: 0,
  borderRadius: 16,
  font: "inherit",
  fontWeight: 700,
  textDecoration: "none",
  cursor: "pointer",
};

export default class AppErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <div
        role="alert"
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          textAlign: "center",
          fontFamily: "system-ui, sans-serif",
          color: "#2b1408",
          background: "#faf5ee",
        }}
      >
        <h1 style={{ fontSize: 20, fontWeight: 800, margin: "0 0 8px" }}>
          Something went wrong
        </h1>
        <p style={{ margin: "0 0 20px", color: "#725b4a", maxWidth: 320 }}>
          This page stopped working. Reload it, or go back to the home page.
        </p>
        <div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ ...buttonStyle, background: "#e17100", color: "#fff" }}
          >
            Reload
          </button>
          <a href="/" style={{ ...buttonStyle, background: "#ffefd6", color: "#2b1408" }}>
            Home page
          </a>
        </div>
      </div>
    );
  }
}
