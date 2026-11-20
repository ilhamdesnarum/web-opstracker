import React from 'react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("React Crash Error:", error, errorInfo);
  }

  componentDidMount() {
    if (window.lucide) window.lucide.createIcons();
  }

  componentDidUpdate() {
    if (window.lucide) window.lucide.createIcons();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-full items-center justify-center bg-slate-50 p-6">
          <div className="bg-white p-8 rounded-xl shadow-xl border border-rose-100 max-w-lg text-center animate-modal duration-300">
            <div className="text-rose-500 mb-4 flex justify-center">
              <i data-lucide="alert-triangle" style={{ width: 48, height: 48 }}></i>
            </div>
            <h1 className="text-xl font-bold text-slate-800 mb-2">Terjadi Kesalahan Render</h1>
            <p className="text-sm text-slate-600 mb-4">Aplikasi tidak bisa menampilkan data.</p>
            <div className="text-xs text-rose-500 bg-rose-50 p-3 rounded-lg text-left overflow-auto max-h-32 mb-6 font-mono border border-rose-200">
              {this.state.error?.toString()}
            </div>
            <button
              onClick={() => window.location.reload()}
              className="bg-blue-600 text-white px-6 py-2 rounded-lg font-bold shadow hover:bg-blue-700 transition-colors"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;

