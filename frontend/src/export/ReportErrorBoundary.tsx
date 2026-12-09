import { Component, type ReactNode } from "react";

export class ReportErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    window.__REPORT_READY__ = false;
    window.__REPORT_ERROR__ ??= "Report rendering failed.";
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
