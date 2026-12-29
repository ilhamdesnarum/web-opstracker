import React, { useState, useEffect, useRef, useMemo } from 'react';
import { toProperCase } from '../utils';
import Icon from './Icon';
import MobileBottomSheet from './MobileBottomSheet';
import coverageBoundaries from '../data/coverageBoundaries.json';
import { fetchLiveCoverageBoundaries } from '../services/coverageService.js';

function CoverageGISView({ data, targetCoords }) {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const markerLayerRef = useRef(null);
  const userLayerRef = useRef(null);
  const lineLayerRef = useRef(null);
  const boundaryLayerRef = useRef(null);

  const [showBoundaries, setShowBoundaries] = useState(true);
  const [boundaries, setBoundaries] = useState(() => {
    try {
      const stored = localStorage.getItem('starlite_live_coverage_cache');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed.data) && parsed.data.length > 0) {
          return parsed.data;
        }
      }
    } catch (_e) {}
    return coverageBoundaries || [];
  });
  const [isLiveCoverage, setIsLiveCoverage] = useState(() => {
    try {
      const stored = localStorage.getItem('starlite_live_coverage_cache');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed.data) && parsed.data.length > 0) {
          return true;
        }
      }
    } catch (_e) {}
    return false;
  });
  const [isSyncingCoverage, setIsSyncingCoverage] = useState(false);
  const [lastCoverageSync, setLastCoverageSync] = useState(() => {
    try {
      const stored = localStorage.getItem('starlite_live_coverage_cache');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.timestamp) return new Date(parsed.timestamp);
      }
    } catch (_e) {}
    return null;
  });

  // Auto-fetch Live Coverage Boundary dari API Partner saat mount
  useEffect(() => {
    let isMounted = true;
    const loadLiveCoverage = async () => {
      setIsSyncingCoverage(true);
      try {
        const res = await fetchLiveCoverageBoundaries(false);
        if (isMounted && res && res.data && res.data.length > 0) {
          setBoundaries(res.data);
          setIsLiveCoverage(!!res.isLive);
          if (res.lastSync) setLastCoverageSync(res.lastSync);
        }
      } catch (err) {
        console.warn("Coverage fetch error:", err);
      } finally {
        if (isMounted) setIsSyncingCoverage(false);
      }
    };
    loadLiveCoverage();
    return () => { isMounted = false; };
  }, []);

  const handleRefreshCoverage = async () => {
    setIsSyncingCoverage(true);
    try {
      const res = await fetchLiveCoverageBoundaries(true);
      if (res && res.data && res.data.length > 0) {
        setBoundaries(res.data);
        setIsLiveCoverage(!!res.isLive);
        if (res.lastSync) setLastCoverageSync(res.lastSync);
      }
    } catch (err) {
      console.warn("Coverage refresh error:", err);
    } finally {
      setIsSyncingCoverage(false);
    }
  };

  const [gmapsLink, setGmapsLink] = useState('');
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');
  const [searchRadius, setSearchRadius] = useState(500);
  const [errorMsg, setErrorMsg] = useState('');

  const [userLocation, setUserLocation] = useState(null);
  const [recommendations, setRecommendations] = useState([]);

  const [selectedOdp, setSelectedOdp] = useState(null);
  const [realRouteDistance, setRealRouteDistance] = useState(null);

  // --- FITUR CERDAS: LEGENDA & FILTER STASIUN ---
  const [selectedStations, setSelectedStations] = useState(new Set());
  const [hasInitializedStations, setHasInitializedStations] = useState(false);
  const [smartRadiusOnly, setSmartRadiusOnly] = useState(true);
  const [isLegendOpen, setIsLegendOpen] = useState(false);
  const [filterStationSearch, setFilterStationSearch] = useState('');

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

  // Pre-parse koordinat dan properti ODP satu kali (O(1) properties)
  const parsedOdps = useMemo(() => {
    const rawList = data?.odpData || [];
    const result = [];
    for (let i = 0; i < rawList.length; i++) {
      const odp = rawList[i];
      if (!odp) continue;
      const lat = odp.latitude ? parseFloat(String(odp.latitude).trim().replace(',', '.')) : NaN;
      const lng = odp.longitude ? parseFloat(String(odp.longitude).trim().replace(',', '.')) : NaN;
      const hasCoords = !isNaN(lat) && !isNaN(lng);
      const cap = Number(odp.kapasitas) || 0;
      const used = Number(odp.portTerpakai) || 0;
      const isFull = cap > 0 && used >= cap;
      const available = Math.max(0, cap - used);
      const stasiunProper = toProperCase(odp.stasiun || 'Tanpa Stasiun');
      const displayTitle = odp.kodeOdp || odp.label || 'Nama ODP Kosong';

      result.push({
        ...odp,
        _lat: lat,
        _lng: lng,
        _hasCoords: hasCoords,
        _cap: cap,
        _used: used,
        _isFull: isFull,
        _available: available,
        _stasiunProper: stasiunProper,
        _displayTitle: displayTitle
      });
    }
    return result;
  }, [data?.odpData]);

  // Daftar stasiun unik beserta jumlah ODP
  const availableStations = useMemo(() => {
    const map = new Map();
    parsedOdps.forEach(o => {
      map.set(o._stasiunProper, (map.get(o._stasiunProper) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [parsedOdps]);

  // Default: Tampilkan boundary coverage saja diawal, titik ODP dipilih manual via filter stasiun
  useEffect(() => {
    if (availableStations.length > 0 && !hasInitializedStations) {
      setSelectedStations(new Set()); // Kosong secara default agar hanya coverage yang tampil diawal
      setHasInitializedStations(true);
    }
  }, [availableStations, hasInitializedStations]);

  // Daftar ODP yang aktif dan tampil di peta (Fitur Cerdas Ringan & Cepat)
  const visibleOdps = useMemo(() => {
    if (parsedOdps.length === 0) return [];

    let list = parsedOdps;

    // 1. Filter Stasiun (Checklist Stasiun)
    if (selectedStations.size < availableStations.length) {
      list = list.filter(odp => selectedStations.has(odp._stasiunProper));
    }

    // 2. Mode Cerdas Radius Terdekat:
    // Jika ada lokasi pelanggan (userLocation) dan smartRadiusOnly aktif,
    // HANYA tampilkan ODP dalam radius (default 500m) dengan bounding-box filter cepat!
    if (userLocation && smartRadiusOnly) {
      const maxDist = Number(searchRadius) || 500;
      const maxDeltaDeg = (maxDist + 50) / 111000;
      const uLat = userLocation.lat;
      const uLng = userLocation.lng;

      return list.filter(odp => {
        if (!odp._hasCoords) return false;
        if (Math.abs(odp._lat - uLat) > maxDeltaDeg || Math.abs(odp._lng - uLng) > maxDeltaDeg) {
          return false;
        }
        const dist = calculateDistance(uLat, uLng, odp._lat, odp._lng);
        return dist <= maxDist;
      });
    }

    return list;
  }, [parsedOdps, selectedStations, availableStations.length, userLocation, smartRadiusOnly, searchRadius]);

  useEffect(() => {
    if (window.L && mapRef.current && !mapInstance.current) {
      mapInstance.current = window.L.map(mapRef.current, { preferCanvas: true }).setView([-6.957, 110.252], 13);

      const googleStreets = window.L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
        attribution: '&copy; Google Maps',
        maxZoom: 20,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
      });
      const googleHybrid = window.L.tileLayer('https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
        attribution: '&copy; Google Maps',
        maxZoom: 20,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
      });
      const osmLayer = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19
      });

      googleStreets.addTo(mapInstance.current);

      window.L.control.layers({
        "Peta Jalan (Cepat & Ringan)": googleStreets,
        "Satelit / Hybrid": googleHybrid,
        "OpenStreetMap": osmLayer
      }, null, { position: 'topright' }).addTo(mapInstance.current);

      setTimeout(() => { if (mapInstance.current) mapInstance.current.invalidateSize(); }, 250);
    }
    return () => {
      if (mapInstance.current) { mapInstance.current.remove(); mapInstance.current = null; }
    };
  }, []);

  useEffect(() => {
    if (!mapInstance.current || !window.L) return;
    if (markerLayerRef.current) mapInstance.current.removeLayer(markerLayerRef.current);
    markerLayerRef.current = window.L.layerGroup().addTo(mapInstance.current);

    const L = window.L;
    visibleOdps.forEach(odp => {
      if (odp._hasCoords) {
        const markerHtml = `<div style="background-color: ${odp._isFull ? '#ef4444' : '#10b981'}; width: 14px; height: 14px; border-radius: 50%; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.4); cursor: pointer;"></div>`;
        const customIcon = L.divIcon({ html: markerHtml, className: '', iconSize: [14, 14], iconAnchor: [7, 7] });

        const marker = L.marker([odp._lat, odp._lng], { icon: customIcon });

        // Lazy popup binding agar DOM tidak terbebani ribuan string popup sekaligus
        marker.bindPopup(() => `
          <div style="font-family: 'Inter', sans-serif; padding: 3px; min-width: 140px;">
            <strong style="font-size:12px; color:#1e293b; display: block; margin-bottom: 2px;">${odp._displayTitle}</strong>
            <span style="font-size:10px; color:#64748b;">Stasiun: ${odp._stasiunProper}</span><br/>
            <div style="margin-top: 6px; padding: 3px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; color: white; background-color: ${odp._isFull ? '#ef4444' : '#10b981'}; display: inline-block;">
              ${odp._isFull ? 'FULL' : 'TERSEDIA'} (${odp._used}/${odp._cap})
            </div>
          </div>
        `);

        marker.on('click', () => {
          setSelectedOdp(odp);
          setRealRouteDistance(null);
        });

        markerLayerRef.current.addLayer(marker);
      }
    });
  }, [visibleOdps]);

  // --- LAYER BOUNDARY COVERAGE (DARI API PARTNER / FALLBACK JSON) ---
  useEffect(() => {
    if (!mapInstance.current || !window.L) return;

    if (boundaryLayerRef.current) {
      mapInstance.current.removeLayer(boundaryLayerRef.current);
      boundaryLayerRef.current = null;
    }

    if (!showBoundaries) return;

    boundaryLayerRef.current = window.L.layerGroup().addTo(mapInstance.current);

    (boundaries || []).forEach(feat => {
      if (!feat.coordinates || feat.coordinates.length === 0) return;

      const polygon = window.L.polygon(feat.coordinates, {
        color: '#0284c7',
        weight: 2,
        fillColor: '#38bdf8',
        fillOpacity: 0.18,
        dashArray: '5, 5'
      });

      polygon.bindTooltip(
        `<div style="font-family:'Inter',sans-serif; font-size:11px; font-weight:bold; color:#0f172a;">${feat.name}</div>`,
        { sticky: true, opacity: 0.9 }
      );

      polygon.bindPopup(`
        <div style="font-family: 'Inter', sans-serif; padding: 4px; min-width: 180px;">
          <div style="font-size:10px; font-weight:bold; color:#0284c7; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:4px; display:flex; align-items:center; justify-content:space-between; gap:4px;">
            <span>🗺️ Area Coverage Aktual</span>
            ${isLiveCoverage || feat.isLive ? '<span style="background:#dcfce7; color:#15803d; font-size:9px; padding:1px 6px; border-radius:4px; font-weight:bold;">LIVE API</span>' : '<span style="background:#e2e8f0; color:#475569; font-size:9px; padding:1px 6px; border-radius:4px; font-weight:bold;">OFFLINE</span>'}
          </div>
          <strong style="font-size:12px; color:#1e293b; display: block; margin-bottom: 4px;">${feat.name}</strong>
          ${feat.description ? `<p style="font-size:10px; color:#64748b; margin-bottom:6px;">${feat.description}</p>` : ''}
          <div style="display:flex; align-items:center; justify-content:space-between; margin-top:4px;">
            <span style="font-size:9px; font-weight:600; color:#0369a1; background:#e0f2fe; padding:2px 6px; border-radius:4px;">${feat.coordinates.length} Titik Sudut</span>
            ${feat.status !== undefined ? `<span style="font-size:9px; font-weight:bold; color:${feat.status ? '#16a34a' : '#dc2626'};">${feat.status ? 'Aktif' : 'Nonaktif'}</span>` : ''}
          </div>
        </div>
      `);

      polygon.on('mouseover', () => {
        polygon.setStyle({ fillOpacity: 0.4, weight: 3, color: '#0369a1' });
      });
      polygon.on('mouseout', () => {
        polygon.setStyle({ fillOpacity: 0.18, weight: 2, color: '#0284c7' });
      });

      boundaryLayerRef.current.addLayer(polygon);
    });
  }, [showBoundaries, boundaries, isLiveCoverage]);

  // --- FUNGSI INTI EKSEKUSI KALKULASI (DENGAN BOUNDING-BOX FILTER CEPAT) ---
  const executeCoverageCalculation = (tLat, tLng, radius) => {
    setErrorMsg('');
    setSelectedOdp(null);
    setRealRouteDistance(null);
    setUserLocation({ lat: tLat, lng: tLng });

    const maxDist = Number(radius) || 500;
    const maxDeltaDeg = (maxDist + 50) / 111000;
    const results = [];

    for (let i = 0; i < parsedOdps.length; i++) {
      const odp = parsedOdps[i];
      if (!odp._hasCoords) continue;
      if (Math.abs(odp._lat - tLat) > maxDeltaDeg || Math.abs(odp._lng - tLng) > maxDeltaDeg) {
        continue;
      }
      const dist = calculateDistance(tLat, tLng, odp._lat, odp._lng);
      if (dist <= maxDist) {
        results.push({
          ...odp,
          distance: Math.round(dist),
          isFull: odp._isFull,
          available: odp._available
        });
      }
    }

    results.sort((a, b) => a.distance - b.distance);
    setRecommendations(results);

    if (mapInstance.current) {
      mapInstance.current.flyTo([tLat, tLng], 17, { duration: 1.5 }); // Zoom level 17 agar lebih dekat
    }
  };

  // --- AUTO-TRIGGER JIKA MENDAPAT KOORDINAT DARI TAB DATABASE ---
  useEffect(() => {
    if (targetCoords && targetCoords.lat && targetCoords.lng) {
      const parsedLat = parseFloat(String(targetCoords.lat).replace(',', '.'));
      const parsedLng = parseFloat(String(targetCoords.lng).replace(',', '.'));

      if (!isNaN(parsedLat) && !isNaN(parsedLng)) {
        setManualLat(parsedLat.toString());
        setManualLng(parsedLng.toString());
        setGmapsLink(''); // Bersihkan link gmaps jika ada

        // Eksekusi otomatis!
        executeCoverageCalculation(parsedLat, parsedLng, searchRadius);
      }
    }
  }, [targetCoords]); // Hanya jalan saat targetCoords berubah

  // --- TRIGGER MANUAL DARI TOMBOL CEK COVERAGE ---
  const handleCekCoverage = () => {
    let targetLat = parseFloat(String(manualLat).replace(',', '.'));
    let targetLng = parseFloat(String(manualLng).replace(',', '.'));

    if (gmapsLink.trim() !== '') {
      const link = gmapsLink.trim();
      let extractedLat = null; let extractedLng = null;
      const rawMatch = link.match(/^(-?\d+\.\d+)[,\s]+(-?\d+\.\d+)$/);
      const exactPinMatches = [...link.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
      const placeMatch = link.match(/(?:place|search)\/(-?\d+\.\d+)[, +]+(-?\d+\.\d+)/);
      const viewportMatch = link.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);

      if (rawMatch) { extractedLat = parseFloat(rawMatch[1]); extractedLng = parseFloat(rawMatch[2]); }
      else if (exactPinMatches && exactPinMatches.length > 0) { const lastMatch = exactPinMatches[exactPinMatches.length - 1]; extractedLat = parseFloat(lastMatch[1]); extractedLng = parseFloat(lastMatch[2]); }
      else if (placeMatch) { extractedLat = parseFloat(placeMatch[1]); extractedLng = parseFloat(placeMatch[2]); }
      else if (viewportMatch) { extractedLat = parseFloat(viewportMatch[1]); extractedLng = parseFloat(viewportMatch[2]); }

      if (extractedLat !== null && extractedLng !== null) {
        targetLat = extractedLat; targetLng = extractedLng;
        setManualLat(extractedLat.toString()); setManualLng(extractedLng.toString());
      } else {
        setErrorMsg('Gagal membaca koordinat pasti dari link. Pastikan Anda menyalin link lengkap atau paste langsung koordinat angkanya.');
        return;
      }
    }

    if (isNaN(targetLat) || isNaN(targetLng)) {
      setErrorMsg('Latitude dan Longitude harus diisi dengan angka yang valid.');
      return;
    }

    executeCoverageCalculation(targetLat, targetLng, searchRadius);
  };

  useEffect(() => {
    if (!mapInstance.current || !window.L || !userLocation) return;
    if (userLayerRef.current) mapInstance.current.removeLayer(userLayerRef.current);
    userLayerRef.current = window.L.layerGroup().addTo(mapInstance.current);

    const userMarkerHtml = `
      <div style="position: relative;">
        <div style="background-color: #2563eb; width: 16px; height: 16px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 10px rgba(0,0,0,0.5); position: absolute; top: -8px; left: -8px; z-index: 2;"></div>
        <div style="background-color: #3b82f6; width: 30px; height: 30px; border-radius: 50%; position: absolute; top: -15px; left: -15px; z-index: 1; opacity: 0.4; animation: pulse 2s infinite;"></div>
      </div>
    `;
    const userIcon = window.L.divIcon({ html: userMarkerHtml, className: '', iconSize: [0, 0] });

    window.L.marker([userLocation.lat, userLocation.lng], { icon: userIcon, zIndexOffset: 1000 })
      .bindPopup("<b style='font-size:12px;'>Titik Lokasi Pelanggan</b>")
      .addTo(userLayerRef.current)
      .openPopup();

    window.L.circle([userLocation.lat, userLocation.lng], {
      color: '#3b82f6', fillColor: '#3b82f6', fillOpacity: 0.1, radius: searchRadius, weight: 1, dashArray: '5, 5'
    }).addTo(userLayerRef.current);

  }, [userLocation, searchRadius]);

  useEffect(() => {
    if (!mapInstance.current || !window.L) return;
    if (lineLayerRef.current) { mapInstance.current.removeLayer(lineLayerRef.current); lineLayerRef.current = null; }

    if (userLocation && selectedOdp) {
      const oLat = selectedOdp._lat !== undefined ? selectedOdp._lat : parseFloat(String(selectedOdp.latitude).trim().replace(',', '.'));
      const oLng = selectedOdp._lng !== undefined ? selectedOdp._lng : parseFloat(String(selectedOdp.longitude).trim().replace(',', '.'));

      if (!isNaN(oLat) && !isNaN(oLng)) {
        const startPoint = [userLocation.lat, userLocation.lng];
        const endPoint = [oLat, oLng];

        const drawPolyline = (latlngs) => {
          if (!mapInstance.current || !window.L) return;
          if (lineLayerRef.current) mapInstance.current.removeLayer(lineLayerRef.current);
          lineLayerRef.current = window.L.polyline(latlngs, {
            color: '#a855f7', weight: 4, opacity: 0.9, dashArray: '10, 10', className: 'animated-polyline', lineCap: 'round', lineJoin: 'round'
          }).addTo(mapInstance.current);

          const bounds = window.L.latLngBounds(latlngs);
          mapInstance.current.fitBounds(bounds, { padding: [50, 50], maxZoom: 18, animate: true, duration: 1 });
        };

        const abortController = new AbortController();
        const osrmUrl = `https://router.project-osrm.org/route/v1/foot/${userLocation.lng},${userLocation.lat};${oLng},${oLat}?geometries=geojson`;

        fetch(osrmUrl, { signal: abortController.signal })
          .then(response => response.json())
          .then(result => {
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
            if (err.name === 'AbortError') return;
            console.error('Gagal mengambil rute dari OSRM, menggunakan garis lurus.', err);
            drawPolyline([startPoint, endPoint]);
            setRealRouteDistance(null);
          });

        return () => {
          abortController.abort();
        };
      }
    }
  }, [selectedOdp, userLocation]);

  // Filter stasiun di drawer legenda
  const filteredAvailableStations = useMemo(() => {
    const q = filterStationSearch.trim().toLowerCase();
    if (!q) return availableStations;
    return availableStations.filter(s => s.name.toLowerCase().includes(q));
  }, [availableStations, filterStationSearch]);

  const handleCopy = (text) => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    document.body.appendChild(textArea);
    textArea.select();
    try { document.execCommand('copy'); } catch (err) { console.error('Gagal menyalin', err); }
    document.body.removeChild(textArea);
  };

  const renderLegendBody = () => (
    <div className="p-3 sm:p-4 overflow-y-auto custom-scrollbar space-y-3 text-xs text-slate-700 flex-1 min-h-0">
      {/* Legenda Warna Simbol */}
      <div>
        <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider block mb-1.5">Legenda Peta</span>
        <div className="grid grid-cols-2 gap-1.5 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-emerald-500 border border-white shadow-xs shrink-0"></span>
            <span className="text-[11px] font-medium text-slate-700">Tersedia</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-rose-500 border border-white shadow-xs shrink-0"></span>
            <span className="text-[11px] font-medium text-slate-700">Penuh (Full)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-blue-600 border border-white shadow-xs shrink-0"></span>
            <span className="text-[11px] font-medium text-slate-700">Pelanggan</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-1 bg-purple-500 rounded shrink-0"></span>
            <span className="text-[11px] font-medium text-slate-700">Jalur Kabel</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded bg-sky-400/30 border border-sky-500 shrink-0"></span>
            <span className="text-[11px] font-medium text-slate-700">Boundary KML</span>
          </div>
        </div>
      </div>

      {/* Mode Radius Cerdas */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Mode Radius Cerdas</span>
          <span className="text-[9px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60">Hemat Memori</span>
        </div>
        <div
          onClick={() => setSmartRadiusOnly(prev => !prev)}
          className="flex items-start gap-2.5 p-2.5 bg-blue-50/60 hover:bg-blue-50 border border-blue-100 rounded-xl cursor-pointer transition-colors"
        >
          <input
            type="checkbox"
            checked={smartRadiusOnly}
            onChange={() => { }}
            className="mt-0.5 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
          />
          <div>
            <strong className="text-[11px] text-blue-900 block font-bold leading-tight">Fokus Radius Terdekat Saja ({searchRadius}m)</strong>
            <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
              Saat titik lokasi aktif, hanya menampilkan ODP terdekat dalam radius {searchRadius}m agar peta super ringan.
            </p>
          </div>
        </div>
      </div>

      {/* Boundary Coverage KML / Partner API */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Area Boundary Coverage</span>
          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${isLiveCoverage ? 'text-emerald-700 bg-emerald-50 border-emerald-200/60' : 'text-sky-600 bg-sky-50 border-sky-200/60'}`}>
            {isLiveCoverage ? 'Live API Starlite' : 'Fallback JSON'}
          </span>
        </div>
        <div
          onClick={() => setShowBoundaries(prev => !prev)}
          className="flex items-start gap-2.5 p-2.5 bg-sky-50/60 hover:bg-sky-50 border border-sky-100 rounded-xl cursor-pointer transition-colors"
        >
          <input
            type="checkbox"
            checked={showBoundaries}
            onChange={() => { }}
            className="mt-0.5 rounded text-sky-600 focus:ring-sky-500 cursor-pointer"
          />
          <div>
            <strong className="text-[11px] text-sky-900 block font-bold leading-tight">Tampilkan Boundary Polygon ({boundaries.length} Area)</strong>
            <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
              Batas wilayah cakupan operasional aktual tersinkronisasi secara terpusat.
            </p>
            {lastCoverageSync && (
              <span className="text-[9px] text-slate-400 mt-1 block">
                Sinkron terakhir: {new Date(lastCoverageSync).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Filter Checklist Stasiun */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">
            Pilih Stasiun ({selectedStations.size}/{availableStations.length})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedStations(new Set(availableStations.map(s => s.name)))}
              className="text-[10px] text-blue-600 hover:text-blue-800 font-bold px-1.5 py-0.5 rounded hover:bg-blue-50 transition-colors cursor-pointer"
            >
              Pilih Semua
            </button>
            <span className="text-slate-300">&bull;</span>
            <button
              type="button"
              onClick={() => setSelectedStations(new Set())}
              className="text-[10px] text-rose-600 hover:text-rose-800 font-bold px-1.5 py-0.5 rounded hover:bg-rose-50 transition-colors cursor-pointer"
            >
              Kosongkan
            </button>
          </div>
        </div>

        {/* Input Cari Stasiun */}
        <div className="relative mb-2">
          <Icon name="search" size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={filterStationSearch}
            onChange={(e) => setFilterStationSearch(e.target.value)}
            placeholder="Cari stasiun..."
            className="w-full pl-7 pr-2.5 py-1.5 text-[11px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 transition-colors"
          />
          {filterStationSearch && (
            <button
              type="button"
              onClick={() => setFilterStationSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <Icon name="x" size={11} />
            </button>
          )}
        </div>

        {/* Daftar Checklist Stasiun */}
        <div className="max-h-44 lg:max-h-40 overflow-y-auto custom-scrollbar border border-slate-200/80 rounded-xl divide-y divide-slate-100 bg-white">
          {filteredAvailableStations.map(st => {
            const isChecked = selectedStations.has(st.name);
            return (
              <label
                key={st.name}
                className={`flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-slate-50 transition-colors ${isChecked ? 'bg-blue-50/20' : 'opacity-50'
                  }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={(e) => {
                      const next = new Set(selectedStations);
                      if (e.target.checked) next.add(st.name);
                      else next.delete(st.name);
                      setSelectedStations(next);
                    }}
                    className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span className="text-[11px] font-semibold text-slate-800 truncate">{st.name}</span>
                </div>
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold shrink-0 ml-2">
                  {st.count} ODP
                </span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <div className="w-full h-auto lg:h-[calc(100vh-70px)] flex flex-col lg:flex-row gap-3 sm:gap-5 page-enter pb-16 lg:pb-0">
      <style>{`
        .animated-polyline { animation: dash-animation 1s linear infinite; }
        @keyframes dash-animation { to { stroke-dashoffset: -20; } }
      `}</style>

      {/* --- PANEL KIRI: Formulir & Daftar ODP --- */}
      <div className="flex flex-col lg:w-[400px] gap-3 sm:gap-5 shrink-0 lg:flex-none order-2 lg:order-1 lg:min-h-0">

        {/* KOTAK ATAS: FORM */}
        <div className="w-full bg-white p-3.5 sm:p-5 rounded-xl sm:rounded-2xl border border-slate-200/80 shrink-0 relative overflow-hidden">
          {targetCoords && (
            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-blue-400 to-emerald-400 animate-pulse"></div>
          )}

          <div className="flex justify-between items-center mb-2.5 sm:mb-5">
            <h2 className="font-bold text-slate-800 flex items-center text-sm sm:text-lg">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-rose-50 flex items-center justify-center mr-2 sm:mr-3">
                <Icon name="map-pin" className="text-rose-500" size={16} />
              </div>
              Cari Lokasi Pelanggan
            </h2>
          </div>

          <div className="space-y-3 sm:space-y-4">
            <div>
              <label className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 sm:mb-2 block">
                Paste Link Google Maps / Koordinat
              </label>
              <div className="flex">
                <input
                  type="text"
                  value={gmapsLink}
                  onChange={(e) => setGmapsLink(e.target.value)}
                  placeholder="Paste link map atau '-6.xx, 110.xx'"
                  className="w-full px-3 py-2 sm:px-3.5 sm:py-2.5 bg-slate-50 border border-slate-200 border-r-0 rounded-l-xl focus:outline-none focus:border-blue-500 focus:bg-white text-xs sm:text-sm transition-colors"
                />
                <button
                  onClick={handleCekCoverage}
                  className="bg-emerald-600 text-white px-3 sm:px-4 py-2 sm:py-2.5 rounded-r-xl hover:bg-emerald-700 transition-colors shadow-sm"
                >
                  <Icon name="search" size={16} />
                </button>
              </div>
            </div>

            <div className="relative flex items-center py-0.5 sm:py-2 hidden lg:flex">
              <div className="flex-grow border-t border-slate-100"></div>
              <span className="shrink-0 mx-3 sm:mx-4 text-[9px] sm:text-[10px] text-slate-400 uppercase font-bold tracking-wider">Atau Manual</span>
              <div className="flex-grow border-t border-slate-100"></div>
            </div>

            <div className="hidden lg:grid grid-cols-2 gap-2 sm:gap-3">
              <div>
                <label className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 block">Latitude</label>
                <input
                  type="text"
                  value={manualLat}
                  onChange={(e) => setManualLat(e.target.value)}
                  placeholder="-6.xxx"
                  className={`w-full px-2.5 py-1.5 sm:px-3.5 sm:py-2 bg-slate-50 border rounded-lg text-xs sm:text-sm focus:outline-none focus:bg-white transition-colors font-mono ${targetCoords ? 'border-blue-300 bg-blue-50/50' : 'border-slate-200 focus:border-blue-500'}`}
                />
              </div>
              <div>
                <label className="text-[9px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 block">Longitude</label>
                <input
                  type="text"
                  value={manualLng}
                  onChange={(e) => setManualLng(e.target.value)}
                  placeholder="106.xxx"
                  className={`w-full px-2.5 py-1.5 sm:px-3.5 sm:py-2 bg-slate-50 border rounded-lg text-xs sm:text-sm focus:outline-none focus:bg-white transition-colors font-mono ${targetCoords ? 'border-blue-300 bg-blue-50/50' : 'border-slate-200 focus:border-blue-500'}`}
                />
              </div>
            </div>

            {errorMsg && (
              <div className="text-[10px] sm:text-[11px] text-rose-600 bg-rose-50 p-2 sm:p-2.5 rounded-lg border border-rose-100 flex items-start">
                <Icon name="alert-triangle" size={14} className="mr-1.5 mt-0.5 shrink-0" />
                <p>{errorMsg}</p>
              </div>
            )}

            <button
              onClick={handleCekCoverage}
              className="w-full bg-[#1e3a8a] text-white font-bold py-2.5 sm:py-3 mt-0.5 sm:mt-1 rounded-xl shadow-md shadow-blue-900/20 hover:bg-blue-800 hover:-translate-y-0.5 transition-all flex justify-center items-center gap-2 text-xs sm:text-sm"
            >
              <Icon name="radar" size={16} /> Cek Coverage
            </button>
          </div>
        </div>

        {/* KOTAK BAWAH: REKOMENDASI ODP */}
        <div className="w-full bg-white rounded-xl sm:rounded-2xl border border-slate-200/80 lg:flex-1 flex flex-col overflow-hidden min-h-[210px] lg:min-h-0">
          <div className="px-3 py-2.5 sm:px-5 sm:py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between shrink-0">
            <span className="font-bold text-xs sm:text-sm text-slate-700 flex items-center">
              <Icon name="list" size={14} className="mr-1.5 sm:mr-2 text-slate-400" />
              Rekomendasi ODP
            </span>
            <select
              value={searchRadius}
              onChange={(e) => {
                const newRadius = Number(e.target.value);
                setSearchRadius(newRadius);
                if (userLocation) {
                  executeCoverageCalculation(userLocation.lat, userLocation.lng, newRadius);
                }
              }}
              className="text-[10px] bg-slate-200/90 text-slate-700 px-2 py-1 rounded-md font-bold focus:outline-none cursor-pointer"
            >
              <option value={150}>Radius: 150m</option>
              <option value={300}>Radius: 300m</option>
              <option value={500}>Radius: 500m (Cerdas)</option>
              <option value={1000}>Radius: 1.000m (1 km)</option>
              <option value={2000}>Radius: 2.000m (2 km)</option>
            </select>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 sm:p-4 custom-scrollbar bg-slate-50/30 relative min-h-0">
            {!userLocation ? (
              <div className="flex flex-col items-center justify-center py-10 lg:py-0 lg:h-full text-center text-slate-400 opacity-60 lg:absolute lg:inset-0">
                <Icon name="map" size={32} className="mb-2 sm:mb-3" />
                <p className="text-xs sm:text-sm font-medium">Silakan lakukan pencarian<br />untuk melihat ODP di sini.</p>
              </div>
            ) : recommendations.length > 0 ? (
              <div className="space-y-2 sm:space-y-3">
                {recommendations.map((rec, i) => {
                  const isSelected = selectedOdp && (selectedOdp.kodeOdp === rec.kodeOdp && selectedOdp.label === rec.label);
                  return (
                    <div
                      key={i}
                      onClick={() => { setSelectedOdp(rec); setRealRouteDistance(null); }}
                      className={`cursor-pointer border rounded-lg sm:rounded-xl p-3 sm:p-4 transition-all transform hover:-translate-y-0.5 ${isSelected ? 'bg-purple-50/40 border-purple-500 ring-2 ring-purple-500/20' : 'bg-white border-slate-200 hover:border-purple-300'}`}
                    >
                      <div className="flex justify-between items-start mb-1.5 sm:mb-2">
                        <div className="pr-2">
                          <h3 className={`font-bold text-xs sm:text-[13px] ${isSelected ? 'text-purple-700' : 'text-slate-800'}`}>
                            {rec.kodeOdp || rec.label}
                          </h3>
                          <p className="text-[10px] sm:text-[11px] text-slate-500 mt-0.5 flex items-center">
                            <Icon name="map-pin" size={10} className="mr-1" /> Stasiun: {toProperCase(rec.stasiun)}
                          </p>
                        </div>

                        <div className="shrink-0 flex flex-col items-end gap-1.5 mt-0.5">
                          {rec.isFull ? (
                            <div className="bg-slate-100 text-slate-500 text-[9px] font-bold px-2 py-1 rounded border border-slate-200">
                              FULL ({rec.distance}m)
                            </div>
                          ) : (
                            <div className="bg-emerald-50 text-emerald-700 text-[9px] font-bold px-2 py-1 rounded border border-emerald-200">
                              RADIUS ({rec.distance}m)
                            </div>
                          )}

                          {isSelected && realRouteDistance && (
                            <div className="text-[9px] bg-purple-100 text-purple-700 px-2 py-1 rounded border border-purple-200 font-bold flex items-center shadow-sm animate-fade">
                              <Icon name="git-commit" size={10} className="mr-1" /> JALUR: ±{realRouteDistance}m
                            </div>
                          )}
                          {isSelected && !realRouteDistance && (
                            <div className="text-[9px] text-slate-400 font-medium flex items-center animate-pulse">
                              Mengkalkulasi rute...
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100">
                        <div className="text-[11px] font-medium text-slate-600">
                          Port Tersedia: <strong className={rec.isFull ? "text-rose-600" : "text-emerald-600"}>{rec.available}</strong> / {rec.kapasitas}
                        </div>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleCopy(rec.kodeOdp || rec.label); }}
                          className={`text-[10px] font-bold px-3 py-1.5 rounded-lg border transition-colors flex items-center ${rec.isFull ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed' : 'bg-white border-purple-200 text-purple-600 hover:bg-purple-50'}`}
                          disabled={rec.isFull}
                        >
                          <Icon name="copy" size={12} className="mr-1" /> Salin
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-10 lg:py-0 lg:h-full text-center text-rose-500 opacity-80 lg:absolute lg:inset-0">
                <Icon name="alert-circle" size={40} className="mb-3" />
                <p className="text-sm font-medium">Tidak ada ODP ditemukan</p>
                <p className="text-[10px] sm:text-xs mt-1 text-slate-500">Coba perbesar radius pencarian Anda.</p>
              </div>
            )}
          </div>
        </div>

      </div>

      {/* --- PANEL KANAN: Peta Map --- */}
      <div className="order-1 lg:order-2 w-full lg:flex-1 flex flex-col gap-2 lg:block lg:h-full shrink-0 lg:shrink">
        {/* Mobile Map Toolbar (< lg): Tidak bertabrakan dengan kontrol +/- & layer peta */}
        <div className="lg:hidden flex items-center justify-between gap-2 bg-white px-2.5 py-2 rounded-xl border border-slate-200/80">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
            <button
              type="button"
              onClick={() => setIsLegendOpen(prev => !prev)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition-all cursor-pointer shrink-0 whitespace-nowrap ${isLegendOpen
                ? 'bg-[#1e3a8a] text-white border-blue-900'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200/90'
                }`}
            >
              <Icon name="sliders" size={12} className={isLegendOpen ? "text-amber-400" : "text-blue-600"} />
              <span>Filter &amp; Legenda</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-black leading-none ${isLegendOpen ? 'bg-blue-800 text-white' : 'bg-blue-100/80 text-blue-700'
                }`}>
                {selectedStations.size}/{availableStations.length}
              </span>
            </button>

            {userLocation && (
              <button
                type="button"
                onClick={() => setSmartRadiusOnly(prev => !prev)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border transition-all cursor-pointer shrink-0 whitespace-nowrap ${smartRadiusOnly
                  ? 'bg-emerald-600 text-white border-emerald-700'
                  : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
              >
                <Icon name="crosshair" size={12} className={smartRadiusOnly ? "text-white" : "text-emerald-600"} />
                <span>{searchRadius}m</span>
              </button>
            )}
          </div>

          <div className="bg-slate-50 text-slate-700 text-[11px] font-bold px-2 py-1 rounded-lg border border-slate-200/80 flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            <span className={`w-2 h-2 rounded-full shrink-0 ${isLiveCoverage ? 'bg-emerald-500 animate-pulse' : 'bg-sky-500'}`}></span>
            <span className="text-sky-700 font-black tabular-nums">{boundaries.length} Area</span>
            <button
              type="button"
              onClick={handleRefreshCoverage}
              disabled={isSyncingCoverage}
              title="Sinkronisasi ulang data boundary area coverage"
              className={`p-0.5 rounded text-slate-500 hover:text-blue-600 transition-colors cursor-pointer ${isSyncingCoverage ? 'animate-spin text-blue-600' : ''}`}
            >
              <Icon name="refresh-cw" size={12} />
            </button>
          </div>
        </div>

        <div className="w-full h-[38vh] min-h-[260px] sm:h-[42vh] lg:h-full bg-slate-100 rounded-xl sm:rounded-2xl border border-slate-200 shadow-inner relative overflow-hidden z-0">
          <div ref={mapRef} className="absolute inset-0" style={{ zIndex: 0 }}></div>

          {/* --- FLOATING CONTROLS DI ATAS PETA (DESKTOP >= lg) --- */}
          <div className="hidden lg:flex absolute top-3 left-14 z-[400] flex-wrap items-center gap-2 max-w-[calc(100%-80px)]">
          {/* Tombol Buka Legenda & Filter Stasiun */}
          <button
            type="button"
            onClick={() => setIsLegendOpen(prev => !prev)}
            className={`px-2.5 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold shadow-md flex items-center gap-1.5 sm:gap-2 border transition-all cursor-pointer shrink-0 whitespace-nowrap ${isLegendOpen
              ? 'bg-[#1e3a8a] text-white border-blue-900 shadow-blue-900/30'
              : 'bg-white/95 hover:bg-white text-slate-700 border-slate-200/90 hover:border-slate-300 shadow-slate-900/10'
              }`}
          >
            <Icon name="sliders" size={13} className={isLegendOpen ? "text-amber-400" : "text-blue-600"} />
            <span className="sm:hidden">Filter &amp; Legenda</span>
            <span className="hidden sm:inline">Filter Stasiun &amp; Legenda</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-black ${isLegendOpen ? 'bg-blue-800 text-white' : 'bg-blue-50 text-blue-700 border border-blue-200/60'
              }`}>
              {selectedStations.size}/{availableStations.length}
            </span>
          </button>

          {/* Quick Toggle: Mode Cerdas Radius Terdekat */}
          {userLocation && (
            <button
              type="button"
              onClick={() => setSmartRadiusOnly(prev => !prev)}
              className={`px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold shadow-md flex items-center gap-1.5 border transition-all cursor-pointer shrink-0 whitespace-nowrap ${smartRadiusOnly
                ? 'bg-emerald-600 text-white border-emerald-700 shadow-emerald-500/25'
                : 'bg-white/95 text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              title="Jika aktif, hanya menampilkan ODP terdekat dalam radius pencarian agar peta sangat ringan"
            >
              <Icon name="crosshair" size={13} className={smartRadiusOnly ? "text-white" : "text-emerald-600"} />
              <span>Radius ({searchRadius}m)</span>
              <span className={`text-[9px] px-1.5 py-0.5 rounded font-black ${smartRadiusOnly ? 'bg-emerald-800 text-emerald-100' : 'bg-slate-100 text-slate-500'
                }`}>
                {smartRadiusOnly ? 'AKTIF' : 'SEMUA'}
              </span>
            </button>
          )}

          {/* Live Partner Boundary Badge & Sync Button */}
          <div className="bg-white/95 text-slate-700 text-xs font-bold px-2.5 py-1.5 rounded-xl border border-slate-200/90 flex items-center gap-1.5 sm:gap-2 shrink-0 whitespace-nowrap shadow-sm">
            <span className={`w-2 h-2 rounded-full ${isLiveCoverage ? 'bg-emerald-500 animate-pulse' : 'bg-sky-500'}`}></span>
            <span className="text-[11px] hidden sm:inline">{isLiveCoverage ? 'Live API Starlite' : 'Coverage Boundary'}</span>
            <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200/60">
              {boundaries.length} Area
            </span>
            <button
              type="button"
              onClick={handleRefreshCoverage}
              disabled={isSyncingCoverage}
              title="Sinkronisasi ulang data boundary area coverage"
              className={`p-1 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-slate-100 transition-colors cursor-pointer ${isSyncingCoverage ? 'animate-spin text-blue-600' : ''}`}
            >
              <Icon name="refresh-cw" size={12} />
            </button>
          </div>

          {/* Counter Badge */}
          <div className="bg-slate-900 text-white text-[10px] font-semibold px-2.5 py-1.5 rounded-xl border border-white/10 shadow-sm hidden sm:flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${visibleOdps.length > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'}`}></span>
            <span>{visibleOdps.length > 0 ? `${visibleOdps.length} ODP tampil di peta` : 'Titik ODP Nonaktif'}</span>
          </div>
        </div>

        {/* --- FLOATING LEGEND & STATION CHECKLIST DRAWER (DESKTOP >= lg) --- */}
        {isLegendOpen && (
          <div className="hidden lg:flex absolute top-14 left-14 z-[401] w-84 max-h-[calc(100%-75px)] bg-white rounded-2xl shadow-2xl border border-slate-200/90 flex-col overflow-hidden animate-fade">
            {/* Header */}
            <div className="p-3 bg-gradient-to-r from-slate-900 to-blue-950 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center">
                  <Icon name="sliders" size={13} />
                </div>
                <div>
                  <h4 className="text-xs font-black tracking-tight leading-none">Filter &amp; Legenda ODP</h4>
                  <p className="text-[9px] text-slate-400 mt-0.5">Optimasi tampilan ODP agar peta tetap ringan</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsLegendOpen(false)}
                className="w-6 h-6 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
              >
                <Icon name="x" size={14} />
              </button>
            </div>

            {renderLegendBody()}
          </div>
        )}
        </div>
      </div>

      {/* --- MOBILE BOTTOM SHEET FILTER & LEGENDA (< lg) --- */}
      <div className="lg:hidden">
        <MobileBottomSheet
          isOpen={isLegendOpen}
          onClose={() => setIsLegendOpen(false)}
          maxWidthClass="max-w-lg"
          borderClass="border border-slate-200"
          zIndexClass="z-[10000]"
        >
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center">
                  <Icon name="sliders" size={14} />
                </div>
                <div>
                  <h4 className="text-xs font-extrabold text-slate-800 leading-tight">Filter &amp; Legenda ODP</h4>
                  <p className="text-[10px] text-slate-500">Atur stasiun &amp; layer peta coverage</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsLegendOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            {renderLegendBody()}

            <div className="p-3 bg-slate-50 border-t border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setIsLegendOpen(false)}
                className="w-full py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 cursor-pointer"
              >
                Terapkan
              </button>
            </div>
          </div>
        </MobileBottomSheet>
      </div>

    </div>
  );
}
export default CoverageGISView;
export { CoverageGISView };
