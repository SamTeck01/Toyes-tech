import { Component, type ReactNode } from "react";

/** If a screen crashes, show a friendly message with Reload instead of a blank page. */
export default class ErrorBoundary extends Component<{ children: ReactNode; where?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(`[${this.props.where ?? "app"}]`, error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="max-w-sm rounded-3xl border border-line bg-white p-6 text-center shadow-sm">
          <p className="font-display text-xl font-extrabold">Something went wrong</p>
          <p className="mt-2 text-sm text-ink/70">This screen hit a problem. Your sales are safe. Reload to continue.</p>
          <button onClick={() => window.location.reload()} className="mt-5 w-full rounded-xl bg-primary py-3 font-bold text-white">Reload</button>
        </div>
      </div>
    );
  }
}
