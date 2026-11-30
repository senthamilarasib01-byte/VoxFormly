import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      if (friendly.includes('Missing or insufficient permissions')) {
        friendly =
          'Your session could not verify database permissions. Please sign out and sign in again with a verified Google account.';
      }
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#FAF9FF] p-6">
          <div className="max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm space-y-4">
            <AlertCircle className="mx-auto h-8 w-8 text-red-600" />
            <h1 className="font-display text-lg font-bold text-indigo-950">
              Something went wrong
            </h1>
            <p className="text-sm text-slate-600 break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Reload VoxFormly
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
