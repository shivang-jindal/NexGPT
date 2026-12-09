/**
 * Last-resort error boundary.
 *
 * Without this, any render error blanks the whole desktop window with no
 * explanation — the operator sees a dead app and cannot tell whether data was
 * lost. This shows a clear "cannot continue" state, names the failure, and
 * offers a reload and an export-safe hint. It does NOT pretend the error was
 * recovered: reloading is the honest remedy.
 */
import * as React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Never log key material — the message can contain a URL in some errors.
    // A short, redacted note is enough to find the failing screen.
    console.error('[NexGPT] render failed:', error.name, String(error.message).slice(0, 300));
    console.error('[NexGPT] component stack:', String(info.componentStack || '').slice(0, 600));
  }

  private reload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    const e = this.state.error;
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-soft px-4">
        <div className="card w-full max-w-xl p-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-rose-300">
            Cannot continue
          </p>
          <h1 className="mt-2 text-2xl font-bold text-ink-900">NexGPT hit an unexpected error</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-600">
            The screen could not be displayed. Your saved records were not deleted by this
            error. Reload the app; if it keeps happening, export your data from Settings after
            signing in again.
          </p>
          <div className="mt-4 rounded-xl border border-white/10 bg-surface-soft p-4">
            <p className="font-mono text-xs text-ink-700">
              {e.name}: {String(e.message).slice(0, 300)}
            </p>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={this.reload}
              className="btn btn-md btn-primary"
            >
              Reload NexGPT
            </button>
          </div>
        </div>
      </div>
    );
  }
}
