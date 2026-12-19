import { TriviaTautan } from './tautan';
// Halaman tautan pribadi /t/[token] (Tahap 3): tanpa login. Token hanya hash yang disimpan
// di database; halaman ini memakai kunci publishable lewat /api/auth-config, lalu memanggil
// dua fungsi security definer (trivia_tautan_lihat / trivia_tautan_jawab) via Supabase REST.
// Header noindex & Referrer-Policy no-referrer dipasang di next.config.ts.
export const dynamic = 'force-dynamic';
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TriviaTautan token={token} />;
}
