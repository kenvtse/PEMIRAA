import { one, publicPool } from './db';
import { config } from './config';

export interface ElectionRow {
  election_id: string;
  name: string;
  status: string;
  start_at: Date;
  end_at: Date;
}

let cache: { at: number; row: ElectionRow } | null = null;
let demoStatusOverride: 'OPEN' | 'CLOSED' | 'CERTIFIED' | null = null;

export function setDemoStatusOverride(status: 'OPEN' | 'CLOSED' | 'CERTIFIED' | null) {
  demoStatusOverride = status;
  cache = null;
}

export function getDemoStatusOverride(): 'OPEN' | 'CLOSED' | 'CERTIFIED' | null {
  return demoStatusOverride;
}

/** Pemira yang sedang dipakai: ELECTION_ID dari .env, atau yang terbaru dan bukan DRAFT. Di-cache 15 detik. */
export async function currentElection(): Promise<ElectionRow> {
  if (cache && Date.now() - cache.at < 15_000) {
    if (demoStatusOverride) {
      return {
        ...cache.row,
        status: demoStatusOverride,
        end_at: demoStatusOverride === 'OPEN' ? new Date(Date.now() + 30 * 86400_000) : cache.row.end_at,
      };
    }
    return cache.row;
  }
  const row = config.electionId
    ? await one<ElectionRow>(publicPool, 'SELECT * FROM api.v_election_public WHERE election_id = $1::uuid', [config.electionId])
    : await one<ElectionRow>(publicPool, 'SELECT * FROM api.v_election_public ORDER BY start_at DESC LIMIT 1');
  if (!row) throw new Error('Belum ada Pemira yang berstatus selain DRAFT di database.');
  cache = { at: Date.now(), row };
  if (demoStatusOverride) {
    return {
      ...row,
      status: demoStatusOverride,
      end_at: demoStatusOverride === 'OPEN' ? new Date(Date.now() + 30 * 86400_000) : row.end_at,
    };
  }
  return row;
}

export const invalidateElectionCache = () => { cache = null; };
