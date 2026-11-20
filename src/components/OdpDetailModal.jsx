import { cleanOdpStr, isStationMatch, normalizeTahapStr } from '../utils';
import { getGlobalStatusStr } from '../utils/customerHelpers';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import Icon from './Icon';

// ==========================================
// KOMPONEN HELPER: PETA MINI ODP (RAW LEAFLET)
// ==========================================
function MiniOdpMap({ targetOdp, allOdps = [], customers = [] }) {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);

  React.useLayoutEffect(() => {
    if (!window.L || !mapRef.current) return;

    if (!mapInstance.current) {
      const tLat = parseFloat(String(targetOdp.latitude || '').replace(',', '.'));
      const tLng = parseFloat(String(targetOdp.longitude || '').replace(',', '.'));
      const center = (!isNaN(tLat) && !isNaN(tLng)) ? [tLat, tLng] : [-6.957, 110.252];

      mapInstance.current = window.L.map(mapRef.current, { preferCanvas: true }).setView(center, 18);
      const googleStreets = window.L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
        attribution: '&copy; Google Maps', maxZoom: 20, subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
      });
      const googleHybrid = window.L.tileLayer('https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
        attribution: '&copy; Google Maps', maxZoom: 20, subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
      });
      googleStreets.addTo(mapInstance.current);

      window.L.control.layers({
        "Peta Jalan": googleStreets,
        "Satelit": googleHybrid
      }, null, { position: 'topright' }).addTo(mapInstance.current);

      const markerLayer = window.L.layerGroup().addTo(mapInstance.current);

      // --- 1. RENDER KABEL DROP WIRE DENGAN ANIMASI ---
      if (!isNaN(tLat) && !isNaN(tLng)) {
        customers.forEach(cust => {
          const cLat = parseFloat(String(cust.rawItem.latitude || '').replace(',', '.'));
          const cLng = parseFloat(String(cust.rawItem.longitude || '').replace(',', '.'));

          if (!isNaN(cLat) && !isNaN(cLng)) {
            const dropWire = window.L.polyline([[tLat, tLng], [cLat, cLng]], {
              color: cust.mapColorHex,
              weight: 2.5,
              opacity: 0.8,
              lineCap: 'round',
              className: 'animated-dropwire' // Kelas untuk animasi
            });
            markerLayer.addLayer(dropWire);
          }
        });
      }

      // --- 2. RENDER TITIK RUMAH PELANGGAN ---
      customers.forEach(cust => {
        const lat = parseFloat(String(cust.rawItem.latitude || '').replace(',', '.'));
        const lng = parseFloat(String(cust.rawItem.longitude || '').replace(',', '.'));

        if (!isNaN(lat) && !isNaN(lng)) {
          const markerHtml = `
            <div style="background-color: ${cust.mapColorHex}; width: 22px; height: 22px; border-radius: 50%; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; position: relative;">
              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
                <polyline points="9 22 9 12 15 12 15 22"></polyline>
              </svg>
            </div>
          `;

          const customIcon = window.L.divIcon({ html: markerHtml, className: '', iconSize: [22, 22], iconAnchor: [11, 11] });

          const marker = window.L.marker([lat, lng], { icon: customIcon, zIndexOffset: 500 })
            .bindPopup(`
              <div style="font-family: 'Inter', sans-serif; text-align: center; min-width: 130px;">
                <strong style="font-size:12px; color:#1e293b;">${cust.nama}</strong><br/>
                <span style="font-size:10px; color:#64748b; font-family: monospace;">ID: ${cust.idPelanggan}</span><br/>
                <div style="font-size:10px; color:#64748b; margin-top:2px;">Port ODP: <b>${cust.rawPort}</b></div>
                <div style="margin-top: 6px; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold; color: white; background-color: ${cust.mapColorHex}; display: inline-block;">${cust.statusLabel}</div>
              </div>
            `);

          markerLayer.addLayer(marker);
        }
      });

      // --- 3. RENDER TITIK ODP ---
      allOdps.forEach(titik => {
        const lat = parseFloat(String(titik.latitude || '').replace(',', '.'));
        const lng = parseFloat(String(titik.longitude || '').replace(',', '.'));

        if (!isNaN(lat) && !isNaN(lng)) {
          const targetName = String(targetOdp.label || targetOdp.kodeOdp || '').trim().toLowerCase();
          const titikName = String(titik.kodeOdp || titik.label || '').trim().toLowerCase();
          const isTarget = (targetName === titikName) && targetName !== '';

          const cap = Number(titik.kapasitas) || 0;
          const used = Number(titik.portTerpakai || titik.terpakai) || 0;
          const isFull = cap > 0 && used >= cap;

          let markerHtml = '';
          let iconSizeArr = [14, 14];
          let iconAnchorArr = [7, 7];

          if (isTarget) {
            markerHtml = `
              <div style="position: relative;">
                <div class="animate-ping absolute inline-flex h-12 w-12 rounded-full bg-indigo-400 opacity-50" style="top: -12px; left: -12px;"></div>
                <div class="relative inline-flex items-center justify-center rounded-full h-6 w-6 bg-indigo-700 border-[3px] border-white shadow-lg text-white">
                  <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="8" rx="2" ry="2"></rect><rect x="2" y="14" width="20" height="8" rx="2" ry="2"></rect><line x1="6" y1="6" x2="6.01" y2="6"></line><line x1="6" y1="18" x2="6.01" y2="18"></line></svg>
                </div>
              </div>
            `;
            iconSizeArr = [24, 24];
            iconAnchorArr = [12, 12];
          } else {
            const bgColor = isFull ? 'bg-rose-500' : 'bg-emerald-500';
            markerHtml = `<div class="${bgColor} w-3.5 h-3.5 rounded-full border-2 border-white shadow-sm"></div>`;
          }

          const zIndex = isTarget ? 1000 : 1;
          const customIcon = window.L.divIcon({ html: markerHtml, className: '', iconSize: iconSizeArr, iconAnchor: iconAnchorArr });

          const marker = window.L.marker([lat, lng], { icon: customIcon, zIndexOffset: zIndex })
            .bindPopup(`
              <div style="font-family: 'Inter', sans-serif; text-align: center; min-width: 120px;">
                <strong style="font-size:12px; color:${isTarget ? '#4338ca' : '#1e293b'};">${titik.label || titik.kodeOdp}</strong><br/>
                <div style="font-size:10px; color:#64748b; margin-top:4px; padding-top:4px; border-top:1px solid #e2e8f0;">
                  Kap: <b>${cap}</b> | Pakai: <b>${used}</b>
                </div>
                ${isTarget ? `<div style="margin-top: 4px; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold; color: white; background-color: #4338ca; display: inline-block;">TITIK ODP</div>` : ''}
              </div>
            `, { autoPan: false }); // Disable autoPan to avoid animation glitches on unmount

          markerLayer.addLayer(marker);
          if (isTarget) marker.openPopup();
        }
      });

      const timer = setTimeout(() => { if (mapInstance.current) mapInstance.current.invalidateSize(); }, 250);
    }

    return () => {
      if (mapInstance.current) {
        try {
          mapInstance.current.off();
          mapInstance.current.remove();
        } catch (err) {
          console.warn("Leaflet map cleanup error", err);
        }
        mapInstance.current = null;
      }
      if (mapRef.current) {
        mapRef.current._leaflet_id = null;
      }
    };
  }, [targetOdp, allOdps, customers]);

  return (
    <>
      <style>{`
        path.animated-dropwire {
          stroke-dasharray: 10, 10 !important;
          animation: dropwire-flow 1.5s linear infinite forwards !important;
        }
        @keyframes dropwire-flow {
          0% { stroke-dashoffset: 20; }
          100% { stroke-dashoffset: 0; }
        }
      `}</style>
      <div ref={mapRef} className="w-full h-full z-0"></div>
    </>
  );
}


// MODALS & POP-UPS
// ==========================================
function OdpDetailModal({ odp, pelangganData, allOdps = [], onClose }) {
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = 'auto'; };
  }, []);

  const [showOdpMap, setShowOdpMap] = useState(false);

  const realCustomers = useMemo(() => {
    if (!pelangganData || !odp) return [];
    const targetKeys = new Set([
      cleanOdpStr(odp.kodeOdp),
      cleanOdpStr(odp.kode_odp),
      cleanOdpStr(odp.label),
      cleanOdpStr(odp.originalLabel),
    ].filter(Boolean));
    const targetStasiun = String(odp.stasiun || '').trim().toLowerCase();

    const customersInOdp = pelangganData.filter(item => {
      const custKeys = [
        cleanOdpStr(item.odpAktual),
        cleanOdpStr(item.odp),
        cleanOdpStr(item.kodeOdp),
        cleanOdpStr(item.kode_odp),
      ].filter(Boolean);

      const custStasiun = String(item.stasiun || '').trim().toLowerCase();

      const normSt = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const isStasiunMatch = !targetStasiun || !custStasiun ||
        normSt(custStasiun) === normSt(targetStasiun) ||
        (normSt(targetStasiun).includes('tawang') && normSt(custStasiun).includes('tawang')) ||
        (custKeys.some(ck => ck.length > 8 && ck.includes('_')));

      const isOdpMatch = custKeys.some(ck => targetKeys.has(ck));

      return isStasiunMatch && isOdpMatch;
    });

    let mapped = customersInOdp.map(item => {
      // 1. LEBURKAN SEMUA TEKS UNTUK PENCARIAN & STATUS RESMI
      const allTextInRow = Object.values(item).map(v => String(v).toUpperCase()).join(' | ');
      const rawAkt = String(item.aktivasi || item.statusAktivasi || '').trim().toUpperCase();
      const globStat = typeof getGlobalStatusStr === 'function' ? String(getGlobalStatusStr(item)).toUpperCase() : '';

      // 2. TENTUKAN NAMA STATUSNYA TERLEBIH DAHULU (PASTIKAN DISMANTLED LENGKAP)
      let finalLabel = 'UNKNOWN';

      if (globStat === 'READY TO DISMANTLE' || rawAkt.includes('READY TO DISMANTLE') || allTextInRow.includes('READY TO DISMANTLE') || allTextInRow.includes('READY')) {
        finalLabel = 'READY TO DISMANTLE';
      } else if (globStat === 'DISMANTLED' || rawAkt.includes('DISMANTLE') || allTextInRow.includes('DISMANTLE')) {
        finalLabel = 'DISMANTLED';
      } else if (globStat === 'AKTIF' || allTextInRow.includes('AKTIF') || allTextInRow.includes('DONE')) {
        finalLabel = 'AKTIF';
      } else if (globStat === 'WAITING' || allTextInRow.includes('WAITING')) {
        finalLabel = 'WAITING';
      } else if (globStat === 'KENDALA' || allTextInRow.includes('KENDALA')) {
        finalLabel = 'KENDALA';
      } else {
        finalLabel = globStat || 'UNKNOWN';
      }

      // 3. WARNA STATUS
      let statusColor = 'bg-slate-100 text-slate-500 border-slate-200';
      let mapColorHex = '#94a3b8'; // Abu-abu default

      if (finalLabel === 'READY TO DISMANTLE') {
        statusColor = 'bg-orange-100 text-orange-700 border-orange-200';
        mapColorHex = '#f97316'; // Oren
      } else if (finalLabel === 'DISMANTLED') {
        statusColor = 'bg-slate-100 text-slate-600 border-slate-300';
        mapColorHex = '#94a3b8'; // Abu-abu
      } else if (finalLabel === 'AKTIF') {
        statusColor = 'bg-emerald-100 text-emerald-700 border-emerald-200';
        mapColorHex = '#3b82f6'; // Biru (Untuk Peta & Kabel)
      } else if (finalLabel === 'WAITING') {
        statusColor = 'bg-amber-100 text-amber-700 border-amber-200';
        mapColorHex = '#eab308'; // Kuning
      } else if (finalLabel === 'KENDALA') {
        statusColor = 'bg-rose-100 text-rose-700 border-rose-200';
        mapColorHex = '#ef4444'; // Merah
      } else {
        statusColor = 'bg-slate-100 text-slate-600 border-slate-200';
        mapColorHex = '#94a3b8';
      }

      let portNum = parseInt(item.portOdp || item.PortOdp || 0, 10);
      if (isNaN(portNum)) portNum = 999;

      return {
        rawPort: item.portOdp || item.PortOdp || '-',
        portNum: portNum,
        idPelanggan: item.idPelanggan || item.IdPelanggan || '-',
        nama: item.namaPelanggan || item.NamaPelanggan || 'Tanpa Nama',
        sn: item.snOnt || item.SnOnt || '-',
        statusLabel: finalLabel,
        isDismantled: finalLabel === 'DISMANTLED',
        statusColor: statusColor,
        mapColorHex: mapColorHex,
        rawItem: item
      };
    });

    mapped.sort((a, b) => a.portNum - b.portNum);
    return mapped;
  }, [pelangganData, odp]);

  const activePortCount = useMemo(() => {
    return realCustomers.filter(c => c.statusLabel !== 'DISMANTLED').length;
  }, [realCustomers]);

  const dismantledPortCount = useMemo(() => {
    return realCustomers.filter(c => c.statusLabel === 'DISMANTLED').length;
  }, [realCustomers]);

  const modalContent = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6">
      <div className="absolute inset-0 bg-slate-900/60 animate-fade" onClick={onClose}></div>

      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl relative z-10 animate-modal flex flex-col max-h-[90vh] overflow-hidden">

        <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-white shrink-0">
          <div>
            <h2 className="text-lg font-bold text-slate-800 flex items-center">
              <Icon name="users" size={20} className="mr-2 text-emerald-600" />
              List Pelanggan ODP
            </h2>

            <div className="mt-2">
              <button
                onClick={() => setShowOdpMap(!showOdpMap)}
                className={`flex items-center gap-2 px-2.5 py-1 rounded-md transition-all border ${showOdpMap ? 'bg-blue-50 text-blue-700 border-blue-200 shadow-inner' : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200 shadow-sm'}`}
                title="Klik untuk melihat sebaran titik di Peta"
              >
                <span className="text-xs font-mono font-bold tracking-tight">{odp.kodeOdp || odp.label}</span>
                <Icon name={showOdpMap ? "list" : "map-pin"} size={12} className={showOdpMap ? "text-blue-500" : "text-rose-500"} />
                <span className="font-sans text-[9px] font-bold uppercase tracking-wider ml-0.5 opacity-80">
                  {showOdpMap ? 'Tutup Peta' : 'Lihat Peta'}
                </span>
              </button>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors">
            <Icon name="x" size={20} />
          </button>
        </div>

        <div className="p-0 flex-1 flex flex-col min-h-0 bg-slate-50/30">

          {showOdpMap && (
            <div className="w-full h-64 sm:h-80 bg-slate-100 border-b border-slate-200 relative shrink-0 animate-fade z-0">
              {odp.latitude && odp.longitude ? (
                <MiniOdpMap targetOdp={odp} allOdps={allOdps} customers={realCustomers} />
              ) : (
                <div className="flex flex-col items-center justify-center w-full h-full text-slate-400">
                  <Icon name="map" size={40} className="mb-2 opacity-30" />
                  <p className="text-sm font-medium">Titik koordinat ODP belum diatur di database</p>
                </div>
              )}
            </div>
          )}

          <div className="overflow-auto custom-scrollbar flex-1 bg-white relative z-10 w-full">
            {realCustomers.length > 0 ? (
              <table className="w-full text-[10px] sm:text-sm text-left">
                <thead className="bg-slate-50/90 text-slate-500 font-bold sticky top-0 border-b border-slate-200 text-[9px] sm:text-xs uppercase tracking-wider z-20">
                  <tr>
                    <th className="px-2 py-2 sm:px-6 sm:py-4 text-center w-10 sm:w-20">PORT</th>
                    <th className="px-2 py-2 sm:px-6 sm:py-4">ID PELANGGAN</th>
                    <th className="px-2 py-2 sm:px-6 sm:py-4">NAMA PELANGGAN</th>
                    <th className="px-2 py-2 sm:px-6 sm:py-4">SN ONT</th>
                    <th className="px-2 py-2 sm:px-6 sm:py-4">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {realCustomers.map((cust, idx) => (
                    <tr key={idx} className={`hover:bg-slate-50/50 transition-colors group ${cust.isDismantled ? 'opacity-70 hover:opacity-100 bg-slate-50/40' : ''}`}>
                      <td className="px-2 py-2 sm:px-6 sm:py-4 text-center font-black text-slate-700 bg-slate-50/30 group-hover:bg-white">
                        {cust.rawPort}
                        {cust.isDismantled && (
                          <span className="block text-[8px] font-bold text-slate-400 font-sans tracking-tight">IDLE</span>
                        )}
                      </td>
                      <td className="px-2 py-2 sm:px-6 sm:py-4 font-mono text-[9px] sm:text-[13px] text-slate-600 font-medium break-all sm:break-normal">{cust.idPelanggan}</td>
                      <td className="px-2 py-2 sm:px-6 sm:py-4 font-bold text-slate-800 break-words">{cust.nama}</td>
                      <td className="px-2 py-2 sm:px-6 sm:py-4 font-mono text-[9px] sm:text-[13px] text-slate-500 break-all sm:break-normal">{cust.sn}</td>
                      <td className="px-2 py-2 sm:px-6 sm:py-4">
                        <span className={`px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded text-[8px] sm:text-[10px] font-bold uppercase tracking-wider border ${cust.statusColor}`}>
                          {cust.statusLabel}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="flex flex-col items-center justify-center p-16 text-center text-slate-400 bg-white h-full min-h-[300px]">
                <Icon name="inbox" size={48} className="mb-3 opacity-20" />
                <p className="font-medium text-slate-600">Tidak ada data pelanggan</p>
                <p className="text-xs mt-1">Belum ada pelanggan yang direport pada ODP ini di database.</p>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-slate-100 flex flex-wrap justify-between items-center gap-3 bg-white shrink-0 relative z-20">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-medium">
            <div>
              <span className="text-emerald-600 font-bold text-sm">{activePortCount}</span> dari <span className="font-bold">{odp.kapasitas}</span> Port Terpakai
            </div>
            {dismantledPortCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200" title="Pelanggan berstatus DISMANTLED tidak dihitung sebagai port terpakai sehingga port ODP menjadi idle untuk report baru">
                {dismantledPortCount} Dismantled (Port Idle)
              </span>
            )}
          </div>
          <button onClick={onClose} className="px-6 py-2.5 text-sm font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl shadow-md transition-all active:scale-95">Tutup</button>
        </div>

      </div>
    </div>
  );

  return ReactDOM.createPortal(modalContent, document.body);
}

export { MiniOdpMap, OdpDetailModal };
export default OdpDetailModal;
