// Helper untuk menghitung jarak & posisi teknisi terdekat dari tabel teknisi_locations

export const parseCoord = (val) => {
  if (val === null || val === undefined) return null;
  const cleaned = String(val).replace(/^'+/, '').replace(',', '.').trim();
  if (!cleaned || cleaned === '-') return null;
  const num = parseFloat(cleaned);
  if (!Number.isFinite(num) || num === 0) return null;
  return num;
};

export const calculateDistanceMeters = (lat1, lng1, lat2, lng2) => {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

export const formatDistance = (meters) => {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  if (km < 10) return `${km.toFixed(1).replace('.', ',')} km`;
  return `${Math.round(km)} km`;
};

const getWibYmd = (dateObj) => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(dateObj);
  } catch {
    const shifted = new Date(dateObj.getTime() + 7 * 60 * 60 * 1000);
    return shifted.toISOString().slice(0, 10);
  }
};

const getWibHm = (dateObj) => {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(dateObj).replace('.', ':');
  } catch {
    return '';
  }
};

export const formatLocationFreshness = (recordedAt, waktuWib = '') => {
  if (!recordedAt) {
    return { label: '', isToday: false, isFresh: false, minutesAgo: Infinity, timeWib: waktuWib || '' };
  }
  const dt = new Date(recordedAt);
  if (Number.isNaN(dt.getTime())) {
    return { label: waktuWib || '', isToday: false, isFresh: false, minutesAgo: Infinity, timeWib: waktuWib || '' };
  }

  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - dt.getTime());
  const minutesAgo = Math.floor(diffMs / 60000);
  const todayYmd = getWibYmd(now);
  const recYmd = getWibYmd(dt);
  const isToday = recYmd === todayYmd;
  const isFresh = isToday && minutesAgo <= 30;
  const hm = getWibHm(dt);

  let label = '';
  if (minutesAgo <= 2) {
    label = 'Baru saja';
  } else if (minutesAgo < 60) {
    label = `${minutesAgo} mnt lalu`;
  } else if (isToday) {
    const hours = Math.floor(minutesAgo / 60);
    label = hours <= 4 ? `${hours} jam lalu` : `${hm} WIB`;
  } else {
    const dayDiff = Math.max(1, Math.round((new Date(`${todayYmd}T00:00:00+07:00`) - new Date(`${recYmd}T00:00:00+07:00`)) / 86400000));
    label = dayDiff === 1 ? 'Kemarin' : `${dayDiff} hr lalu`;
  }

  return {
    label,
    isToday,
    isFresh,
    minutesAgo,
    timeWib: hm ? `${hm} WIB` : (waktuWib || ''),
  };
};

export const isFieldTechnicianRole = (role = '') => {
  const r = String(role || '').trim().toLowerCase();
  if (!r) return true;
  if (r.includes('spv') || r.includes('admin') || r.includes('manager') || r.includes('cs')) return false;
  if (r.includes('team leader') || r === 'tl') return false;
  return true;
};

export const fetchLatestTechnicianLocations = async (supabase) => {
  const empty = { byId: new Map(), byName: new Map(), byNick: new Map(), list: [] };
  if (!supabase) return empty;

  try {
    const { data, error } = await supabase
      .from('teknisi_locations')
      .select('petugas_id,nama_petugas,nick_name,role,stasiun,latitude,longitude,recorded_at,waktu_wib')
      .order('recorded_at', { ascending: false })
      .limit(500);

    if (error || !Array.isArray(data)) {
      if (error) console.warn('Fetch teknisi_locations warning:', error);
      return empty;
    }

    const byId = new Map();
    const byName = new Map();
    const byNick = new Map();
    const seenKeys = new Set();
    const list = [];

    for (const row of data) {
      const lat = parseCoord(row.latitude);
      const lng = parseCoord(row.longitude);
      if (lat === null || lng === null) continue;

      const idKey = row.petugas_id !== null && row.petugas_id !== undefined ? String(row.petugas_id).trim() : '';
      const nameKey = String(row.nama_petugas || '').trim().toLowerCase();
      const nickKey = String(row.nick_name || '').trim().toLowerCase();
      const dedupKey = idKey ? `id:${idKey}` : (nameKey ? `name:${nameKey}` : '');
      if (!dedupKey || seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      const entry = {
        petugasId: idKey,
        nama: String(row.nama_petugas || '').trim(),
        nickName: String(row.nick_name || '').trim(),
        role: String(row.role || '').trim(),
        stasiun: String(row.stasiun || '').trim(),
        latitude: lat,
        longitude: lng,
        recordedAt: row.recorded_at || null,
        waktuWib: row.waktu_wib || '',
      };

      list.push(entry);
      if (idKey && !byId.has(idKey)) byId.set(idKey, entry);
      if (nameKey && !byName.has(nameKey)) byName.set(nameKey, entry);
      if (nickKey && !byNick.has(nickKey)) byNick.set(nickKey, entry);
    }

    return { byId, byName, byNick, list };
  } catch (err) {
    console.warn('fetchLatestTechnicianLocations error:', err);
    return empty;
  }
};

export const matchLocationForPetugas = (ptg, locationsIndex) => {
  if (!ptg || !locationsIndex) return null;
  const { byId, byName, byNick } = locationsIndex;

  if (ptg.id !== null && ptg.id !== undefined) {
    const hitById = byId.get(String(ptg.id).trim());
    if (hitById) return hitById;
  }

  const namaLow = String(ptg.nama || ptg.full_name || '').trim().toLowerCase();
  if (namaLow && byName.has(namaLow)) return byName.get(namaLow);

  const nickLow = String(ptg.nickName || ptg.nick_name || '').trim().toLowerCase();
  if (nickLow && byNick.has(nickLow)) return byNick.get(nickLow);

  // Fallback parsial jika nama di tabel petugas agak singkat
  if (namaLow.length >= 4) {
    for (const [k, loc] of byName.entries()) {
      if (k.includes(namaLow) || namaLow.includes(k)) return loc;
    }
  }
  return null;
};

export const enrichAndSortPetugasWithProximity = (
  petugasList,
  locationsIndex,
  { custLat, custLng, custStation = '', sortMode = 'nearest', isStationMatchFn } = {}
) => {
  if (!Array.isArray(petugasList)) return [];
  const cLat = parseCoord(custLat);
  const cLng = parseCoord(custLng);
  const hasCustCoord = cLat !== null && cLng !== null;
  const stationLower = String(custStation || '').trim().toLowerCase();

  const checkStation = (ptgSt) => {
    if (!stationLower || !ptgSt) return false;
    if (typeof isStationMatchFn === 'function') return Boolean(isStationMatchFn(ptgSt, stationLower));
    const a = String(ptgSt).toLowerCase();
    return a.includes(stationLower) || stationLower.includes(a);
  };

  const enriched = petugasList.map((ptg) => {
    const loc = matchLocationForPetugas(ptg, locationsIndex);
    const sameStation = checkStation(ptg.stasiun || ptg.area_kerja);
    const isFieldTech = isFieldTechnicianRole(ptg.role);

    if (!loc) {
      return {
        ...ptg,
        _hasLoc: false,
        _distanceMeters: null,
        _distanceLabel: '',
        _freshnessLabel: '',
        _isLocToday: false,
        _isLocFresh: false,
        _locTimeWib: '',
        _isSameStation: sameStation,
        _isFieldTech: isFieldTech,
      };
    }

    const dist = hasCustCoord ? calculateDistanceMeters(cLat, cLng, loc.latitude, loc.longitude) : null;
    const fresh = formatLocationFreshness(loc.recordedAt, loc.waktuWib);

    return {
      ...ptg,
      _hasLoc: true,
      _distanceMeters: dist,
      _distanceLabel: dist !== null ? formatDistance(dist) : '',
      _freshnessLabel: fresh.label,
      _isLocToday: fresh.isToday,
      _isLocFresh: fresh.isFresh,
      _locMinutesAgo: fresh.minutesAgo,
      _locTimeWib: fresh.timeWib,
      _locLat: loc.latitude,
      _locLng: loc.longitude,
      _isSameStation: sameStation,
      _isFieldTech: isFieldTech,
    };
  });

  return enriched.sort((a, b) => {
    if (sortMode === 'nearest' && hasCustCoord) {
      // Tier 0: aktif hari ini + ada jarak valid (Teknisi lapangan diutamakan di jarak yang dekat, tapi tetap urut jarak)
      // Tier 1: ada posisi hari sebelumnya + jarak valid
      // Tier 2: tidak ada catatan posisi -> stasiun sama dulu
      const tierA = a._distanceMeters !== null ? (a._isLocToday ? 0 : 1) : 2;
      const tierB = b._distanceMeters !== null ? (b._isLocToday ? 0 : 1) : 2;
      if (tierA !== tierB) return tierA - tierB;

      if (tierA <= 1 && a._distanceMeters !== b._distanceMeters) {
        return a._distanceMeters - b._distanceMeters;
      }

      if (a._isSameStation !== b._isSameStation) return a._isSameStation ? -1 : 1;
      return String(a.nama || '').localeCompare(String(b.nama || ''));
    }

    // Mode stasiun (atau koordinat pelanggan belum tersedia)
    if (a._isSameStation !== b._isSameStation) return a._isSameStation ? -1 : 1;
    if (hasCustCoord) {
      const aTodayDist = a._isLocToday && a._distanceMeters !== null ? a._distanceMeters : Infinity;
      const bTodayDist = b._isLocToday && b._distanceMeters !== null ? b._distanceMeters : Infinity;
      if (aTodayDist !== bTodayDist) return aTodayDist - bTodayDist;
    }
    return String(a.nama || '').localeCompare(String(b.nama || ''));
  });
};

export const getNearestRecommendations = (enrichedList, { limit = 3, maxMeters = 30000 } = {}) => {
  if (!Array.isArray(enrichedList) || enrichedList.length === 0) return [];

  const withValidDist = enrichedList.filter(
    (p) => p._distanceMeters !== null && p._distanceMeters <= maxMeters
  );
  if (withValidDist.length === 0) return [];

  // Utamakan yang aktif hari ini
  const todayPool = withValidDist.filter((p) => p._isLocToday);
  const sourcePool = todayPool.length > 0 ? todayPool : withValidDist.filter((p) => (p._locMinutesAgo ?? Infinity) <= 4320);
  if (sourcePool.length === 0) return [];

  // Utamakan teknisi lapangan (Provisioning / SAT / Assurance) dulu, lalu isi sisa slot dengan TL/SPV terdekat jika slot < limit
  const fieldTechs = sourcePool
    .filter((p) => p._isFieldTech)
    .sort((a, b) => a._distanceMeters - b._distanceMeters);
  const others = sourcePool
    .filter((p) => !p._isFieldTech)
    .sort((a, b) => a._distanceMeters - b._distanceMeters);

  return [...fieldTechs, ...others].slice(0, limit);
};

