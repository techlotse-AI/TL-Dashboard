import { Component, ReactNode } from 'react';

interface Props {
  name: string;
  children: ReactNode;
}
interface State { failed: boolean; }

/** Retry interval — data that crashed a widget is usually fixed by the next fetch. */
const RETRY_MS = 60_000;

/**
 * Error boundary for a single widget. One widget hitting bad data (an odd
 * calendar entry, a malformed feed) shows a small placeholder and retries,
 * instead of taking down the whole wall display — and the settings panel with it.
 */
export default class WidgetBoundary extends Component<Props, State> {
  state: State = { failed: false };
  private retry: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error(`[${this.props.name}] widget crashed:`, error);
    if (this.retry) clearTimeout(this.retry);
    this.retry = setTimeout(() => this.setState({ failed: false }), RETRY_MS);
  }

  componentWillUnmount() {
    if (this.retry) clearTimeout(this.retry);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="panel p-4 h-full flex items-center justify-center text-center">
          <div className="text-sm text-white/40">
            <p className="font-medium text-white/60">{this.props.name} unavailable</p>
            <p className="text-xs mt-1">Retrying shortly…</p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
