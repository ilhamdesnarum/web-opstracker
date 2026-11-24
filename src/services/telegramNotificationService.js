const TELEGRAM_BOT_TOKEN = "8789065775:AAEsOr7g1myDHyHPPuhuujNR07euM3tNmEs";

import { supabase } from '../supabaseClient';
import { getCachedData } from '../utils/cacheManager.js';

// Helper sanitasi teks untuk Telegram Bot API (HTML parse_mode)
const escapeTelegramHtml = (str) => {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

const sendTelegramVisitDM = async (payload, petugasList = []) => {
  try {
    if (!payload || !payload.petugas) return;

    const rawPetugas = String(payload.petugas || '').trim();
    if (!rawPetugas || rawPetugas === '-' || rawPetugas.toLowerCase().includes('kosongkan') || rawPetugas.toLowerCase().includes('belum ditugaskan')) return;
    const cleanUser = rawPetugas.replace(/^@/, '').toLowerCase();
    const firstWord = cleanUser.split(' ')[0];

    const allCandidates = [
      ...(Array.isArray(petugasList) ? petugasList : []),
      ...(Array.isArray(getCachedData('otas_teknisi_cache')) ? getCachedData('otas_teknisi_cache') : [])
    ];

    const matches = allCandidates.filter(t => {
      const tUser = String(t.username || '').replace(/^@/, '').toLowerCase();
      const tNama = String(t.nama || '').trim().toLowerCase();
      return (
        tUser === cleanUser ||
        tNama === rawPetugas.toLowerCase() ||
        String(t.id || '') === rawPetugas ||
        String(t.chatId || '') === rawPetugas ||
        (cleanUser.length >= 3 && (tNama.includes(cleanUser) || cleanUser.includes(tNama) || tUser.includes(cleanUser) || cleanUser.includes(tUser))) ||
        (firstWord.length >= 3 && (tNama.includes(firstWord) || tUser.includes(firstWord)))
      );
    });
    let targetTeknisi = matches.find(t => Boolean(t.chatId || t.chat_id)) || matches[0] || null;

    if (!targetTeknisi || (!targetTeknisi.chatId && !targetTeknisi.chat_id)) {
      try {
        const searchPattern = `username.ilike.%${cleanUser}%,nama.ilike.%${rawPetugas}%,username.ilike.%${firstWord}%,nama.ilike.%${firstWord}%`;
        const { data: dbPetugas } = await supabase
          .from('petugas')
          .select('id, nama, username, chat_id')
          .or(searchPattern)
          .not('chat_id', 'is', null)
          .limit(1);
        if (dbPetugas && dbPetugas.length > 0 && dbPetugas[0].chat_id) {
          targetTeknisi = {
            id: dbPetugas[0].id,
            nama: dbPetugas[0].nama,
            username: dbPetugas[0].username,
            chatId: dbPetugas[0].chat_id
          };
        }
      } catch (e) {
        console.warn("Fallback query Supabase petugas visit:", e);
      }
    }

    const chatId = targetTeknisi.chatId || targetTeknisi.chat_id;
    if (!chatId || String(chatId).trim().startsWith('-')) {
      console.warn("Batal kirim DM Telegram: chatId terdeteksi sebagai Group ID (" + chatId + ") atau tidak valid untuk", rawPetugas);
      return;
    }
    const rawNama = targetTeknisi.nama || rawPetugas;
    const namaAsli = escapeTelegramHtml(rawNama);
    const rawUsername = targetTeknisi.username ? (targetTeknisi.username.startsWith('@') ? targetTeknisi.username : '@' + targetTeknisi.username) : '';
    const usernameDisplay = escapeTelegramHtml(rawUsername);

    let msg = `🚨 <b>TIKET BARU (ASSIGNED)</b> 🚨\n\n`;
    msg += `Halo <b>${namaAsli} ${usernameDisplay ? `(${usernameDisplay})` : ''}</b>,\nKamu baru saja ditugaskan untuk mengecek kendala/visit berikut:\n\n`;
    msg += `🆔 <b>ID Pelanggan:</b> ${escapeTelegramHtml(payload.idPelanggan || '-')}\n`;
    msg += `👤 <b>Pelanggan:</b> ${escapeTelegramHtml(payload.namaPelanggan || '-')}\n`;
    msg += `📍 <b>Stasiun:</b> ${escapeTelegramHtml(payload.stasiun || '-')}\n`;
    if (payload.latitude && payload.longitude && payload.latitude !== '-' && payload.longitude !== '-') {
      const lat = encodeURIComponent(String(payload.latitude).trim());
      const lng = encodeURIComponent(String(payload.longitude).trim());
      msg += `🗺️ <b>Tikor:</b> <a href="https://www.google.com/maps/search/?api=1&query=${lat},${lng}">${escapeTelegramHtml(payload.latitude)}, ${escapeTelegramHtml(payload.longitude)}</a>\n`;
    } else {
      msg += `🗺️ <b>Tikor:</b> -\n`;
    }
    msg += `📞 <b>Kontak:</b> ${escapeTelegramHtml(payload.nomorHp || '-')}\n`;
    msg += `⚠️ <b>Keluhan:</b> ${escapeTelegramHtml(payload.keluhan || '-')}\n`;
    if (payload.catatan) {
      msg += `📝 <b>Catatan:</b> ${escapeTelegramHtml(payload.catatan)}\n`;
    }
    if (payload.evidence) {
      msg += `📸 <b>Evidence:</b> <a href="${escapeTelegramHtml(payload.evidence)}">Buka Foto Laporan</a>\n`;
    }
    msg += `\n<i>Mohon segera berkoordinasi dan tindak lanjuti. Jangan lupa update status ke bot (Close) setelah selesai. Semangat! 🛠️</i>`;

    // Coba kirim via sendPhoto jika ada foto evidence
    let sentPhotoSuccess = false;
    if (payload.evidence && String(payload.evidence).startsWith('http')) {
      try {
        const photoRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendPhoto`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            photo: payload.evidence,
            caption: msg.length <= 1024 ? msg : (msg.slice(0, 1020) + '...'),
            parse_mode: 'HTML'
          })
        });
        const photoJson = await photoRes.json().catch(() => null);
        if (photoJson && photoJson.ok) {
          sentPhotoSuccess = true;
          console.log("Berhasil kirim DM Telegram dengan Foto ke", rawNama, chatId);
        } else {
          console.warn("sendPhoto Telegram ditolak, fallback ke sendMessage:", photoJson?.description);
        }
      } catch (errP) {
        console.warn("Gagal sendPhoto Telegram, fallback ke sendMessage:", errP);
      }
    }

    if (!sentPhotoSuccess) {
      const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: msg,
          parse_mode: 'HTML',
          disable_web_page_preview: false
        })
      });
      const resJson = await res.json().catch(() => null);
      if (resJson && !resJson.ok) {
        console.warn("Gagal kirim DM Telegram ke", rawNama, chatId, resJson.description);
      } else {
        console.log("Berhasil kirim DM Assign Tiket ke", rawNama, chatId);
      }
    }
  } catch (err) {
    console.warn("Gagal kirim DM Telegram:", err);
  }
};

const sendTelegramAktivasiDM = async (payload, petugasList = []) => {
  try {
    if (!payload || !payload.petugas) return;
    const rawPetugas = String(payload.petugas || '').trim();
    if (!rawPetugas || rawPetugas === '-' || rawPetugas.toLowerCase().includes('kosongkan') || rawPetugas.toLowerCase().includes('belum ditugaskan')) return;
    const cleanUser = rawPetugas.replace(/^@/, '').toLowerCase();
    const firstWord = cleanUser.split(' ')[0];

    const allCandidates = [
      ...(Array.isArray(petugasList) ? petugasList : []),
      ...(Array.isArray(getCachedData('otas_teknisi_cache')) ? getCachedData('otas_teknisi_cache') : [])
    ];

    const matches = allCandidates.filter(t => {
      const tUser = String(t.username || '').replace(/^@/, '').toLowerCase();
      const tNama = String(t.nama || '').trim().toLowerCase();
      return (
        tUser === cleanUser ||
        tNama === rawPetugas.toLowerCase() ||
        String(t.id || '') === rawPetugas ||
        String(t.chatId || '') === rawPetugas ||
        (cleanUser.length >= 3 && (tNama.includes(cleanUser) || cleanUser.includes(tNama) || tUser.includes(cleanUser) || cleanUser.includes(tUser))) ||
        (firstWord.length >= 3 && (tNama.includes(firstWord) || tUser.includes(firstWord)))
      );
    });
    let targetTeknisi = matches.find(t => Boolean(t.chatId || t.chat_id)) || matches[0] || null;

    if (!targetTeknisi || (!targetTeknisi.chatId && !targetTeknisi.chat_id)) {
      try {
        const searchPattern = `username.ilike.%${cleanUser}%,nama.ilike.%${rawPetugas}%,username.ilike.%${firstWord}%,nama.ilike.%${firstWord}%`;
        const { data: dbPetugas } = await supabase
          .from('petugas')
          .select('id, nama, username, chat_id')
          .or(searchPattern)
          .not('chat_id', 'is', null)
          .limit(1);
        if (dbPetugas && dbPetugas.length > 0 && dbPetugas[0].chat_id) {
          targetTeknisi = {
            id: dbPetugas[0].id,
            nama: dbPetugas[0].nama,
            username: dbPetugas[0].username,
            chatId: dbPetugas[0].chat_id
          };
        }
      } catch (e) {
        console.warn("Fallback query Supabase petugas aktivasi:", e);
      }
    }

    const chatId = targetTeknisi.chatId || targetTeknisi.chat_id;
    if (!chatId || String(chatId).trim().startsWith('-')) {
      console.warn("Batal kirim DM Telegram Aktivasi: chatId terdeteksi sebagai Group ID (" + chatId + ") atau tidak valid untuk", rawPetugas);
      return;
    }
    const rawNama = targetTeknisi.nama || rawPetugas;
    const namaAsli = escapeTelegramHtml(rawNama);
    const rawUsername = targetTeknisi.username ? (targetTeknisi.username.startsWith('@') ? targetTeknisi.username : '@' + targetTeknisi.username) : '';
    const usernameDisplay = escapeTelegramHtml(rawUsername);

    let msg = `⚡ <b>PENUGASAN AKTIVASI / IKR BARU</b> ⚡\n\n`;
    msg += `Halo <b>${namaAsli} ${usernameDisplay ? `(${usernameDisplay})` : ''}</b>,\nKamu baru saja ditugaskan untuk melakukan instalasi / aktivasi pelanggan baru:\n\n`;
    msg += `🆔 <b>ID Pelanggan:</b> ${escapeTelegramHtml(payload.idPelanggan || '-')}\n`;
    msg += `👤 <b>Pelanggan:</b> ${escapeTelegramHtml(payload.namaPelanggan || '-')}\n`;
    msg += `📍 <b>Stasiun:</b> ${escapeTelegramHtml(payload.stasiun || '-')}\n`;
    msg += `🏠 <b>Alamat:</b> ${escapeTelegramHtml(payload.alamat || '-')}\n`;
    if (payload.latitude && payload.longitude && payload.latitude !== '-' && payload.longitude !== '-') {
      const lat = encodeURIComponent(String(payload.latitude).trim());
      const lng = encodeURIComponent(String(payload.longitude).trim());
      msg += `🗺️ <b>Tikor:</b> <a href="https://www.google.com/maps/search/?api=1&query=${lat},${lng}">${escapeTelegramHtml(payload.latitude)}, ${escapeTelegramHtml(payload.longitude)}</a>\n`;
    }
    msg += `📞 <b>Kontak:</b> ${escapeTelegramHtml(payload.nomorHp || '-')}\n`;
    if (payload.odpAktual) {
      msg += `🌐 <b>ODP / Port:</b> ${escapeTelegramHtml(payload.odpAktual)} ${payload.portOdp ? `(Port ${escapeTelegramHtml(payload.portOdp)})` : ''}\n`;
    }
    if (payload.tglIkr) {
      msg += `📅 <b>Jadwal IKR:</b> ${escapeTelegramHtml(payload.tglIkr)}\n`;
    }
    if (payload.catatan) {
      msg += `📝 <b>Catatan:</b> ${escapeTelegramHtml(payload.catatan)}\n`;
    }
    msg += `\n<i>Mohon segera berkoordinasi dengan pelanggan untuk jadwal instalasi. Semangat bertugas! 🛠️</i>`;

    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: msg,
        parse_mode: 'HTML',
        disable_web_page_preview: false
      })
    });
    const resJson = await res.json().catch(() => null);
    if (resJson && !resJson.ok) {
      console.warn("Gagal kirim DM Telegram Aktivasi ke", rawNama, chatId, resJson.description);
    } else {
      console.log("Berhasil kirim DM Assign Aktivasi ke", rawNama, chatId);
    }
  } catch (err) {
    console.warn("Gagal kirim DM Telegram Aktivasi:", err);
  }
};

const sendTelegramDismantleDM = async (payload, petugasList = []) => {
  try {
    if (!payload || !payload.petugas) return;
    const rawPetugas = String(payload.petugas || '').trim();
    if (!rawPetugas || rawPetugas === '-' || rawPetugas.toLowerCase().includes('kosongkan') || rawPetugas.toLowerCase().includes('belum ditugaskan')) return;
    const cleanUser = rawPetugas.replace(/^@/, '').toLowerCase();
    const firstWord = cleanUser.split(' ')[0];

    const allCandidates = [
      ...(Array.isArray(petugasList) ? petugasList : []),
      ...(Array.isArray(getCachedData('otas_teknisi_cache')) ? getCachedData('otas_teknisi_cache') : [])
    ];

    const matches = allCandidates.filter(t => {
      const tUser = String(t.username || '').replace(/^@/, '').toLowerCase();
      const tNama = String(t.nama || '').trim().toLowerCase();
      return (
        tUser === cleanUser ||
        tNama === rawPetugas.toLowerCase() ||
        String(t.id || '') === rawPetugas ||
        String(t.chatId || '') === rawPetugas ||
        (cleanUser.length >= 3 && (tNama.includes(cleanUser) || cleanUser.includes(tNama) || tUser.includes(cleanUser) || cleanUser.includes(tUser))) ||
        (firstWord.length >= 3 && (tNama.includes(firstWord) || tUser.includes(firstWord)))
      );
    });
    let targetTeknisi = matches.find(t => Boolean(t.chatId || t.chat_id)) || matches[0] || null;

    if (!targetTeknisi || (!targetTeknisi.chatId && !targetTeknisi.chat_id)) {
      try {
        const searchPattern = `username.ilike.%${cleanUser}%,nama.ilike.%${rawPetugas}%,username.ilike.%${firstWord}%,nama.ilike.%${firstWord}%`;
        const { data: dbPetugas } = await supabase
          .from('petugas')
          .select('id, nama, username, chat_id')
          .or(searchPattern)
          .not('chat_id', 'is', null)
          .limit(1);
        if (dbPetugas && dbPetugas.length > 0 && dbPetugas[0].chat_id) {
          targetTeknisi = {
            id: dbPetugas[0].id,
            nama: dbPetugas[0].nama,
            username: dbPetugas[0].username,
            chatId: dbPetugas[0].chat_id
          };
        }
      } catch (e) {
        console.warn("Fallback query Supabase petugas dismantle:", e);
      }
    }

    const chatId = targetTeknisi.chatId || targetTeknisi.chat_id;
    if (!chatId || String(chatId).trim().startsWith('-')) {
      console.warn("Batal kirim DM Telegram Dismantle: chatId terdeteksi sebagai Group ID (" + chatId + ") atau tidak valid untuk", rawPetugas);
      return;
    }
    const rawNama = targetTeknisi.nama || rawPetugas;
    const namaAsli = escapeTelegramHtml(rawNama);
    const rawUsername = targetTeknisi.username ? (targetTeknisi.username.startsWith('@') ? targetTeknisi.username : '@' + targetTeknisi.username) : '';
    const usernameDisplay = escapeTelegramHtml(rawUsername);

    let msg = `📦 <b>PENUGASAN DISMANTLE / TARIK PERANGKAT</b> 📦\n\n`;
    msg += `Halo <b>${namaAsli} ${usernameDisplay ? `(${usernameDisplay})` : ''}</b>,\nKamu ditugaskan untuk melakukan penarikan perangkat (dismantle) berikut:\n\n`;
    msg += `🆔 <b>ID Pelanggan:</b> ${escapeTelegramHtml(payload.idPelanggan || '-')}\n`;
    msg += `👤 <b>Pelanggan:</b> ${escapeTelegramHtml(payload.namaPelanggan || '-')}\n`;
    msg += `📍 <b>Stasiun:</b> ${escapeTelegramHtml(payload.stasiun || '-')}\n`;
    msg += `🏠 <b>Alamat:</b> ${escapeTelegramHtml(payload.alamat || '-')}\n`;
    if (payload.latitude && payload.longitude && payload.latitude !== '-' && payload.longitude !== '-') {
      const lat = encodeURIComponent(String(payload.latitude).trim());
      const lng = encodeURIComponent(String(payload.longitude).trim());
      msg += `🗺️ <b>Tikor:</b> <a href="https://www.google.com/maps/search/?api=1&query=${lat},${lng}">${escapeTelegramHtml(payload.latitude)}, ${escapeTelegramHtml(payload.longitude)}</a>\n`;
    }
    msg += `📞 <b>Kontak:</b> ${escapeTelegramHtml(payload.nomorHp || '-')}\n`;
    msg += `📟 <b>SN ONT Target:</b> ${escapeTelegramHtml(payload.snOnt || 'Cek perangkat di lokasi')}\n`;
    if (payload.tanggalDismantle) {
      msg += `📅 <b>Target Tarik:</b> ${escapeTelegramHtml(payload.tanggalDismantle)}\n`;
    }
    if (payload.reasonDismantle) {
      msg += `⚠️ <b>Alasan:</b> ${escapeTelegramHtml(payload.reasonDismantle)}\n`;
    }
    if (payload.catatan) {
      msg += `📝 <b>Catatan:</b> ${escapeTelegramHtml(payload.catatan)}\n`;
    }
    msg += `\n<i>Mohon amankan perangkat ONT + Adaptor dan jangan lupa foto dokumentasi saat penarikan. Terima kasih! 📦</i>`;

    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: msg,
        parse_mode: 'HTML',
        disable_web_page_preview: false
      })
    });
    const resJson = await res.json().catch(() => null);
    if (resJson && !resJson.ok) {
      console.warn("Gagal kirim DM Telegram Dismantle ke", rawNama, chatId, resJson.description);
    } else {
      console.log("Berhasil kirim DM Assign Dismantle ke", rawNama, chatId);
    }
  } catch (err) {
    console.warn("Gagal kirim DM Telegram Dismantle:", err);
  }
};


export {
  escapeTelegramHtml,
  sendTelegramVisitDM,
  sendTelegramAktivasiDM,
  sendTelegramDismantleDM
};
