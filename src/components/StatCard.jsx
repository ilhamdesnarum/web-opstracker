import React from 'react';
import Icon from './Icon';
import { toProperCase } from '../utils';

export function StatCard({ title, value, icon, bg, iconColor, subtext, infoTooltip, onClick, className = '', compact = false }) {
  return (
    <div
      className={`bg-white rounded-xl p-3.5 ${compact ? 'lg:py-6 lg:px-4' : 'lg:p-6'} shadow-sm border border-slate-200 lg:border-slate-100 flex flex-col justify-between lg:justify-center transition-all hover:shadow-md relative group h-full ${onClick ? 'cursor-pointer hover:border-blue-300' : ''} ${className}`}
      onClick={onClick}
    >
      {infoTooltip && (
        <div className="absolute top-2 sm:top-3 right-2 sm:right-3 z-[2] cursor-help group/info">
          <Icon name="info" size={12} className="text-slate-300 hover:text-blue-500 transition-colors lg:hidden" />
          <span className="hidden lg:inline-flex"><Icon name="info" size={16} className="text-slate-300 hover:text-blue-500 transition-colors" /></span>
          {/* Tooltip Popup */}
          <div className="absolute right-0 top-full mt-2 hidden group-hover/info:block w-48 lg:w-56 bg-slate-800 text-white text-[10px] p-2.5 lg:p-3 rounded-lg shadow-xl z-20 normal-case tracking-normal">
            {infoTooltip}
            {/* Panah (Arrow) */}
            <div className="absolute bottom-full right-1 border-4 border-transparent border-b-slate-800"></div>
          </div>
        </div>
      )}

      {/* Tampilan Mobile (< lg) Persis mobile.jsx */}
      <div className="lg:hidden">
        <div className="flex justify-between items-start mb-2.5">
          <h3 className="text-[8px] font-bold text-slate-400 uppercase tracking-widest leading-tight line-clamp-2 pr-1">{title}</h3>
        </div>
        <div className="flex justify-between items-end">
          <span className="text-xl font-black text-slate-800 leading-none">{value}</span>
          <div className={`w-6 h-6 rounded-md ${bg} flex items-center justify-center ${iconColor} shrink-0`}>
            <Icon name={icon} size={12} />
          </div>
        </div>
      </div>

      {/* Tampilan Desktop (>= lg) ASLI */}
      <div className="hidden lg:flex items-center justify-between mt-auto mb-auto gap-2">
        <div className="space-y-1 min-w-0 flex-1">
          <p
            className={`${compact ? 'text-[10px] tracking-wide leading-tight pr-3' : 'text-[10px] xl:text-[11px] tracking-wider truncate'} font-bold text-slate-500 uppercase`}
            title={title}
          >
            {title}
          </p>
          <div className="text-2xl font-extrabold text-slate-800">{value}</div>
        </div>
        <div className={`${compact ? 'p-2.5 rounded-xl' : 'p-3 lg:p-4 rounded-xl'} ${bg} ${iconColor} shrink-0`}>
          <Icon name={icon} size={compact ? 18 : 24} />
        </div>
      </div>

      {/* Render rincian jika ada props subtext */}
      {subtext && <div className="mt-2 lg:mt-3 pt-2 lg:pt-3 border-t border-slate-50 w-full">{subtext}</div>}
    </div>
  );
}

export function TrainChart({ data }) {
  if (!data || data.length === 0) return <div className="h-20 flex items-center justify-center text-slate-200 italic">Data stasiun kosong</div>;

  const getAktifVal = (s) => (s.aktifHariIniVal !== undefined ? Number(s.aktifHariIniVal) : (Number(s.performaAktivasi) || 0));
  const maxAktif = Math.max(...data.map(getAktifVal), 0);
  const chartMax = Math.max(5, maxAktif);

  return (
    <>
      {/* Mobile TrainChart */}
      <div className="space-y-3 lg:hidden">
        {data.map((station, i) => {
          const val = getAktifVal(station);
          const progress = (val / chartMax) * 100;

          return (
            <div key={i} className="flex items-center gap-2">
              <span className="text-[8px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider w-28 sm:w-32 shrink-0 leading-tight">
                {toProperCase(station.stasiun)}
              </span>

              <div className="flex-1 h-2 bg-slate-100 rounded-full relative flex items-center mr-2 border border-slate-100 min-w-[70px]">
                <div
                  className="absolute left-0 top-0 h-full bg-emerald-100 rounded-full"
                  style={{ width: `${progress}%` }}
                ></div>
                <div
                  className="absolute w-5 h-5 bg-white border-2 border-emerald-500 rounded-full flex items-center justify-center shadow-sm z-10 -ml-2.5 transition-all duration-700"
                  style={{ left: `${progress}%` }}
                >
                  <Icon name="train" size={10} className="text-emerald-600" />
                </div>
              </div>

              <span className={`text-[11px] sm:text-xs font-black w-4 text-right shrink-0 ${val > 0 ? 'text-emerald-600' : 'text-slate-400'}`}>
                {val}
              </span>
            </div>
          );
        })}
      </div>

      {/* Desktop TrainChart (ASLI) */}
      <div className="space-y-4 mt-2 hidden lg:block">
        {data.map((station, i) => {
          const val = getAktifVal(station);
          const progress = (val / chartMax) * 100;

          return (
            <div key={i} className="flex items-center gap-4">
              <div className="w-32 shrink-0 text-[10px] font-bold text-slate-500 uppercase whitespace-nowrap">{toProperCase(station.stasiun)}</div>
              <div className="flex-1 bg-slate-50 h-2 rounded-full relative overflow-visible border border-slate-100 flex items-center px-1">
                <div className="absolute left-0 top-0 bottom-0 bg-emerald-500/10 rounded-full" style={{ width: `${Math.min(progress, 100)}%` }}></div>
                <div className="absolute transition-all duration-1000 flex items-center justify-center" style={{ left: `${Math.min(progress, 100)}%`, transform: 'translateX(-50%)' }}>
                  <div className="bg-white border-2 border-emerald-500 text-emerald-600 rounded-full p-1 shadow-md">
                    <Icon name="train" size={12} />
                  </div>
                </div>
              </div>
              <div className="w-8 text-right font-black text-emerald-600 text-xs">{val}</div>
            </div>
          );
        })}
      </div>
    </>
  );
}

export default StatCard;

