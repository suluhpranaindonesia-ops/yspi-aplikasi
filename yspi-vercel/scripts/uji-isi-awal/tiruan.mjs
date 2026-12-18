// scripts/uji-isi-awal/tiruan.mjs — data TIRUAN untuk isi-awal-orang.mjs (Tahap 2, bagian B).
// Data buatan sendiri, BUKAN data nyata. Tidak ada nomor/@lid/nama asli.
import { DatabaseSync } from 'node:sqlite';

// Jid grup tiruan (bukan grup nyata).
export const G1 = '120363000000000101@g.us'; // guru-pak -> Cilacap
export const G2 = '120363000000000102@g.us'; // guru-pak -> Banyumas & Purwokerto
export const G3 = '120363000000000201@g.us'; // ht-pouk -> POUK Sambu / Hamba Tuhan
export const G4 = '120363000000000301@g.us'; // bimbel-paud -> Bimbel & PAUD
export const GP = '120363000000000999@g.us'; // kecualikanGrup (YSPI team tiruan) -> pengurus

// Kunci orang tiruan.
export const LID1 = '1010000000000001@lid'; // di G1, G2, DAN GP -> pengurus (multi-komunitas)
export const NUM4 = '6281200000004@s.whatsapp.net'; // di G1 dan G3 -> peserta (multi-komunitas)
export const LID2 = '1010000000000002@lid'; // di G2 -> peserta
export const LID3 = '1010000000000003@lid'; // di G4 -> peserta
export const LID9 = '1010000000000009@lid'; // hanya di GP -> pengurus tanpa komunitas

// Komunitas tiruan (kode sama dengan migrasi 010, jid_grup tiruan).
export const KOMUNITAS_TIRUAN = [
  { kode: 'cilacap', nama: 'Cilacap', jid_grup: G1 },
  { kode: 'banyumas-purwokerto', nama: 'Banyumas & Purwokerto', jid_grup: G2 },
  { kode: 'pouk-sambu', nama: 'POUK Sambu / Hamba Tuhan', jid_grup: G3 },
  { kode: 'bimbel-paud', nama: 'Bimbel & PAUD', jid_grup: G4 },
];

// Setelan keaktifan tiruan (struktur sama dengan keaktifan\setelan.json).
export const SETELAN_TIRUAN = {
  keaktifan: {
    komunitas: [
      { kode: 'guru-pak', nama: 'Guru PAK', grup: [G1, G2], aktifHari: 14, diamHari: 28 },
      { kode: 'ht-pouk', nama: 'Hamba Tuhan POUK', grup: [G3], aktifHari: 14, diamHari: 28 },
      { kode: 'bimbel-paud', nama: 'Bimbel & PAUD', grup: [G4], aktifHari: 14, diamHari: 28 },
    ],
    kecualikan: [],
    kecualikanGrup: [GP],
  },
};

// anggota tiruan: grup -> daftar KUNCI orang (sudah deduplikasi, seperti anggota.json).
export const ANGGOTA_TIRUAN = {
  grup: {
    [G1]: [LID1, NUM4],
    [G2]: [LID1, LID2],
    [G3]: [NUM4],
    [G4]: [LID3],
    [GP]: [LID9, LID1],
  },
};

// wa.db tiruan DALAM MEMORI: skema sama dengan kolom yang dibaca kunci-orang & laporan-keaktifan.
export function buatDbTiruan() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE alias (jid TEXT PRIMARY KEY, utama TEXT NOT NULL, sumber TEXT);
    CREATE TABLE nomor (nomor TEXT PRIMARY KEY, jid TEXT NOT NULL);
    CREATE TABLE kontak (jid TEXT PRIMARY KEY, nama TEXT);
    CREATE TABLE pesan (id TEXT PRIMARY KEY, jid TEXT, ts INTEGER, pengirim TEXT, pengirimJid TEXT);
  `);
  const a = db.prepare('INSERT INTO alias (jid, utama, sumber) VALUES (?, ?, ?)');
  a.run('6281200000001@s.whatsapp.net', LID1, 'uji');
  a.run('6281200000009@s.whatsapp.net', LID9, 'uji');
  const n = db.prepare('INSERT INTO nomor (nomor, jid) VALUES (?, ?)');
  n.run('6281200000001', '6281200000001@s.whatsapp.net');
  n.run('6281200000004', NUM4);
  n.run('6281200000009', '6281200000009@s.whatsapp.net');
  const k = db.prepare('INSERT INTO kontak (jid, nama) VALUES (?, ?)');
  k.run(LID1, 'Guru Satu');
  k.run(NUM4, 'Guru Empat');
  k.run(LID3, 'Guru Tiga');
  k.run(LID9, 'Pengurus Sembilan');
  // LID2 tidak ada di kontak -> nama jatuh ke pesan.pengirim (cadangan).
  db.prepare('INSERT INTO pesan (id, jid, ts, pengirim, pengirimJid) VALUES (?, ?, ?, ?, ?)')
    .run('p1', G2, 1, 'Guru Dua', LID2);
  return db;
}
