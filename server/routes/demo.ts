import { Router } from 'express';
import { isPostgresConnected, rows, staffPool } from '../db';
import { currentElection, invalidateElectionCache, setDemoStatusOverride } from '../election';
import { resetMockStore, mockStore } from '../mockDemoStore';
import { ah } from './util';

export const demoRouter = Router();

/** Informasi status mode simulasi / demo */
demoRouter.get('/status', ah(async (_req, res) => {
  const el = await currentElection();
  res.json({
    status: 'OK',
    mode: isPostgresConnected ? 'POSTGRESQL' : 'MOCK_DEMO',
    election: {
      id: el.election_id,
      name: el.name,
      status: el.status,
      startAt: el.start_at,
      endAt: el.end_at,
      isDemo: true,
    },
    quickAccounts: {
      students: [
        { nim: '2305092001', name: 'Budi Pratama Hasibuan', status: 'VERIFIED (Siap Memilih)', class: 'TRPL-5A' },
        { nim: '2305092045', name: 'Siti Nurhaliza Tarigan', status: 'VOTED (Sudah Memilih - Terkunci)', class: 'TRPL-5B' },
        { nim: '2205081012', name: 'Rizky Ananda Tambunan', status: 'UNVERIFIED (Menunggu Verifikasi Kelas)', class: 'TK-5C' },
        { nim: '2405021088', name: 'Kevin Jonathan Sinaga', status: 'REMOTE_PENDING (Pengajuan Susulan Magang)', class: 'TRKE-3A' },
        { nim: '2405032014', name: 'Dewi Sartika Simanjuntak', status: 'PENDING_REVIEW (Perlu Perbaikan Data)', class: 'ABT-3C' },
      ],
      staff: [
        { role: 'KPUM (Ketua)', username: 'kpum', hint: 'Gunakan kata sandi akun resmi atau akun demo pengujian' },
        { role: 'KPUM (Operator)', username: 'kpum_opr', hint: 'Gunakan kata sandi akun resmi atau akun demo pengujian' },
        { role: 'BAWASRA', username: 'bawasra', hint: 'Gunakan kata sandi akun resmi atau akun demo pengujian' },
      ],
    },
  });
}));

/** Aktifkan / Buka Pemilihan Demo */
demoRouter.post('/activate', ah(async (_req, res) => {
  const el = await currentElection();
  setDemoStatusOverride('OPEN');

  if (isPostgresConnected) {
    try {
      await rows(staffPool, 'SELECT api.activate_demo_election(NULL::uuid, $1::uuid)', [el.election_id]);
    } catch (e: any) {
      console.warn('[demo] api.activate_demo_election notice:', e.message);
    }
  }

  mockStore.election.status = 'OPEN';
  mockStore.election.start_at = new Date(Date.now() - 3600_000);
  mockStore.election.end_at = new Date(Date.now() + 30 * 86400_000);
  invalidateElectionCache();

  res.json({
    status: 'OK',
    electionStatus: 'OPEN',
    message: 'Pemilihan simulasi berhasil dibuka kembali.',
  });
}));

/** Tutup Pemilihan Demo */
demoRouter.post('/close', ah(async (_req, res) => {
  const el = await currentElection();
  setDemoStatusOverride('CLOSED');

  if (isPostgresConnected) {
    try {
      await rows(staffPool, 'SELECT api.close_demo_election(NULL::uuid, $1::uuid)', [el.election_id]);
    } catch (e: any) {
      console.warn('[demo] api.close_demo_election notice:', e.message);
    }
  }

  mockStore.election.status = 'CLOSED';
  mockStore.election.end_at = new Date();
  invalidateElectionCache();

  res.json({
    status: 'OK',
    electionStatus: 'CLOSED',
    message: 'Pemilihan simulasi berhasil ditutup.',
  });
}));

/** Reset data suara & pemilih demo */
demoRouter.post('/reset', ah(async (_req, res) => {
  const el = await currentElection();
  setDemoStatusOverride(null);

  if (isPostgresConnected) {
    try {
      await rows(staffPool, 'SELECT api.reset_demo_election(NULL::uuid, $1::uuid)', [el.election_id]);
    } catch (e: any) {
      console.warn('[demo] api.reset_demo_election notice:', e.message);
    }
  }

  resetMockStore();
  invalidateElectionCache();

  res.json({
    status: 'OK',
    message: 'Data pemilih dan surat suara simulasi berhasil direset ke status awal.',
  });
}));

