"use client";
// Panel jadwal trivia (Tahap 3): daftar jadwal kirim 14 hari ke depan per komunitas.
// Pengurus melihat; admin menyetujui (ditahan→terjadwal) atau menahan (terjadwal→ditahan).
// Menambah/menyunting kartu & jadwal lewat skrip/SQL, bukan lewat panel ini.
import { useEffect, useState } from 'react';
import { authenticatedFetch } from '@/lib/supabase-client';
import { toast } from 'sonner';
import { CalendarClock, RefreshCw, Check, Pause } from 'lucide-react';

type Jadwal = {
  id: string; kartu_id: string; waktu: string; status: string; dicoba: number;
  terkirim_pada: string | null; galat: string;
  kartu: { judul: string; status: string } | null;
  komunitas: { nama: string; kode: string } | null;
};

const STATUS_LABEL: Record<string, string> = {
  ditahan: 'Ditahan', terjadwal: 'Terjadwal', mengirim: 'Mengirim', terkirim: 'Terkirim', gagal: 'Gagal',
};
const STATUS_BADGE: Record<string, string> = {
  ditahan: 'amber', terjadwal: 'green', mengirim: 'amber', terkirim: 'green', gagal: 'red',
};

const waktuTampil = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export function JadwalTrivia({ role }: { role: string }) {
  const [jadwal, setJadwal] = useState<Jadwal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sibuk, setSibuk] = useState<string | null>(null);
  const admin = role === 'admin';

  async function muat() {
    setLoading(true); setError('');
    try {
      const r = await authenticatedFetch('/api/jadwal', { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Jadwal belum bisa dimuat.');
      setJadwal(Array.isArray(d.jadwal) ? d.jadwal : []);
    } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }

  async function ubah(j: Jadwal, status: 'terjadwal' | 'ditahan') {
    setSibuk(j.id);
    try {
      const r = await authenticatedFetch('/api/jadwal', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: j.id, status }) });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Perubahan belum tersimpan.');
      toast.success(status === 'terjadwal' ? 'Jadwal disetujui' : 'Jadwal ditahan');
      await muat();
    } catch (e) { toast.error((e as Error).message); } finally { setSibuk(null); }
  }

  useEffect(() => { void muat(); }, []);

  const grup = new Map<string, Jadwal[]>();
  for (const j of jadwal) {
    const nama = j.komunitas?.nama || 'Tanpa komunitas';
    if (!grup.has(nama)) grup.set(nama, []);
    grup.get(nama)!.push(j);
  }

  return (
    <div className="jadwal-space">
      <section className="panel compact jejak-intro">
        <div>
          <h2>Jadwal <em>trivia renungan</em></h2>
          <p className="muted">Kartu renungan dikirim otomatis ke grup komunitas oleh pengirim terjadwal di komputer kantor. Jadwal baru selalu berstatus <strong>Ditahan</strong> sampai disetujui admin. Menambah kartu dan jadwal lewat skrip/SQL.</p>
        </div>
        <div className="jadwal-baris-aksi">
          <button className="secondary" onClick={() => void muat()}><RefreshCw size={16} />Perbarui</button>
        </div>
      </section>

      {error && <div className="error" role="alert">{error}<button onClick={() => void muat()}>Coba lagi</button></div>}

      {loading ? (
        <section className="panel"><div className="empty"><CalendarClock size={30} /><h3>Memuat jadwal…</h3></div></section>
      ) : grup.size === 0 ? (
        <section className="panel"><div className="empty"><CalendarClock size={30} /><h3>Belum ada jadwal</h3><p>Jadwal kirim 14 hari ke depan akan tampil di sini.</p></div></section>
      ) : (
        [...grup.entries()].map(([nama, daftar]) => (
          <section className="jadwal-grup" key={nama}>
            <h3>{nama}</h3>
            {daftar.map((j) => (
              <div className="jadwal-baris" key={j.id}>
                <div>
                  <div className="judul">{j.kartu?.judul || 'Kartu terhapus'}</div>
                  <div className="meta">
                    <span>{waktuTampil(j.waktu)}</span>
                    <span className={`badge ${STATUS_BADGE[j.status] || ''}`}>{STATUS_LABEL[j.status] || j.status}</span>
                    {j.status === 'gagal' && j.galat && <span title={j.galat}>Gagal · {j.dicoba}x</span>}
                    {j.kartu && j.kartu.status !== 'terbit' && j.status !== 'terkirim' && <span className="badge amber" title="Pengirim hanya mengirim kartu berstatus terbit.">Kartu masih draf, tidak akan dikirim</span>}
                  </div>
                </div>
                {admin && j.status === 'ditahan' && (
                  <div className="jadwal-baris-aksi"><button className="primary" disabled={sibuk === j.id} onClick={() => void ubah(j, 'terjadwal')}><Check size={16} />Setujui</button></div>
                )}
                {admin && j.status === 'terjadwal' && (
                  <div className="jadwal-baris-aksi"><button className="secondary" disabled={sibuk === j.id} onClick={() => void ubah(j, 'ditahan')}><Pause size={16} />Tahan</button></div>
                )}
              </div>
            ))}
          </section>
        ))
      )}
    </div>
  );
}
