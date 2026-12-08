import XLSX from 'xlsx-js-style';
import { cleanOdpStr } from '../utils';
import { getGlobalStatusStr } from '../utils/customerHelpers';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import Icon from './Icon';
import { toProperCase } from '../utils/customerHelpers.js';

// ==========================================
// MODAL POPUP: CEK COVERAGE ODP PELANGGAN LANGSUNG (TANPA PINDAH HALAMAN)
// ==========================================
function CustomerCoverageModal({ customer, odpData = [], onSelectOdp, onClose }) {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const markerLayerRef = useRef(null);
  const userLayerRef = useRef(null);
  const lineLayerRef = useRef(null);
  const streetsLayerRef = useRef(null);
  const hybridLayerRef = useRef(null);

  const [searchRadius, setSearchRadius] = useState(150);
  const [selectedOdp, setSelectedOdp] = useState(null);
  const [realRouteDistance, setRealRouteDistance] = useState(null);
  const [isRouting, setIsRouting] = useState(false);
  const [copiedOdp, setCopiedOdp] = useState(null);
  const [filterAvailableOnly, setFilterAvailableOnly] = useState(false);
  const [mobileTab, setMobileTab] = useState('map'); // 'map' | 'list'
  const [basemapType, setBasemapType] = useState('streets'); // 'streets' | 'hybrid'

  const custLat = parseFloat(String(customer?.latitude || '').trim().replace(',', '.'));
  const custLng = parseFloat(String(customer?.longitude || '').trim().replace(',', '.'));
  const isValidCoords = !isNaN(custLat) && !isNaN(custLng) && Math.abs(custLat) <= 90 && Math.abs(custLng) <= 180 && (custLat !== 0 || custLng !== 0);

  const calculateDistance = (lat1, lon1, lat2, lon2) => {
    const R = 6371e3;
    const p1 = lat1 * Math.PI / 180;
    const p2 = lat2 * Math.PI / 180;
    const dp = (lat2 - lat1) * Math.PI / 180;
    const dl = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  // Close with Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Kalkulasi rekomendasi ODP terdekat
  const recommendations = useMemo(() => {
    if (!isValidCoords || !Array.isArray(odpData)) return [];
    const results = [];
    odpData.forEach(odp => {
      const oLat = parseFloat(String(odp.latitude || '').trim().replace(',', '.'));
      const oLng = parseFloat(String(odp.longitude || '').trim().replace(',', '.'));
      if (!isNaN(oLat) && !isNaN(oLng)) {
        const dist = calculateDistance(custLat, custLng, oLat, oLng);
        if (dist <= searchRadius) {
          const cap = Number(odp.kapasitas) || 0;
          const used = Number(odp.portTerpakai) || 0;
          const isFull = cap > 0 && used >= cap;
          results.push({
            ...odp,
            lat: oLat,
            lng: oLng,
            distance: Math.round(dist),
            isFull,
            kapasitasNum: cap,
            portTerpakaiNum: used,
            available: Math.max(0, cap - used)
          });
        }
      }
    });
    return results.sort((a, b) => a.distance - b.distance);
  }, [isValidCoords, custLat, custLng, odpData, searchRadius]);

  const displayList = useMemo(() => {
    if (filterAvailableOnly) return recommendations.filter(o => !o.isFull);
    return recommendations;
  }, [recommendations, filterAvailableOnly]);

  // Inisialisasi Leaflet Map
  useEffect(() => {
    if (!isValidCoords || !window.L || !mapRef.current || mapInstance.current) return;

    mapInstance.current = window.L.map(mapRef.current, { preferCanvas: true, zoomControl: false }).setView([custLat, custLng], 17);

    // Letakkan kontrol zoom di bottomright agar tidak bertumpuk dengan legend atau header
    window.L.control.zoom({ position: 'bottomright' }).addTo(mapInstance.current);

    streetsLayerRef.current = window.L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      attribution: '&copy; Google Maps',
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
    });
    hybridLayerRef.current = window.L.tileLayer('https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      attribution: '&copy; Google Maps',
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
    });

    streetsLayerRef.current.addTo(mapInstance.current);

    const t1 = setTimeout(() => { if (mapInstance.current) mapInstance.current.invalidateSize(); }, 150);
    const t2 = setTimeout(() => { if (mapInstance.current) mapInstance.current.invalidateSize(); }, 400);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      if (mapInstance.current) {
        mapInstance.current.remove();
        mapInstance.current = null;
      }
    };
  }, [isValidCoords, custLat, custLng]);

  // Switcher Tile Layer React State
  useEffect(() => {
    if (!mapInstance.current || !window.L) return;
    if (basemapType === 'streets') {
      if (hybridLayerRef.current && mapInstance.current.hasLayer(hybridLayerRef.current)) {
        mapInstance.current.removeLayer(hybridLayerRef.current);
      }
      if (streetsLayerRef.current && !mapInstance.current.hasLayer(streetsLayerRef.current)) {
        streetsLayerRef.current.addTo(mapInstance.current);
      }
    } else {
      if (streetsLayerRef.current && mapInstance.current.hasLayer(streetsLayerRef.current)) {
        mapInstance.current.removeLayer(streetsLayerRef.current);
      }
      if (hybridLayerRef.current && !mapInstance.current.hasLayer(hybridLayerRef.current)) {
        hybridLayerRef.current.addTo(mapInstance.current);
      }
    }
  }, [basemapType]);

  // Marker Pelanggan & Lingkaran Radius
  useEffect(() => {
    if (!mapInstance.current || !window.L || !isValidCoords) return;
    if (userLayerRef.current) mapInstance.current.removeLayer(userLayerRef.current);
    userLayerRef.current = window.L.layerGroup().addTo(mapInstance.current);

    const userMarkerHtml = `
      <div style="position: relative;">
        <div style="background-color: #2563eb; width: 18px; height: 18px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 12px rgba(37,99,235,0.8); position: absolute; top: -9px; left: -9px; z-index: 2;"></div>
        <div style="background-color: #3b82f6; width: 34px; height: 34px; border-radius: 50%; position: absolute; top: -17px; left: -17px; z-index: 1; opacity: 0.4; animation: pulse 2s infinite;"></div>
      </div>
    `;
    const userIcon = window.L.divIcon({ html: userMarkerHtml, className: '', iconSize: [0, 0] });

    window.L.marker([custLat, custLng], { icon: userIcon, zIndexOffset: 1000 })
      .bindPopup(`
        <div style="font-family: 'Inter', sans-serif; padding: 4px; min-width: 140px;">
          <strong style="font-size:12px; color:#1e293b; display: block; margin-bottom: 2px;">${customer?.namaPelanggan || 'Pelanggan'}</strong>
          <span style="font-size:10px; color:#64748b; font-family:monospace;">ID: ${customer?.idPelanggan || '-'}</span><br/>
          <div style="margin-top: 4px; font-size:10px; color:#2563eb; font-weight: bold;">Titik Pelanggan</div>
        </div>
      `)
      .addTo(userLayerRef.current)
      .openPopup();

    window.L.circle([custLat, custLng], {
      color: '#3b82f6',
      fillColor: '#3b82f6',
      fillOpacity: 0.08,
      radius: searchRadius,
      weight: 1.5,
      dashArray: '5, 5'
    }).addTo(userLayerRef.current);

  }, [isValidCoords, custLat, custLng, searchRadius, customer]);

  // Marker ODP Terdekat
  useEffect(() => {
    if (!mapInstance.current || !window.L) return;
    if (markerLayerRef.current) mapInstance.current.removeLayer(markerLayerRef.current);
    markerLayerRef.current = window.L.layerGroup().addTo(mapInstance.current);

    displayList.forEach(odp => {
      const isSelected = selectedOdp && (selectedOdp.id === odp.id || selectedOdp.kodeOdp === odp.kodeOdp);
      const markerHtml = `<div style="background-color: ${odp.isFull ? '#ef4444' : '#10b981'}; width: ${isSelected ? '18px' : '14px'}; height: ${isSelected ? '18px' : '14px'}; border-radius: 50%; border: ${isSelected ? '3px solid #f59e0b' : '2px solid white'}; box-shadow: 0 2px 6px rgba(0,0,0,0.4); cursor: pointer; transition: transform 0.2s;"></div>`;
      const customIcon = window.L.divIcon({ html: markerHtml, className: '', iconSize: [14, 14], iconAnchor: [7, 7] });

      const displayTitle = odp.kodeOdp || odp.label || 'Nama ODP Kosong';
      const marker = window.L.marker([odp.lat, odp.lng], { icon: customIcon })
        .bindPopup(`
          <div style="font-family: 'Inter', sans-serif; padding: 4px; min-width: 150px;">
            <strong style="font-size:12px; color:#1e293b; display: block; margin-bottom: 2px;">${displayTitle}</strong>
            <span style="font-size:10px; color:#64748b;">Stasiun: ${toProperCase(odp.stasiun || '')}</span><br/>
            <span style="font-size:10px; color:#475569; font-weight: 600;">Jarak: ~${odp.distance} meter</span>
            <div style="margin-top: 6px; padding: 3px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; color: white; background-color: ${odp.isFull ? '#ef4444' : '#10b981'}; display: inline-block;">
              ${odp.isFull ? 'FULL' : 'TERSEDIA'} (${odp.portTerpakaiNum}/${odp.kapasitasNum})
            </div>
          </div>
        `);

      marker.on('click', () => {
        setSelectedOdp(odp);
        setRealRouteDistance(null);
      });

      markerLayerRef.current.addLayer(marker);
    });
  }, [displayList, selectedOdp]);

  // Routing jalan kaki via OSRM ke ODP terpilih
  useEffect(() => {
    if (!mapInstance.current || !window.L || !isValidCoords) return;
    if (lineLayerRef.current) {
      mapInstance.current.removeLayer(lineLayerRef.current);
      lineLayerRef.current = null;
    }

    if (selectedOdp && selectedOdp.lat && selectedOdp.lng) {
      setIsRouting(true);
      const startPoint = [custLat, custLng];
      const endPoint = [selectedOdp.lat, selectedOdp.lng];

      const drawPolyline = (latlngs) => {
        lineLayerRef.current = window.L.polyline(latlngs, {
          color: '#8b5cf6',
          weight: 4,
          opacity: 0.9,
          dashArray: '8, 8',
          className: 'animated-polyline',
          lineCap: 'round',
          lineJoin: 'round'
        }).addTo(mapInstance.current);

        const bounds = window.L.latLngBounds(latlngs);
        mapInstance.current.fitBounds(bounds, { padding: [50, 50], maxZoom: 18, animate: true, duration: 0.8 });
      };

      const osrmUrl = `https://router.project-osrm.org/route/v1/foot/${custLng},${custLat};${selectedOdp.lng},${selectedOdp.lat}?geometries=geojson`;

      fetch(osrmUrl)
        .then(res => res.json())
        .then(result => {
          setIsRouting(false);
          if (result && result.routes && result.routes.length > 0) {
            const routeCoords = result.routes[0].geometry.coordinates.map(coord => [coord[1], coord[0]]);
            drawPolyline(routeCoords);
            setRealRouteDistance(Math.round(result.routes[0].distance));
          } else {
            drawPolyline([startPoint, endPoint]);
            setRealRouteDistance(null);
          }
        })
        .catch(err => {
          setIsRouting(false);
          console.warn('Gagal memuat rute OSRM:', err);
          drawPolyline([startPoint, endPoint]);
          setRealRouteDistance(null);
        });
    }
  }, [selectedOdp, isValidCoords, custLat, custLng]);

  const handleCopyCode = (code) => {
    if (!code) return;
    navigator.clipboard?.writeText(code).then(() => {
      setCopiedOdp(code);
      setTimeout(() => setCopiedOdp(null), 2000);
    }).catch(() => {
      const el = document.createElement('textarea');
      el.value = code;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedOdp(code);
      setTimeout(() => setCopiedOdp(null), 2000);
    });
  };

  const handleSelectOdpCard = (odp) => {
    setSelectedOdp(odp);
    setRealRouteDistance(null);
    setMobileTab('map');
    if (mapInstance.current) {
      mapInstance.current.flyTo([odp.lat, odp.lng], 18, { duration: 0.8 });
    }
  };

  const handleCenterCustomer = () => {
    if (mapInstance.current && isValidCoords) {
      mapInstance.current.flyTo([custLat, custLng], 17, { duration: 0.8 });
    }
  };

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[100000] flex items-center justify-center p-2 sm:p-4 md:p-6 animate-fade">
      <style>{`
        .animated-polyline { animation: dash-animation 1s linear infinite; }
        @keyframes dash-animation { to { stroke-dashoffset: -20; } }
      `}</style>
      <div className="absolute inset-0 bg-slate-950/70" onClick={onClose}></div>

      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl h-[92vh] max-h-[92vh] relative z-10 animate-modal flex flex-col overflow-hidden border border-slate-100">
        {/* Header */}
        <div className="p-3.5 sm:p-5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
              <Icon name="radar" size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-slate-800 truncate">
                  Coverage ODP Terdekat : {customer?.namaPelanggan || 'Pelanggan'}
                </h2>
                {customer?.idPelanggan && (
                  <span className="px-2 py-0.5 bg-blue-100 text-blue-700 font-mono text-[11px] font-bold rounded-md">
                    {customer.idPelanggan}
                  </span>
                )}
                {customer?.stasiun && (
                  <span className="px-2 py-0.5 bg-slate-200 text-slate-700 text-[10px] font-bold uppercase rounded-md">
                    {toProperCase(customer.stasiun)}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                {customer?.alamat ? `Alamat: ${customer.alamat} \u2022 ` : ''}
                Koordinat: {customer?.latitude || '-'}, {customer?.longitude || '-'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl transition-colors shrink-0 ml-2"
            title="Tutup (Esc)"
          >
            <Icon name="x" size={20} />
          </button>
        </div>

        {/* Invalid Coords Fallback */}
        {!isValidCoords ? (
          <div className="p-8 text-center flex flex-col items-center justify-center flex-1">
            <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mb-4 shadow-inner">
              <Icon name="alert-triangle" size={32} />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-800 mb-1">Titik Koordinat Belum Valid</h3>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mb-4">
              Pelanggan <span className="font-bold text-slate-700">{customer?.namaPelanggan || 'ini'}</span> belum memiliki titik koordinat Latitude dan Longitude yang valid untuk menghitung jarak ODP terdekat.
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-mono text-slate-600 mb-6 flex gap-6">
              <div>Latitude: <span className="font-bold text-slate-800">{customer?.latitude || '-'}</span></div>
              <div>Longitude: <span className="font-bold text-slate-800">{customer?.longitude || '-'}</span></div>
            </div>
            <button
              onClick={onClose}
              className="px-6 py-2.5 bg-slate-800 hover:bg-slate-900 text-white text-xs sm:text-sm font-bold rounded-xl shadow-md transition-all active:scale-95"
            >
              Tutup & Lengkapi Koordinat
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Tab Switcher */}
            <div className="lg:hidden flex border-b border-slate-200 bg-slate-50 shrink-0">
              <button
                onClick={() => setMobileTab('map')}
                className={`flex-1 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${mobileTab === 'map' ? 'text-blue-600 border-b-2 border-blue-600 bg-white' : 'text-slate-500 hover:text-slate-800'}`}
              >
                <Icon name="map" size={14} /> Peta Coverage
              </button>
              <button
                onClick={() => setMobileTab('list')}
                className={`flex-1 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${mobileTab === 'list' ? 'text-blue-600 border-b-2 border-blue-600 bg-white' : 'text-slate-500 hover:text-slate-800'}`}
              >
                <Icon name="list" size={14} /> Daftar ODP ({displayList.length})
              </button>
            </div>

            {/* Main Workspace: Sidebar List + Map View */}
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden relative">
              {/* Sidebar List (Left Panel) */}
              <div className={`w-full lg:w-[380px] xl:w-[410px] shrink-0 border-r border-slate-100 bg-slate-50/50 flex flex-col min-h-0 ${mobileTab === 'map' ? 'hidden lg:flex' : 'flex'}`}>
                {/* Search Radius & Filter Controls */}
                <div className="p-3.5 bg-white border-b border-slate-200/80 shrink-0 space-y-2.5">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Radius Pencarian ODP</span>
                      <span className="text-[11px] font-extrabold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                        {searchRadius >= 1000 ? `${searchRadius / 1000} km` : `${searchRadius} meter`}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[150, 300, 500, 1000, 2000].map(r => (
                        <button
                          key={r}
                          onClick={() => {
                            setSearchRadius(r);
                            setSelectedOdp(null);
                            setRealRouteDistance(null);
                          }}
                          className={`py-1.5 text-xs font-bold rounded-lg transition-all ${searchRadius === r ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30' : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'}`}
                        >
                          {r >= 1000 ? `${r / 1000}km` : `${r}m`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={filterAvailableOnly}
                        onChange={(e) => setFilterAvailableOnly(e.target.checked)}
                        className="rounded text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                      />
                      <span className="text-[11px] font-medium text-slate-600">Hanya ODP ada port kosong</span>
                    </label>
                    <span className="text-[11px] font-bold text-slate-400">
                      {displayList.length} ODP
                    </span>
                  </div>
                </div>

                {/* Scrollable ODP Cards */}
                <div className="overflow-y-auto flex-1 p-3 space-y-2.5 custom-scrollbar">
                  {displayList.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 p-4">
                      <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2">
                        <Icon name="radar" size={24} />
                      </div>
                      <p className="text-xs font-bold text-slate-700">Tidak ada ODP di radius ini</p>
                      <p className="text-[11px] text-slate-400 mt-1 max-w-[240px] mx-auto">
                        Coba naikkan radius pencarian ke 1 km atau 2 km menggunakan tombol di atas.
                      </p>
                    </div>
                  ) : (
                    displayList.map((odp, idx) => {
                      const isSelected = selectedOdp && (selectedOdp.id === odp.id || selectedOdp.kodeOdp === odp.kodeOdp);
                      return (
                        <div
                          key={odp.id || odp.kodeOdp || idx}
                          onClick={() => handleSelectOdpCard(odp)}
                          className={`p-3 rounded-xl border transition-all cursor-pointer relative ${isSelected ? 'border-blue-500 bg-blue-50/80 shadow-md ring-2 ring-blue-500/20' : 'border-slate-200/90 bg-white hover:border-blue-300 hover:shadow-sm'}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-black text-xs text-slate-800">
                                  {odp.kodeOdp || odp.label || 'Nama ODP Kosong'}
                                </span>
                                {idx === 0 && (
                                  <span className="px-1.5 py-0.2 bg-emerald-100 text-emerald-700 text-[9px] font-bold rounded">
                                    Terdekat
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                                Stasiun: <span className="text-slate-600 font-semibold">{toProperCase(odp.stasiun || '-')}</span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-700 text-[10px] font-bold rounded-md border border-blue-100">
                                <Icon name="navigation" size={10} /> ~{odp.distance} m
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-slate-100">
                            <span className={`px-2 py-0.5 text-[10px] font-bold rounded-md border ${odp.isFull ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
                              {odp.isFull ? 'PORT FULL' : 'TERSEDIA'} ({odp.portTerpakaiNum}/{odp.kapasitasNum})
                            </span>

                            <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleCopyCode(odp.kodeOdp || odp.label)}
                                className="px-2 py-1 text-[10px] font-bold text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded border border-slate-200 transition-colors flex items-center gap-1"
                                title="Salin Kode ODP"
                              >
                                <Icon name={copiedOdp === (odp.kodeOdp || odp.label) ? "check" : "copy"} size={11} className={copiedOdp === (odp.kodeOdp || odp.label) ? "text-emerald-600" : ""} />
                                {copiedOdp === (odp.kodeOdp || odp.label) ? "Tersalin!" : "Salin"}
                              </button>

                              {onSelectOdp && (
                                <button
                                  type="button"
                                  onClick={() => onSelectOdp(odp.kodeOdp || odp.label)}
                                  className="px-2 py-1 text-[10px] font-bold text-white bg-blue-600 hover:bg-blue-700 rounded transition-colors shadow-sm"
                                >
                                  Pilih
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Map Panel (Right Panel) */}
              <div className={`flex-1 relative flex flex-col min-h-0 bg-slate-100 ${mobileTab === 'list' ? 'hidden lg:flex' : 'flex'}`}>
                <div ref={mapRef} className="w-full h-full relative z-0" />

                {/* Floating Legend Overlay */}
                <div className="absolute top-3 left-3 z-[500] bg-white px-3 py-2.5 rounded-xl border border-slate-200/80 shadow-md text-[11px] font-semibold text-slate-700 space-y-1.5 hidden sm:block">
                  <div
                    onClick={handleCenterCustomer}
                    className="flex items-center gap-2 cursor-pointer hover:text-blue-600 transition-colors"
                    title="Klik untuk pusatkan ke pelanggan"
                  >
                    <span className="w-3 h-3 rounded-full bg-blue-600 border-2 border-white shadow-sm inline-block shrink-0"></span>
                    <span>Lokasi Pelanggan</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-white shadow-sm inline-block shrink-0"></span>
                    <span>ODP Ada Port ({recommendations.filter(o => !o.isFull).length})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-rose-500 border-2 border-white shadow-sm inline-block shrink-0"></span>
                    <span>ODP Port Penuh ({recommendations.filter(o => o.isFull).length})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-0.5 bg-purple-500 border-t-2 border-dashed border-purple-500 inline-block shrink-0"></span>
                    <span>Rute Jalur Kabel</span>
                  </div>
                </div>

                {/* Floating Top-Right Controls Bar (Unified Flex Container - Bebas Tabrakan) */}
                <div className="absolute top-3 right-3 z-[500] flex items-center gap-2">
                  {/* Switcher Tipe Peta */}
                  <div className="flex items-center bg-white p-1 rounded-xl border border-slate-200/90 shadow-md">
                    <button
                      type="button"
                      onClick={() => setBasemapType('streets')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${basemapType === 'streets' ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'}`}
                    >
                      <Icon name="map" size={13} />
                      <span>Peta Jalan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBasemapType('hybrid')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${basemapType === 'hybrid' ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/30' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'}`}
                    >
                      <Icon name="layers" size={13} />
                      <span>Satelit</span>
                    </button>
                  </div>

                  {/* Tombol Pusatkan ke Lokasi Pelanggan */}
                  <button
                    type="button"
                    onClick={handleCenterCustomer}
                    className="px-3 py-2 bg-white/95 hover:bg-white text-slate-700 hover:text-blue-600 rounded-xl border border-slate-200/90 shadow-md transition-all active:scale-95 flex items-center gap-1.5 text-xs font-bold"
                    title="Pusatkan ke Titik Lokasi Pelanggan"
                  >
                    <Icon name="crosshair" size={15} />
                    <span className="hidden sm:inline">Lokasi Pelanggan</span>
                  </button>
                </div>

                {/* Floating Selected ODP Banner at Bottom of Map */}
                {selectedOdp && (
                  <div className="absolute bottom-4 left-4 right-4 z-[500] max-w-xl mx-auto bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xl flex items-center justify-between gap-3 animate-fade">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-xs sm:text-sm text-slate-800 truncate">
                          {selectedOdp.kodeOdp || selectedOdp.label}
                        </span>
                        <span className={`px-2 py-0.5 text-[9px] font-bold rounded-md uppercase ${selectedOdp.isFull ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}`}>
                          {selectedOdp.isFull ? 'Port Full' : 'Port Tersedia'} ({selectedOdp.portTerpakaiNum}/{selectedOdp.kapasitasNum})
                        </span>
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-600 font-medium">
                        <span className="flex items-center gap-1 text-purple-700 font-bold">
                          <Icon name="navigation" size={12} className={isRouting ? 'animate-spin' : ''} />
                          {isRouting ? 'Menghitung jalur kabel...' : realRouteDistance !== null ? `${realRouteDistance} meter (Jalur Kabel)` : `~${selectedOdp.distance} meter (Tarik Lurus)`}
                        </span>
                        <span className="text-slate-400">&bull;</span>
                        <span className="text-slate-500">{toProperCase(selectedOdp.stasiun || '')}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyCode(selectedOdp.kodeOdp || selectedOdp.label)}
                        className="px-3 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors flex items-center gap-1.5"
                      >
                        <Icon name={copiedOdp === (selectedOdp.kodeOdp || selectedOdp.label) ? "check" : "copy"} size={13} className={copiedOdp === (selectedOdp.kodeOdp || selectedOdp.label) ? "text-emerald-600" : ""} />
                        <span>{copiedOdp === (selectedOdp.kodeOdp || selectedOdp.label) ? "Tersalin!" : "Salin Kode"}</span>
                      </button>

                      {onSelectOdp && (
                        <button
                          type="button"
                          onClick={() => onSelectOdp(selectedOdp.kodeOdp || selectedOdp.label)}
                          className="px-3.5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-md shadow-blue-500/20"
                        >
                          Pilih ODP
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* Modal Footer */}
        <div className="p-3 sm:p-4 border-t border-slate-100 bg-white flex items-center justify-between shrink-0">
          <div className="text-xs text-slate-500 hidden sm:flex items-center gap-2">
            <Icon name="info" size={14} className="text-blue-500" />
            <span>Peta Google Maps Streets. Estimasi rute penarikan kabel dropcore dihitung otomatis mengikuti jalur jalan riil (OSRM).</span>
          </div>
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-6 py-2.5 text-xs sm:text-sm font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl shadow-md transition-all active:scale-95 ml-auto"
          >
            Tutup & Kembali ke Detail Pelanggan
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ==========================================
// MODAL FITUR: QUICK SCAN COVERAGE ODP PELANGGAN MENYELURUH
// ==========================================
function QuickScanCoverageModal({
  customers = [],
  allCustomers = [],
  odpData = [],
  initialFilterStatus = [],
  onClose,
  onLocalPelangganUpdate
}) {
  const [optimalRadius, setOptimalRadius] = useState(150); // 150m standar tercover mobile
  const [maxRadius, setMaxRadius] = useState(200); // 200m batas toleransi (151-200m) sesuai mobile
  const [activeTab, setActiveTab] = useState('ALL'); // 'ALL' | 'COVERED' | 'NEARING' | 'OUT_OF_RANGE' | 'PORT_FULL' | 'NO_COORDS'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStation, setSelectedStation] = useState('');
  const [selectedCustomerForMap, setSelectedCustomerForMap] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [isExporting, setIsExporting] = useState(false);
  const [toastMsg, setToastMsg] = useState(null);

  // LAZY ASYNC ON-DEMAND LOADING STATE (TIDAK MEMBEBANI HALAMAN UTAMA)
  const [isScanning, setIsScanning] = useState(true);
  const [scanProgress, setScanProgress] = useState(20);
  const [scanResults, setScanResults] = useState([]);
  const [validOdpCount, setValidOdpCount] = useState(0);

  // Close with Esc
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (selectedCustomerForMap) setSelectedCustomerForMap(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedCustomerForMap, onClose]);

  // Tentukan target pelanggan waiting
  const targetList = useMemo(() => {
    const list = Array.isArray(customers) && customers.length > 0 ? customers : (allCustomers || []);
    return list.filter(item => {
      const rawIkr = String(item.ikr || item.statusIkr || '').trim().toLowerCase();
      const rawAktivasi = String(item.aktivasi || item.statusAktivasi || '').trim().toLowerCase();
      const globalStat = String(getGlobalStatusStr(item)).toUpperCase();
      let finalStatus = 'WAITING';
      if (globalStat.includes('KENDALA')) finalStatus = 'KENDALA';
      else if (rawAktivasi === 'sudah' || rawAktivasi === 'aktif') finalStatus = 'AKTIF';
      else if (rawAktivasi === 'ready to dismantle') finalStatus = 'READY TO DISMANTLE';
      else if (rawAktivasi === 'dismantled' || rawAktivasi === 'dismantle') finalStatus = 'DISMANTLED';
      else if (rawAktivasi === 'suspend') finalStatus = 'SUSPEND';
      else if (rawAktivasi === 'kendala') finalStatus = 'KENDALA';
      else if (rawIkr === 'sudah') finalStatus = 'SUDAH IKR';
      else if (rawIkr === 'belum' || rawIkr === '') finalStatus = 'WAITING';
      else finalStatus = globalStat;
      return finalStatus.includes('WAITING') && (rawIkr === 'belum' || rawIkr === '' || rawIkr !== 'sudah');
    });
  }, [customers, allCustomers]);

  // Haversine formula
  const calculateDist = (lat1, lon1, lat2, lon2) => {
    const R = 6371e3;
    const p1 = (lat1 * Math.PI) / 180;
    const p2 = (lat2 * Math.PI) / 180;
    const dp = ((lat2 - lat1) * Math.PI) / 180;
    const dl = ((lon2 - lon1) * Math.PI) / 180;
    const a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  // ASYNC ON-DEMAND SCAN: Kalkulasi ODP & Haversine hanya dieksekusi setelah modal pop up terbuka
  useEffect(() => {
    setIsScanning(true);
    setScanProgress(30);

    const timer = setTimeout(() => {
      // 1. Parsing ODP valid & hitung port aktif (exclude pelanggan DISMANTLED agar port idle)
      const activeCustMap = {};
      const odpWithCustSet = new Set();
      (allCustomers || []).forEach(p => {
        const keys = [cleanOdpStr(p.odpAktual), cleanOdpStr(p.odp), cleanOdpStr(p.kodeOdp)].filter(Boolean);
        if (keys.length === 0) return;
        keys.forEach(k => odpWithCustSet.add(k));

        const globStat = typeof getGlobalStatusStr === 'function' ? String(getGlobalStatusStr(p)).toUpperCase() : '';
        const rawAkt = String(p.aktivasi || p.statusAktivasi || '').trim().toUpperCase();
        if (globStat === 'DISMANTLED' || rawAkt === 'DISMANTLED' || rawAkt === 'DISMANTLE') return;

        const uniqueKeys = Array.from(new Set(keys));
        uniqueKeys.forEach(k => {
          activeCustMap[k] = (activeCustMap[k] || 0) + 1;
        });
      });

      const parsedOdps = [];
      if (Array.isArray(odpData)) {
        for (let i = 0; i < odpData.length; i++) {
          const o = odpData[i];
          let lat = parseFloat(String(o.latitude || '').trim().replace(',', '.'));
          let lng = parseFloat(String(o.longitude || '').trim().replace(',', '.'));
          if (lat > 0 && lng < 0) { const t = lat; lat = lng; lng = t; }
          if (isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
          const cap = Number(o.kapasitas) || 8;
          const officialKode = o.kodeOdp || o.kode_odp || o['Kode ODP'] || o.label || "";
          const kClean = cleanOdpStr(officialKode);
          const used = odpWithCustSet.has(kClean)
            ? (activeCustMap[kClean] || 0)
            : (Number(o.portTerpakai ?? o.port_terpakai) || 0);
          parsedOdps.push({
            ...o,
            kodeOdp: officialKode,
            kode_odp: officialKode,
            lat,
            lng,
            cap,
            used,
            available: Math.max(0, cap - used),
            isFull: cap > 0 && used >= cap
          });
        }
      }
      setValidOdpCount(parsedOdps.length);
      setScanProgress(70);

      // 2. Hitung jarak Haversine ke seluruh ODP
      const results = targetList.map(cust => {
        let lat = parseFloat(String(cust.latitude || '').trim().replace(',', '.'));
        let lng = parseFloat(String(cust.longitude || '').trim().replace(',', '.'));
        if (lat > 0 && lng < 0) { const t = lat; lat = lng; lng = t; }
        const hasCoords = !isNaN(lat) && !isNaN(lng) && (lat !== 0 || lng !== 0) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

        if (!hasCoords) {
          return {
            customer: cust,
            hasCoords: false,
            status: 'NO_COORDS',
            statusLabel: 'Tanpa Titik GPS',
            statusColor: 'slate',
            nearestOdp: null,
            nearestAvailableOdp: null,
            primaryOdp: null,
            distance: null,
            allNearOdps: []
          };
        }

        let closestOdp = null;
        let minDistance = Infinity;
        let closestAvailableOdp = null;
        let minAvailableDist = Infinity;
        const allNearOdps = [];

        for (let i = 0; i < parsedOdps.length; i++) {
          const odp = parsedOdps[i];
          const dist = calculateDist(lat, lng, odp.lat, odp.lng);

          if (dist < minDistance) {
            minDistance = dist;
            closestOdp = { ...odp, distance: Math.round(dist) };
          }

          if (!odp.isFull && dist < minAvailableDist) {
            minAvailableDist = dist;
            closestAvailableOdp = { ...odp, distance: Math.round(dist) };
          }

          if (dist <= maxRadius * 2) {
            allNearOdps.push({ ...odp, distance: Math.round(dist) });
          }
        }

        allNearOdps.sort((a, b) => a.distance - b.distance);

        let primaryOdp = null;
        if (closestAvailableOdp && closestAvailableOdp.distance <= maxRadius) {
          primaryOdp = closestAvailableOdp;
        } else {
          primaryOdp = closestOdp;
        }

        const effectiveDist = primaryOdp ? primaryOdp.distance : Infinity;
        let status = 'OUT_OF_RANGE';
        let statusLabel = 'Di Luar Jangkauan';
        let statusColor = 'rose';

        if (effectiveDist <= optimalRadius) {
          if (primaryOdp && !primaryOdp.isFull) {
            status = 'COVERED';
            statusLabel = 'Tercover';
            statusColor = 'emerald';
          } else {
            status = 'PORT_FULL';
            statusLabel = 'Port Penuh';
            statusColor = 'amber';
          }
        } else if (effectiveDist <= maxRadius) {
          status = 'NEARING';
          statusLabel = 'Toleransi';
          statusColor = 'amber';
        } else {
          status = 'OUT_OF_RANGE';
          statusLabel = effectiveDist !== Infinity ? 'Di Luar Coverage' : 'Tidak Tercover';
          statusColor = 'rose';
        }

        return {
          customer: cust,
          hasCoords: true,
          lat,
          lng,
          status,
          statusLabel,
          statusColor,
          nearestOdp: closestOdp,
          nearestAvailableOdp: closestAvailableOdp,
          primaryOdp,
          distance: effectiveDist !== Infinity ? effectiveDist : null,
          allNearOdps: allNearOdps.slice(0, 3)
        };
      });

      setScanResults(results);
      setScanProgress(100);
      setTimeout(() => {
        setIsScanning(false);
      }, 120);
    }, 50);

    return () => clearTimeout(timer);
  }, [targetList, odpData, allCustomers, optimalRadius, maxRadius]);

  // Statistik Ringkasan
  const stats = useMemo(() => {
    const total = scanResults.length;
    const covered = scanResults.filter(r => r.status === 'COVERED').length;
    const nearing = scanResults.filter(r => r.status === 'NEARING').length;
    const outOfRange = scanResults.filter(r => r.status === 'OUT_OF_RANGE').length;
    const portFull = scanResults.filter(r => r.status === 'PORT_FULL').length;
    const noCoords = scanResults.filter(r => r.status === 'NO_COORDS').length;
    const withCoords = total - noCoords;
    const coveredPct = withCoords > 0 ? Math.round((covered / withCoords) * 100) : 0;
    return { total, covered, nearing, outOfRange, portFull, noCoords, coveredPct };
  }, [scanResults]);

  // Filter Stasiun Unik dari Hasil
  const stationOptions = useMemo(() => {
    const set = new Set();
    scanResults.forEach(r => {
      const st = r.customer?.stasiun;
      if (st) set.add(toProperCase(st));
    });
    return Array.from(set).sort();
  }, [scanResults]);

  // Filter Hasil untuk Tampilan Tabel
  const filteredResults = useMemo(() => {
    return scanResults.filter(item => {
      if (activeTab === 'COVERED' && item.status !== 'COVERED') return false;
      if (activeTab === 'NEARING' && item.status !== 'NEARING') return false;
      if (activeTab === 'OUT_OF_RANGE' && item.status !== 'OUT_OF_RANGE') return false;
      if (activeTab === 'PORT_FULL' && item.status !== 'PORT_FULL') return false;
      if (activeTab === 'NO_COORDS' && item.status !== 'NO_COORDS') return false;

      if (selectedStation) {
        const cStation = toProperCase(item.customer?.stasiun || '');
        if (cStation !== selectedStation) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const c = item.customer;
        const matchName = String(c?.namaPelanggan || '').toLowerCase().includes(q);
        const matchId = String(c?.idPelanggan || '').toLowerCase().includes(q);
        const matchAddr = String(c?.alamat || '').toLowerCase().includes(q);
        const matchOdp = String(item.primaryOdp?.kodeOdp || item.primaryOdp?.kode_odp || item.primaryOdp?.label || '').toLowerCase().includes(q);
        if (!matchName && !matchId && !matchAddr && !matchOdp) return false;
      }

      return true;
    });
  }, [scanResults, activeTab, selectedStation, searchQuery]);

  // Handler Salin Rekomendasi
  const handleCopy = (r) => {
    const c = r.customer;
    let text = `[ID: ${c?.idPelanggan || '-'}] ${c?.namaPelanggan || '-'}\nAlamat: ${c?.alamat || '-'}\nStasiun: ${c?.stasiun || '-'}`;
    if (r.primaryOdp) {
      const codeStr = r.primaryOdp.kodeOdp || r.primaryOdp.kode_odp || r.primaryOdp.label;
      text += `\nODP Terdekat: ${codeStr} (${r.distance}m)\nPort: ${r.primaryOdp.available}/${r.primaryOdp.cap} sisa\nStatus: ${r.statusLabel}`;
    } else {
      text += `\nStatus: ${r.statusLabel}`;
    }
    navigator.clipboard.writeText(text);
    setCopiedId(c?.idPelanggan);
    setToastMsg(`Data rekomendasi ${c?.idPelanggan} disalin!`);
    setTimeout(() => {
      setCopiedId(null);
      setToastMsg(null);
    }, 2500);
  };

  // Handler Ekspor Excel Laporan Quick Scan
  const handleExportExcelScan = () => {
    setIsExporting(true);
    setTimeout(() => {
      try {
        const rows = filteredResults.map((r, idx) => {
          const c = r.customer;
          const odp = r.primaryOdp;
          const altOdp = r.allNearOdps && r.allNearOdps[1];
          return {
            "No": idx + 1,
            "ID Pelanggan": c?.idPelanggan || '',
            "Nama Pelanggan": c?.namaPelanggan || '',
            "Telepon": c?.nomorHp || '',
            "Alamat": c?.alamat || '',
            "Stasiun": c?.stasiun || '',
            "Status Registrasi": c?.aktivasi || c?.statusAktivasi || 'WAITING',
            "Latitude": r.lat || c?.latitude || '',
            "Longitude": r.lng || c?.longitude || '',
            "Status Coverage": r.status === 'COVERED' ? `TERCOVER (${r.distance}m)` :
              r.status === 'NEARING' ? `MENDEKATI (${r.distance}m)` :
                r.status === 'PORT_FULL' ? `PORT PENUH (${r.distance}m)` :
                  r.status === 'NO_COORDS' ? 'TANPA TITIK GPS' : `DI LUAR JANGKAUAN (${r.distance || '>500'}m)`,
            "ODP Terdekat": odp ? (odp.kodeOdp || odp.kode_odp || odp.label) : '-',
            "Jarak ODP (m)": r.distance !== null ? r.distance : '-',
            "Port Sisa": odp ? `${odp.available}/${odp.cap}` : '-',
            "Tahap ODP": odp?.tahap_pembangunan || odp?.tahapPembangunan || '-',
            "Alternatif ODP 2": altOdp ? (altOdp.kodeOdp || altOdp.kode_odp || altOdp.label) : '-',
            "Jarak ODP 2 (m)": altOdp ? altOdp.distance : '-'
          };
        });

        const ws = XLSX.utils.json_to_sheet(rows);
        const colWidths = [
          { wch: 6 }, { wch: 14 }, { wch: 25 }, { wch: 15 },
          { wch: 35 }, { wch: 14 }, { wch: 18 }, { wch: 15 },
          { wch: 15 }, { wch: 24 }, { wch: 28 }, { wch: 14 },
          { wch: 14 }, { wch: 22 }, { wch: 28 }, { wch: 14 }
        ];
        ws['!cols'] = colWidths;

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Quick Scan Coverage");
        const todayStr = new Date().toISOString().substring(0, 10);
        const fileName = `Quick_Scan_Coverage_${todayStr}.xlsx`;
        XLSX.writeFile(wb, fileName);
        setToastMsg("Laporan Excel berhasil diunduh!");
        setTimeout(() => setToastMsg(null), 3000);
      } catch (err) {
        console.error("Gagal ekspor scan:", err);
        alert("Gagal ekspor: " + err.message);
      } finally {
        setIsExporting(false);
      }
    }, 50);
  };

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/70 animate-fade">
      {/* Toast Alert */}
      {toastMsg && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[110] bg-slate-900 text-white text-xs sm:text-sm font-bold px-4 py-2.5 rounded-full shadow-2xl flex items-center gap-2 border border-slate-700 animate-dropdown">
          <Icon name="check" size={15} className="text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl xl:max-w-7xl max-h-[94vh] flex flex-col relative z-10 animate-modal overflow-hidden border border-slate-100">
        {/* HEADER MODAL */}
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/80 flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-indigo-700 text-white flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0">
              <Icon name="radar" size={22} className="animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-slate-800">
                  Quick Scan Coverage Alpro & ODP
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {targetList.length} Pelanggan
                </span>
                {validOdpCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {validOdpCount} Titik ODP Aktif
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-medium truncate mt-0.5">
                Scan cepat jarak pelanggan ke ODP terdekat dan status ketersediaan port alpro jaringan
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap self-end md:self-center shrink-0">

            {/* Radius Selector */}
            <div className="flex items-center gap-1 bg-white border border-slate-200 px-2 py-1 rounded-xl shadow-sm text-xs">
              <span className="text-[11px] font-bold text-slate-400 mr-1 hidden sm:inline">Radius Max:</span>
              {[150, 200, 300, 500].map(r => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setOptimalRadius(r === 500 ? 300 : 150);
                    setMaxRadius(r);
                  }}
                  className={`px-2 py-0.5 rounded-lg font-bold transition-all text-xs cursor-pointer ${maxRadius === r ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}
                >
                  {r}m
                </button>
              ))}
            </div>

            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer"
              title="Tutup (Esc)"
            >
              <Icon name="x" size={20} />
            </button>
          </div>
        </div>
        {/* BODY MODAL: ON-DEMAND SCAN LOADER ATAU HASIL SCAN */}
        {isScanning ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 sm:p-14 bg-slate-50/50 min-h-[380px] select-none">
            <div className="relative w-20 h-20 flex items-center justify-center mb-4">
              <div className="absolute inset-0 rounded-full bg-indigo-500/20 animate-ping"></div>
              <div className="absolute inset-2 rounded-full bg-blue-500/20 animate-pulse"></div>
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-indigo-700 text-white flex items-center justify-center shadow-lg shadow-indigo-500/30">
                <Icon name="radar" size={26} className="animate-spin" />
              </div>
            </div>
            <h3 className="text-sm sm:text-base font-black text-slate-800 tracking-tight mb-1">
              Memindai Jaringan & Jarak Alpro ODP...
            </h3>
            <p className="text-xs text-slate-500 text-center max-w-sm">
              Menghitung jarak Haversine {targetList.length} pelanggan Waiting terhadap titik ODP secara on-demand saat pop-up dibuka.
            </p>
            <div className="w-56 bg-slate-200 rounded-full h-1.5 overflow-hidden mt-4">
              <div
                className="bg-gradient-to-r from-blue-600 to-indigo-600 h-full rounded-full transition-all duration-300"
                style={{ width: `${scanProgress}%` }}
              ></div>
            </div>
            <span className="text-[10px] font-mono font-bold text-indigo-600 mt-2">
              Kalkulasi On-Demand... {scanProgress}%
            </span>
          </div>
        ) : (
          <>
            {/* METRICS DASHBOARD (6 KARTU) */}
            <div className="p-3 sm:p-4 bg-slate-50/50 border-b border-slate-100 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3 shrink-0">
              {/* Card 1: Total */}
              <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                  <Icon name="users" size={13} className="text-blue-500" /> Total Discan
                </span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xl font-black text-slate-800">{stats.total}</span>
                  <span className="text-[10px] text-slate-400 font-medium">Pelanggan</span>
                </div>
              </div>

              {/* Card 2: Tercover */}
              <div className="bg-emerald-50/60 p-3 rounded-xl border border-emerald-200 shadow-sm flex flex-col justify-between">
                <span className="text-[11px] font-bold text-emerald-800 flex items-center gap-1.5">
                  <Icon name="check-circle" size={13} className="text-emerald-600" /> Tercover
                </span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xl font-black text-emerald-700">{stats.covered}</span>
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                    {stats.coveredPct}%
                  </span>
                </div>
                <span className="text-[9px] text-emerald-600 mt-0.5">Jarak &le; {optimalRadius}m &amp; Ada Port</span>
              </div>

              {/* Card 3: Toleransi */}
              <div className="bg-amber-50/60 p-3 rounded-xl border border-amber-200 shadow-sm flex flex-col justify-between">
                <span className="text-[11px] font-bold text-amber-800 flex items-center gap-1.5">
                  <Icon name="alert-triangle" size={13} className="text-amber-600" /> Toleransi
                </span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xl font-black text-amber-700">{stats.nearing}</span>
                  <span className="text-[10px] text-amber-700 font-medium">Pelanggan</span>
                </div>
                <span className="text-[9px] text-amber-600 mt-0.5">
                  {optimalRadius === maxRadius ? `Mode ketat (≤ ${maxRadius}m)` : `Jarak ${optimalRadius + 1}m - ${maxRadius}m`}
                </span>
              </div>

              {/* Card 4: Di Luar Coverage */}
              <div className="bg-rose-50/60 p-3 rounded-xl border border-rose-200 shadow-sm flex flex-col justify-between">
                <span className="text-[11px] font-bold text-rose-800 flex items-center gap-1.5">
                  <Icon name="x-circle" size={13} className="text-rose-600" /> Di Luar Coverage
                </span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xl font-black text-rose-700">{stats.outOfRange}</span>
                  <span className="text-[10px] text-rose-700 font-medium">Pelanggan</span>
                </div>
                <span className="text-[9px] text-rose-600 mt-0.5">Jarak &gt; {maxRadius}m dari ODP</span>
              </div>

              {/* Card 5: Port Penuh */}
              <div className="bg-purple-50/60 p-3 rounded-xl border border-purple-200 shadow-sm flex flex-col justify-between">
                <span className="text-[11px] font-bold text-purple-800 flex items-center gap-1.5">
                  <Icon name="slash" size={13} className="text-purple-600" /> Port Penuh
                </span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xl font-black text-purple-700">{stats.portFull}</span>
                  <span className="text-[10px] text-purple-700 font-medium">Pelanggan</span>
                </div>
                <span className="text-[9px] text-purple-600 mt-0.5">ODP dekat tapi 8/8 penuh</span>
              </div>

              {/* Card 6: Tanpa Titik GPS */}
              <div className="bg-slate-100 p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
                <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                  <Icon name="map-pin" size={13} className="text-slate-500" /> Tanpa GPS
                </span>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-xl font-black text-slate-700">{stats.noCoords}</span>
                  <span className="text-[10px] text-slate-500 font-medium">Pelanggan</span>
                </div>
                <span className="text-[9px] text-slate-500 mt-0.5">Perlu input koordinat</span>
              </div>
            </div>

            {/* TOOLBAR TABS & SEARCH */}
            <div className="p-3 border-b border-slate-100 bg-white flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between shrink-0">
              {/* TAB BUTTONS */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
                <button
                  type="button"
                  onClick={() => setActiveTab('ALL')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${activeTab === 'ALL' ? 'bg-slate-800 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  <Icon name="layers" size={13} className={activeTab === 'ALL' ? 'text-white' : 'text-slate-500'} />
                  <span>Semua ({stats.total})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('COVERED')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${activeTab === 'COVERED' ? 'bg-emerald-600 text-white shadow-sm' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}
                >
                  <Icon name="check-circle" size={13} className={activeTab === 'COVERED' ? 'text-white' : 'text-emerald-600'} />
                  <span>Tercover ({stats.covered})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('NEARING')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${activeTab === 'NEARING' ? 'bg-amber-600 text-white shadow-sm' : 'bg-amber-50 text-amber-700 hover:bg-amber-100'}`}
                >
                  <Icon name="alert-triangle" size={13} className={activeTab === 'NEARING' ? 'text-white' : 'text-amber-600'} />
                  <span>Toleransi ({stats.nearing})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('OUT_OF_RANGE')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${activeTab === 'OUT_OF_RANGE' ? 'bg-rose-600 text-white shadow-sm' : 'bg-rose-50 text-rose-700 hover:bg-rose-100'}`}
                >
                  <Icon name="x-circle" size={13} className={activeTab === 'OUT_OF_RANGE' ? 'text-white' : 'text-rose-600'} />
                  <span>Di Luar Coverage ({stats.outOfRange})</span>
                </button>
                {stats.portFull > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('PORT_FULL')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${activeTab === 'PORT_FULL' ? 'bg-purple-600 text-white shadow-sm' : 'bg-purple-50 text-purple-700 hover:bg-purple-100'}`}
                  >
                    <Icon name="slash" size={13} className={activeTab === 'PORT_FULL' ? 'text-white' : 'text-purple-600'} />
                    <span>Port Penuh ({stats.portFull})</span>
                  </button>
                )}
                {stats.noCoords > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('NO_COORDS')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${activeTab === 'NO_COORDS' ? 'bg-slate-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >
                    <Icon name="map-pin" size={13} className={activeTab === 'NO_COORDS' ? 'text-white' : 'text-slate-500'} />
                    <span>Tanpa GPS ({stats.noCoords})</span>
                  </button>
                )}
              </div>

              {/* SEARCH BOX & STASIUN FILTER */}
              <div className="flex items-center gap-2">
                {stationOptions.length > 1 && (
                  <select
                    value={selectedStation}
                    onChange={(e) => setSelectedStation(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer max-w-[140px]"
                  >
                    <option value="">Semua Stasiun</option>
                    {stationOptions.map(st => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                )}

                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus-within:ring-2 focus-within:ring-indigo-500/20 focus-within:border-indigo-500 transition-all flex-1 min-w-[160px]">
                  <Icon name="search" size={13} className="text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari ID, nama, alamat, ODP..."
                    className="w-full bg-transparent border-none outline-none text-slate-800 placeholder-slate-400 text-xs"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <Icon name="x" size={13} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* TABEL DATA HASIL SCAN */}
            <div className="flex-1 overflow-auto p-3 sm:p-4 bg-slate-50/30">
              <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200/80 text-slate-600 font-black uppercase tracking-wider text-[10px]">
                      <th className="py-3 px-3 text-center w-12">No</th>
                      <th className="py-3 px-3.5 min-w-[180px]">Pelanggan</th>
                      <th className="py-3 px-3.5 min-w-[200px]">Alamat & GPS</th>
                      <th className="py-3 px-3.5 min-w-[150px]">Status Coverage</th>
                      <th className="py-3 px-3.5 min-w-[200px]">Rekomendasi ODP Terdekat</th>
                      <th className="py-3 px-3.5 min-w-[160px]">Alternatif ODP 2</th>
                      <th className="py-3 px-3 text-center w-28">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {filteredResults.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-400">
                          <Icon name="search" size={32} className="mx-auto mb-2 opacity-40" />
                          <p className="font-bold text-sm text-slate-600">Tidak ada pelanggan sesuai filter</p>
                          <p className="text-xs text-slate-400 mt-0.5">Coba ubah filter kategori atau kata kunci pencarian</p>
                        </td>
                      </tr>
                    ) : (
                      filteredResults.map((r, idx) => {
                        const c = r.customer;
                        const odp = r.primaryOdp;
                        const altOdp = r.allNearOdps && r.allNearOdps[1];
                        const isCopied = copiedId === c?.idPelanggan;

                        return (
                          <tr key={c?.idPelanggan || idx} className="hover:bg-indigo-50/40 transition-colors">
                            <td className="py-3 px-3 text-center font-bold text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="py-3 px-3.5">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded text-[11px]">
                                  {c?.idPelanggan || '-'}
                                </span>
                                {c?.stasiun && (
                                  <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded uppercase">
                                    {toProperCase(c.stasiun)}
                                  </span>
                                )}
                              </div>
                              <div className="font-bold text-slate-800 mt-1 truncate max-w-[180px]">
                                {c?.namaPelanggan || '-'}
                              </div>
                              {c?.nomorHp && (
                                <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1 mt-0.5">
                                  <Icon name="phone" size={10} className="text-slate-400" />
                                  <span>{c.nomorHp}</span>
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3.5">
                              <div className="text-slate-600 text-xs line-clamp-2 max-w-[220px]" title={c?.alamat}>
                                {c?.alamat || '-'}
                              </div>
                              {r.hasCoords ? (
                                <div className="flex items-center gap-1 text-[10px] text-slate-400 font-mono mt-1">
                                  <Icon name="map-pin" size={10} className="text-blue-500 shrink-0" />
                                  <span>{r.lat.toFixed(5)}, {r.lng.toFixed(5)}</span>
                                  <a
                                    href={`https://www.google.com/maps?q=${r.lat},${r.lng}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-blue-600 hover:text-blue-800 ml-1"
                                    title="Buka di Google Maps"
                                  >
                                    <Icon name="external-link" size={10} />
                                  </a>
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded mt-1">
                                  <Icon name="alert-triangle" size={10} /> Belum ada titik GPS
                                </span>
                              )}
                            </td>

                            <td className="py-3 px-3.5">
                              {r.status === 'COVERED' && (
                                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <Icon name="check-circle" size={13} className="text-emerald-600 shrink-0" />
                                  <span>Tercover ({r.distance}m)</span>
                                </div>
                              )}
                              {r.status === 'NEARING' && (
                                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  <Icon name="alert-triangle" size={13} className="text-amber-600 shrink-0" />
                                  <span>Mendekati ({r.distance}m)</span>
                                </div>
                              )}
                              {r.status === 'OUT_OF_RANGE' && (
                                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                  <Icon name="x-circle" size={13} className="text-rose-600 shrink-0" />
                                  <span>{r.distance ? `Jauh (${r.distance}m)` : 'Tidak Tercover'}</span>
                                </div>
                              )}
                              {r.status === 'PORT_FULL' && (
                                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                  <Icon name="slash" size={13} className="text-purple-600 shrink-0" />
                                  <span>Port Penuh ({r.distance}m)</span>
                                </div>
                              )}
                              {r.status === 'NO_COORDS' && (
                                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-500 border border-slate-200">
                                  <Icon name="map-pin" size={13} className="text-slate-400 shrink-0" />
                                  <span>Tanpa GPS</span>
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3.5">
                              {odp ? (
                                <div>
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-mono font-black text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded text-xs select-all">
                                      {odp.kodeOdp || odp.kode_odp || odp.label}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                                    <span className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                                      <Icon name="navigation" size={11} className="text-slate-400" />
                                      <span>Jarak: <strong className="text-slate-900">{r.distance}m</strong></span>
                                    </span>
                                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1 ${odp.available > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                                      <Icon name={odp.available > 0 ? "check" : "slash"} size={10} className={odp.available > 0 ? "text-emerald-600" : "text-rose-600"} />
                                      <span>{odp.available > 0 ? `${odp.available}/${odp.cap} Port Sisa` : `Penuh (0/${odp.cap})`}</span>
                                    </span>
                                  </div>
                                  {(odp.tahap_pembangunan || odp.tahapPembangunan) && (
                                    <div className="text-[10px] text-slate-400 truncate max-w-[190px] mt-0.5">
                                      Tahap: {odp.tahap_pembangunan || odp.tahapPembangunan}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400 text-xs italic">-</span>
                              )}
                            </td>

                            <td className="py-3 px-3.5">
                              {altOdp ? (
                                <div>
                                  <div className="font-mono font-bold text-slate-800 text-xs truncate max-w-[190px] select-all" title={altOdp.kodeOdp || altOdp.kode_odp || altOdp.label}>
                                    {altOdp.kodeOdp || altOdp.kode_odp || altOdp.label}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5">
                                    Jarak: <strong>{altOdp.distance}m</strong> ({altOdp.available > 0 ? `${altOdp.available}/${altOdp.cap} Port` : 'Penuh'})
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-400 text-xs italic">-</span>
                              )}
                            </td>

                            <td className="py-3 px-3 text-center">
                              <div className="flex items-center justify-center gap-1">
                                {r.hasCoords && (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedCustomerForMap(c)}
                                    className="p-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg transition-colors cursor-pointer"
                                    title="Buka Peta Coverage GIS & Rute Kabel"
                                  >
                                    <Icon name="map" size={14} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleCopy(r)}
                                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${isCopied ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}`}
                                  title="Salin Rangkuman Rekomendasi"
                                >
                                  <Icon name={isCopied ? "check" : "copy"} size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* FOOTER MODAL */}
        <div className="p-3.5 sm:p-4 border-t border-slate-100 bg-white flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 text-center sm:text-left">
            {isScanning ? (
              <span className="text-slate-400 italic flex items-center gap-1.5 justify-center sm:justify-start">
                <Icon name="loader-2" size={13} className="animate-spin text-indigo-600" /> Sedang memproses kalkulasi jaringan...
              </span>
            ) : (
              <>
                Menampilkan <strong className="text-slate-800">{filteredResults.length}</strong> dari{' '}
                <strong className="text-slate-800">{targetList.length}</strong> pelanggan hasil scan.
                {stats.covered > 0 && (
                  <span className="ml-1 text-emerald-700 font-bold hidden md:inline">
                    {'\u2022'} {stats.covered} pelanggan siap diproses penarikan jaringan!
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={handleExportExcelScan}
              disabled={isScanning || isExporting || filteredResults.length === 0}
              className="flex-1 sm:flex-none px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Icon name={isExporting ? "clock" : "download"} size={15} className={isExporting ? 'animate-spin' : ''} />
              <span>{isExporting ? 'Mengekspor...' : 'Unduh Laporan Excel'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>

      {/* POPUP PETA DETAIL (DI ATAS QUICK SCAN MODAL) */}
      {selectedCustomerForMap && (
        <CustomerCoverageModal
          customer={selectedCustomerForMap}
          odpData={odpData}
          onClose={() => setSelectedCustomerForMap(null)}
        />
      )}
    </div>,
    document.body
  );
}

export { CustomerCoverageModal, QuickScanCoverageModal };
export default CustomerCoverageModal;
