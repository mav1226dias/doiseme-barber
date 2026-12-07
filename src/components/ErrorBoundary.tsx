import React, { Component, ErrorInfo, ReactNode } from "react";

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  errorMsg: string;
}

class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMsg: ''
  };

  public static getDerivedStateFromError(error: Error): State {
    // Update state so the next render will show the fallback UI.
    return { hasError: true, errorMsg: error.message };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error:", error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 sm:p-8 bg-zinc-950 text-zinc-100 min-h-screen flex flex-col items-center justify-center">
          <div className="max-w-lg w-full bg-zinc-900 border border-red-500/30 rounded-2xl p-6 space-y-4">
            <h1 className="text-xl font-bold text-red-400">A aplicação encontrou um erro inesperado</h1>
            <p className="font-mono text-xs bg-black/60 border border-white/10 p-3.5 rounded-xl text-zinc-200 break-words">
              {this.state.errorMsg || 'Erro de renderização'}
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="px-4 py-2 bg-[#D4AF37] text-black text-sm font-bold rounded-xl hover:bg-[#e5c24f]"
                onClick={() => window.location.reload()}
              >
                Recarregar Página
              </button>
              <button
                type="button"
                className="px-4 py-2 bg-white/10 text-white text-sm font-semibold rounded-xl hover:bg-white/15"
                onClick={() => {
                  window.location.href = '/';
                }}
              >
                Voltar ao Início
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (this as any).props.children;
  }
}

export default ErrorBoundary;
