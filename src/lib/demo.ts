/**
 * Mode Demo / Simulasi Pemilihan PEMIRA POLMED 2026.
 * Aktif secara otomatis pada lingkungan pengembangan (import.meta.env.DEV)
 * atau jika terdapat query parameter ?demo atau flag localStorage.
 * Pada build produksi (npm run build), IS_DEMO selalu false sehingga data demo
 * dan kredensial uji tidak pernah ditampilkan ke pemilih sungguhan.
 */
export const IS_DEMO =
  import.meta.env.DEV ||
  (typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).has('demo') ||
      window.localStorage.getItem('pemira_demo') === 'true'));

export const DEMO_STUDENTS = [
  {
    label: 'Budi Pratama (Terverifikasi · Siap Memilih)',
    nim: '2305092001',
    class: 'TRPL-5A',
    status: 'VERIFIED',
  },
  {
    label: 'Siti Nurhaliza (Sudah Memilih · NIM Terkunci)',
    nim: '2305092045',
    class: 'TRPL-5B',
    status: 'VOTED',
  },
  {
    label: 'Rizky Ananda (Belum Diverifikasi · Menunggu Kelas)',
    nim: '2205081012',
    class: 'TK-5C',
    status: 'UNVERIFIED',
  },
  {
    label: 'Kevin Jonathan (Pengajuan Susulan Magang)',
    nim: '2405021088',
    class: 'TRKE-3A',
    status: 'REMOTE_PENDING',
  },
  {
    label: 'Dewi Sartika (Data Perlu Perbaikan SIAKAD)',
    nim: '2405032014',
    class: 'ABT-3C',
    status: 'PENDING_REVIEW',
  },
];

export const DEMO_STAFF = [
  { label: 'KPUM (Ketua)', username: 'kpum', password: 'Kpum#2026', role: 'kpum' },
  { label: 'KPUM (Operator)', username: 'kpum_opr', password: 'Operator#2026', role: 'kpum' },
  { label: 'BAWASRA (Pengawas)', username: 'bawasra', password: 'Bawasra#2026', role: 'bawasra' },
];
