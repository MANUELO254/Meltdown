import { Component, type ReactNode } from "react";

/** Without this, any render error unmounts the whole app and leaves a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main style={{ maxWidth: 640, paddingTop: 80 }}>
        <h1 className="serif" style={{ fontSize: 36, margin: "0 0 12px" }}>Something melted that shouldn’t have.</h1>
        <div className="err" style={{ fontFamily: "var(--mono)", fontSize: 14 }}>{error.message}</div>
        <button className="ghost" style={{ marginTop: 16 }} onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </main>
    );
  }
}
