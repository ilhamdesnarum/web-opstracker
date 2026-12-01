// Helper untuk membaca cache persistent (localStorage / sessionStorage fallback)
const getCachedData = (key, maxAgeMs = 24 * 60 * 60 * 1000) => {
  try {
    const cached = localStorage.getItem(key) || sessionStorage.getItem(key);
    if (!cached) return null;
    const parsed = JSON.parse(cached);
    if (Date.now() - parsed.timestamp > maxAgeMs) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch (e) {
    return null;
  }
};

const compressCacheItem = (data, key = '') => {
  if (!Array.isArray(data)) return data;
  const isPelanggan = typeof key === 'string' && key.includes('pelanggan');
  return data.map(item => {
    if (typeof item !== 'object' || item === null) return item;
    const min = {};
    for (const k in item) {
      if (isPelanggan && (k.startsWith('foto') || k === 'catatan' || k === 'issueKendala')) {
        continue;
      }
      const val = item[k];
      if (val !== "" && val !== null && val !== undefined) {
        min[k] = val;
      }
    }
    return min;
  });
};

// Helper untuk menyimpan cache persistent
const setCachedData = (key, data) => {
  try {
    if (data === null) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
      return;
    }
    const compressed = compressCacheItem(data, key);
    const payload = {
      timestamp: Date.now(),
      data: compressed
    };
    const jsonStr = JSON.stringify(payload);
    try {
      localStorage.setItem(key, jsonStr);
    } catch (err) {
      // Hapus cache lama agar data basi tidak tertinggal jika localStorage penuh (QuotaExceededError)
      try { localStorage.removeItem(key); } catch (_e) { }
      // Hindari mencoba ulang sessionStorage jika payload > 4.5MB karena batasnya sama (~5MB) dan akan memblokir main thread dua kali
      if (jsonStr.length <= 4500000) {
        try {
          sessionStorage.setItem(key, jsonStr);
        } catch (e) { }
      }
    }
  } catch (e) {
    // Cache hanya sebagai fallback
  }
};

const pendingCacheTimers = new Map();

/**
 * Menjadwalkan penyimpanan cache dengan debounce + requestIdleCallback
 * agar tidak memblokir main thread saat update batch atau realtime burst.
 */
const scheduleCachedData = (key, data, delayMs = 2500) => {
  if (!key) return;
  const prevTimer = pendingCacheTimers.get(key);
  if (prevTimer) {
    clearTimeout(prevTimer);
  }
  const timer = setTimeout(() => {
    pendingCacheTimers.delete(key);
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(() => setCachedData(key, data), { timeout: 2000 });
    } else {
      setCachedData(key, data);
    }
  }, delayMs);
  pendingCacheTimers.set(key, timer);
};

export {
  getCachedData,
  compressCacheItem,
  setCachedData,
  scheduleCachedData
};
