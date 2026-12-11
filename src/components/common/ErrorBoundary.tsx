import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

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
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[Kinetix ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen bg-[#202329] text-[#D5DAE2] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#292E36] border border-[#353C46] rounded-xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-2.5 text-[#CF7A83] font-semibold text-sm">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>Studio Interface Recovered From Error</span>
            </div>
            <p className="text-xs text-[#9DA5B4] leading-relaxed font-mono break-words bg-[#202329] p-3 rounded border border-[#353C46]">
              {this.state.message}
            </p>
            <button
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white text-xs font-semibold flex items-center gap-2"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry View</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
