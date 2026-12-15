import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { TRANSLATIONS } from '../../i18n/translations';

interface ErrorBoundaryState {
  hasError: boolean;
  errorId: string | null;
}

function resolveLang(): 'fa' | 'en' {
  try {
    const saved = window.localStorage.getItem('kinetix.lang') || window.localStorage.getItem('kinetix_lang');
    if (saved === 'en' || saved === 'fa') return saved;
    return document.documentElement.lang === 'en' ? 'en' : 'fa';
  } catch {
    return 'fa';
  }
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorId: null };
  }

  static getDerivedStateFromError(_error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorId: null,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Report to backend cleanly; never expose raw stack traces in UI to end users
    fetch('/api/errors/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conditionType: 'frontend.react_boundary',
        severity: 'high',
        module: 'frontend',
        endpoint: window.location?.pathname || '/',
        message: error?.message || 'React ErrorBoundary triggered',
        stack: `${error?.stack || ''}\n${info?.componentStack || ''}`.slice(0, 1800),
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.errorId) {
          this.setState({ errorId: String(json.errorId) });
        }
      })
      .catch(() => {
        /* non-fatal telemetry failure */
      });
  }

  render() {
    if (this.state.hasError) {
      const lang = resolveLang();
      const strings = TRANSLATIONS[lang];
      const dir = lang === 'fa' ? 'rtl' : 'ltr';
      return (
        <div
          dir={dir}
          className="h-screen w-screen bg-[#202329] text-[#D5DAE2] flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full bg-[#292E36] border border-[#353C46] rounded-xl p-6 space-y-4 shadow-xl">
            <div className="flex items-center gap-2.5 text-[#CF7A83] font-semibold text-sm">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{strings.errBoundaryTitle}</span>
            </div>
            <p className="text-xs text-[#9DA5B4] leading-relaxed">
              {strings.errBoundarySubtitle}
            </p>
            {this.state.errorId && (
              <div className="text-[11px] bg-[#202329] px-3 py-2 rounded border border-[#353C46] flex items-center justify-between">
                <span className="text-[#9099A6]">{strings.errReferenceLabel}</span>
                <code className="font-mono text-[#89A2CE] tabular-nums">{this.state.errorId}</code>
              </div>
            )}
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => this.setState({ hasError: false, errorId: null })}
                className="px-4 py-2 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white text-xs font-semibold flex items-center gap-2"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{strings.errRetryBtn}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
