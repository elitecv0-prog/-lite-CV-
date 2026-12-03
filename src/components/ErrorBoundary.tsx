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
    return {
      hasError: true,
      message: error?.message || 'Une erreur inattendue est survenue.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-6">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200/90 p-6 shadow-xl">
            <h2 className="text-lg font-bold text-[#0F172A] font-display">
              Oups, une erreur est survenue
            </h2>
            <p className="mt-2 text-sm text-[#64748B] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 w-full rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200"
            >
              Recharger l’application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
