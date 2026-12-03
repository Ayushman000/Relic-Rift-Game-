import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let friendly = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && parsed.error) {
        if (parsed.error.toLowerCase().includes('permission')) {
          friendly =
            'Permission denied while accessing your vault. Please verify your signed-in account and try again.';
        } else if (parsed.error.toLowerCase().includes('quota')) {
          friendly =
            'Daily database quota reached. Your progress is safe; quota resets tomorrow.';
        } else {
          friendly = parsed.error;
        }
      }
    } catch {
      // Plain error string
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error): void {
    if (import.meta.env.DEV) {
      console.error('Relic Rift boundary caught error:', error);
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-[#121318] p-6 text-[#F4EFE6]">
          <div className="w-full max-w-md rounded-xl border border-[#C8A253]/30 bg-[#1A1C24] p-6 shadow-2xl">
            <h1 className="font-display text-2xl font-bold text-[#F4EFE6]">
              Vault Connection Interrupted
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#A3A6B4]">
              {this.state.message}
            </p>
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-[#121318] transition-colors hover:bg-amber-400"
              >
                Reload Game
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="rounded-lg border border-[#C8A253]/30 bg-[#242834] px-4 py-2.5 text-sm font-medium text-[#F4EFE6] transition-colors hover:bg-[#2E3342]"
              >
                Try Recovering
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
