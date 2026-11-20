import * as fflate from 'fflate';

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
      try {
        sessionStorage.setItem(key, jsonStr);
      } catch (e) { }
    }
  } catch (e) {
    // Cache hanya sebagai fallback
  }
};

const TELEGRAM_BOT_TOKEN = "8789065775:AAEsOr7g1myDHyHPPuhuujNR07euM3tNmEs";


export {
  getCachedData,
  compressCacheItem,
  setCachedData
};
