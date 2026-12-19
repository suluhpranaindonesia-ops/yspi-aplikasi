"use client";
// Halaman tautan pribadi /t/[token] — kartu renungan tanpa login. Memakai komponen & warna
// yang sudah ada di web ini (panel, badge, brand merah #b8222c). Tidak ada data pribadi lain.
import { useEffect, useState, useCallback } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Lightbulb, Send, CheckCircle2, AlertCircle } from 'lucide-react';

type Kartu = {
  id: string; kode: string; judul: string; ayat_rujukan: string; ayat_teks: string;
  isi: string; renungkan: string; terkirim_pada: string; sudah_dijawab: boolean;
};
type HasilLihat = { status: 'berlaku' | 'tidak berlaku'; kartu: Kartu[] };

const CONFIG_TIDAK_SIAP = 'Renungan belum tersedia. Silakan coba lagi nanti.';

export function TriviaTautan({ token }: { token: string }) {
  const [keadaan, setKeadaan] = useState<'memuat' | 'tidak-berlaku' | 'kosong' | 'siap' | 'galat'>('memuat');
  const [kartu, setKartu] = useState<Kartu[]>([]);
  const [jawaban, setJawaban] = useState('');
  const [mengirim, setMengirim] = useState(false);
  const [pesan, setPesan] = useState('');
  const [salah, setSalah] = useState(false);

  const muat = useCallback(async () => {
    setKeadaan('memuat'); setPesan(''); setSalah(false);
    try {
      const cfg = await fetch('/api/auth-config', { cache: 'no-store' }).then((r) => r.json());
      if (!cfg.enabled || !cfg.ready || !cfg.url || !cfg.key) { setKeadaan('galat'); setPesan(CONFIG_TIDAK_SIAP); return; }
      const db = createClient(cfg.url, cfg.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const { data, error } = await db.rpc('trivia_tautan_lihat', { p_token: token });
      if (error) throw error;
      const hasil = data as HasilLihat;
      if (!hasil || hasil.status !== 'berlaku') { setKeadaan('tidak-berlaku'); return; }
      setKartu(Array.isArray(hasil.kartu) ? hasil.kartu : []);
      setKeadaan(Array.isArray(hasil.kartu) && hasil.kartu.length ? 'siap' : 'kosong');
    } catch {
      setKeadaan('galat'); setPesan('Renungan belum bisa dimuat. Periksa sambungan lalu coba lagi.');
    }
  }, [token]);

  useEffect(() => { void muat(); }, [muat]);

  async function kirim(e: React.FormEvent) {
    e.preventDefault();
    const isi = jawaban.trim();
    if (!isi || isi.length > 2000 || mengirim) return;
    const terakhir = kartu[0];
    if (!terakhir) return;
    setMengirim(true); setPesan(''); setSalah(false);
    try {
      const cfg = await fetch('/api/auth-config', { cache: 'no-store' }).then((r) => r.json());
      if (!cfg.enabled || !cfg.ready || !cfg.url || !cfg.key) { setPesan(CONFIG_TIDAK_SIAP); setSalah(true); return; }
      const db = createClient(cfg.url, cfg.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const { data, error } = await db.rpc('trivia_tautan_jawab', { p_token: token, p_kartu: terakhir.id, p_jawaban: isi });
      if (error) throw error;
      const s = (data as { status?: string })?.status;
      if (s === 'terkirim') { setPesan('Jawaban tersimpan. Terima kasih.'); setSalah(false); setJawaban(''); void muat(); }
      else if (s === 'terlalu banyak') { setPesan('Terlalu banyak kiriman dalam sejam terakhir. Coba lagi nanti.'); setSalah(true); }
      else if (s === 'jawaban tidak sah') { setPesan('Jawaban harus 1–2000 huruf.'); setSalah(true); }
      else if (s === 'kartu tidak berlaku') { setPesan('Kartu ini tidak lagi bisa dijawab.'); setSalah(true); }
      else { setPesan('Tautan ini tidak berlaku.'); setSalah(true); }
    } catch {
      setPesan('Jawaban belum tersimpan. Coba lagi.'); setSalah(true);
    } finally { setMengirim(false); }
  }

  const terakhir = kartu[0];
  const sebelumnya = kartu.slice(1);

  return (
    <main className="trivia-shell" lang="id">
      <header className="trivia-kepala">
        <img src="/logo-yspi.png" alt="Yayasan Suluh Prana Indonesia" className="trivia-logo" />
        <span className="workspace-label">RENUNGAN YSPI</span>
      </header>

      {keadaan === 'memuat' && (
        <section className="panel trivia-panel"><div className="empty"><Lightbulb size={30} /><h3>Memuat renungan…</h3></div></section>
      )}

      {keadaan === 'tidak-berlaku' && (
        <section className="panel trivia-panel"><div className="empty"><AlertCircle size={30} /><h3>Tautan ini tidak berlaku</h3><p>Minta tautan renungan yang baru dari pengurus YSPI.</p></div></section>
      )}

      {keadaan === 'galat' && (
        <section className="panel trivia-panel"><div className="empty"><AlertCircle size={30} /><h3>{pesan}</h3></div></section>
      )}

      {keadaan === 'kosong' && (
        <section className="panel trivia-panel"><div className="empty"><Lightbulb size={30} /><h3>Belum ada renungan</h3><p>Kartu renungan akan tampil di sini setelah dikirim ke komunitas Anda.</p></div></section>
      )}

      {keadaan === 'siap' && terakhir && (
        <>
          <section className="panel trivia-kartu" aria-label="Renungan hari ini">
            <div className="trivia-jenis">Renungan terbaru</div>
            <h1>{terakhir.judul}</h1>
            {terakhir.ayat_rujukan && (
              <p className="trivia-ayat">
                <span className="trivia-ayat-rujukan">{terakhir.ayat_rujukan} (TB 1974)</span>
                {terakhir.ayat_teks && <span className="trivia-ayat-teks">{terakhir.ayat_teks}</span>}
              </p>
            )}
            {terakhir.isi && <p className="trivia-isi">{terakhir.isi}</p>}
            {terakhir.renungkan && <p className="trivia-renungkan"><strong>Renungkan:</strong> {terakhir.renungkan}</p>}

            {terakhir.sudah_dijawab ? (
              <div className="trivia-sudah" role="status"><CheckCircle2 size={18} /> Jawaban Anda sudah tercatat.</div>
            ) : (
              <form className="trivia-form" onSubmit={kirim}>
                <label htmlFor="trivia-jawaban">Jawaban Anda</label>
                <textarea id="trivia-jawaban" rows={4} maxLength={2000} placeholder="Tulis jawaban Anda di sini…"
                  value={jawaban} onChange={(e) => setJawaban(e.target.value)} aria-describedby="trivia-bantuan" />
                <small id="trivia-bantuan" className="trivia-hitung">{jawaban.length}/2000 huruf</small>
                <div className="trivia-form-aksi">
                  <button className="primary" type="submit" disabled={!jawaban.trim() || mengirim}><Send size={16} />{mengirim ? 'Menyimpan…' : 'Kirim jawaban'}</button>
                </div>
                {pesan && <p className={salah ? 'trivia-pesan salah' : 'trivia-pesan'} role="status">{pesan}</p>}
              </form>
            )}
          </section>

          {sebelumnya.length > 0 && (
            <section className="trivia-lama" aria-label="Renungan sebelumnya">
              <h2>Renungan sebelumnya</h2>
              <div className="trivia-daftar">
                {sebelumnya.map((k) => (
                  <details className="panel trivia-lama-item" key={k.id}>
                    <summary>
                      <span>{k.judul}</span>
                      {k.sudah_dijawab ? <span className="badge green">Dijawab</span> : <span className="badge">Belum dijawab</span>}
                    </summary>
                    <div className="trivia-lama-isi">
                      {k.ayat_rujukan && <p className="trivia-ayat"><span className="trivia-ayat-rujukan">{k.ayat_rujukan} (TB 1974)</span>{k.ayat_teks && <span className="trivia-ayat-teks">{k.ayat_teks}</span>}</p>}
                      {k.isi && <p className="trivia-isi">{k.isi}</p>}
                      {k.renungkan && <p className="trivia-renungkan"><strong>Renungkan:</strong> {k.renungkan}</p>}
                    </div>
                  </details>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
