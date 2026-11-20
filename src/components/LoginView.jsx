import React, { useState } from 'react';
import { supabase } from '../supabaseClient';
import Icon from './Icon';

export default function LoginView({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const cleanUsername = username.trim();

    try {
      const { data, error: dbError } = await supabase
        .from('users')
        .select('*')
        .eq('username', cleanUsername)
        .eq('password', password)
        .single();

      if (dbError || !data) {
        throw new Error('Username atau password salah!');
      }

      if (data.status === 'inactive') {
        throw new Error('Akun Anda dinonaktifkan. Silakan hubungi Administrator.');
      }

      onLogin(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center p-4 bg-slate-50 font-sans relative overflow-y-auto">
      {/* Background Soft Glow */}
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 sm:w-[500px] h-96 sm:h-[500px] bg-blue-100/40 rounded-full blur-3xl pointer-events-none -z-0" />

      <div className="max-w-[420px] w-full bg-white rounded-3xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8 relative z-10 my-auto">
        {/* Logo Brand Header (splash_white_header.png) */}
        <div className="flex justify-center mb-2 sm:mb-2.5">
          <img
            src="/splash_white_header.png"
            alt="OpsTracker"
            className="h-11 sm:h-12 w-auto max-w-[240px] sm:max-w-[260px] object-contain select-none drop-shadow-2xs"
            onError={(e) => {
              e.target.style.display = 'none';
              if (e.target.nextSibling) e.target.nextSibling.style.display = 'flex';
            }}
          />
          <div className="h-10 px-4 rounded-xl bg-blue-600 hidden items-center justify-center text-white font-bold gap-2">
            <Icon name="activity" size={20} />
            <span>OpsTracker</span>
          </div>
        </div>

        {/* Subtitle Brand */}
        <p className="text-xs text-slate-500 text-center font-normal">
          Starlite by Desnarum Jaya Akasha
        </p>

        {/* Badge / Pill Divisi Operasional */}
        <div className="flex justify-center mt-2.5 mb-6">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200/80 shadow-2xs">
            <Icon name="shield" size={13} className="text-slate-500" />
            <span>Divisi Operasional</span>
          </span>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="mb-5 p-3 bg-rose-50 border border-rose-200 text-rose-600 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 animate-fade">
            <Icon name="alert-circle" size={16} className="shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {/* Form Login */}
        <form onSubmit={handleLogin} className="space-y-4">
          {/* Username */}
          <div>
            <label className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5">
              Username
            </label>
            <div className="relative flex items-center">
              <div className="absolute left-3.5 flex items-center pointer-events-none text-slate-400">
                <Icon name="user" size={17} />
              </div>
              <input
                type="text"
                value={username}
                onChange={e => setUsername(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 sm:py-3 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 transition-all text-slate-800 placeholder:text-slate-400"
                placeholder="Masukkan username"
                required
              />
            </div>
          </div>

          {/* Password */}
          <div>
            <label className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5">
              Password
            </label>
            <div className="relative flex items-center">
              <div className="absolute left-3.5 flex items-center pointer-events-none text-slate-400">
                <Icon name="lock" size={17} />
              </div>
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full pl-10 pr-11 py-2.5 sm:py-3 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 transition-all text-slate-800 placeholder:text-slate-400"
                placeholder="Masukkan password"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 p-1 text-slate-400 hover:text-slate-600 rounded-lg transition-colors cursor-pointer"
                title={showPassword ? "Sembunyikan password" : "Lihat password"}
              >
                <Icon name={showPassword ? "eye-off" : "eye"} size={17} />
              </button>
            </div>
          </div>

          {/* Checkbox Ingat Sesi */}
          <div className="flex items-center gap-2 pt-0.5">
            <input
              id="remember-session"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500 cursor-pointer accent-blue-600"
            />
            <label htmlFor="remember-session" className="text-xs text-slate-600 font-medium cursor-pointer select-none">
              Ingat sesi masuk di perangkat ini
            </label>
          </div>

          {/* Tombol Masuk Portal */}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 sm:py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs sm:text-sm shadow-md shadow-blue-600/20 transition-all active:scale-[0.99] disabled:opacity-70 disabled:active:scale-100 flex justify-center items-center gap-2 cursor-pointer mt-1"
          >
            {loading ? (
              <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <>
                <Icon name="log-in" size={17} />
                <span>Masuk Portal</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

