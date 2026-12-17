import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }

  componentDidCatch(error: unknown) {
    console.error('[LuminaTeX ErrorBoundary]', error);
  }

  handleRecover = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-full w-full p-6 text-center bg-slate-950/80 text-slate-200">
          <div className="max-w-sm rounded-xl border border-white/10 bg-[#0b101d] p-5 space-y-3 shadow-2xl">
            <AlertTriangle className="w-6 h-6 text-amber-400 mx-auto" />
            <h3 className="text-sm font-semibold text-white">
              {this.props.fallbackTitle || '渲染出现临时异常'}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed break-words">
              {this.state.errorMessage || '请点击下方按钮恢复预览显示。'}
            </p>
            <button
              type="button"
              onClick={this.handleRecover}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer"
              style={{ backgroundColor: 'var(--accent, #4f7df3)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>立即恢复视图</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
