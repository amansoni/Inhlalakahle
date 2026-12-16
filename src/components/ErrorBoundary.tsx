import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Unexpected application error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-xl mx-auto p-4 font-sans text-neutral-950">
          <div className="border-2 border-red-800 bg-red-50 p-4">
            <h2 className="font-bold text-base mb-2">Application Notice</h2>
            <p className="text-sm mb-3 break-words">{this.state.message}</p>
            <button
              type="button"
              className="border border-neutral-900 bg-neutral-100 px-3 py-2 text-sm font-semibold"
              onClick={() => this.setState({ hasError: false, message: '' })}
            >
              Return to Offline Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
