import React, { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Loader2, Upload, X } from 'lucide-react';
import { DptImportResult, api, errMsg } from '../../lib/api';

const MAX_ROWS = 30_000;
const MAX_BYTES = 10 * 1024 * 1024; // server menerima JSON <= 6 MB

/** Pemetaan nama kolom yang diterima -> nama kolom yang dipakai server. */
const COLS: Record<string, string> = {
  nim: 'nim',
  nama: 'full_name', nama_lengkap: 'full_name', full_name: 'full_name', fullname: 'full_name',
  kode_prodi: 'study_program_code', prodi: 'study_program_code', study_program_code: 'study_program_code', kode_program_studi: 'study_program_code',
  semester: 'semester',
  kelas: 'class_name', class_name: 'class_name', nama_kelas: 'class_name',
  status: 'student_status', status_mahasiswa: 'student_status', student_status: 'student_status',
};
const REQUIRED = ['nim', 'full_name', 'study_program_code'];

/** Parser CSV kecil (kutip ganda, koma/titik-koma, baris baru di dalam kutip). */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const firstLine = t.split(/\r?\n/, 1)[0] ?? '';
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const out: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) out.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) out.push(row);
  return out;
}

interface Props { locked: boolean; onClose: () => void; onCommitted: () => void }

export const DptImportPanel: React.FC<Props> = ({ locked, onClose, onCommitted }) => {
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [result, setResult] = useState<DptImportResult | null>(null);
  const [busy, setBusy] = useState<'validate' | 'commit' | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState(false);

  const onFile = async (f: File | undefined) => {
    setResult(null); setMsg(null); setRows([]); setParseError(null); setDone(false);
    if (!f) return;
    setFileName(f.name);
    const isCsv = /\.csv$/i.test(f.name) || f.type === 'text/csv';
    const isExcel = /\.(xlsx|xls)$/i.test(f.name);

    if (!isCsv && !isExcel) {
      return setParseError('Gunakan berkas CSV (UTF-8) atau Excel (.xlsx/.xls).');
    }
    if (f.size > MAX_BYTES) return setParseError('Berkas terlalu besar (maks. 10 MB). Bagi menjadi beberapa berkas.');

    let grid: string[][] = [];
    try {
      if (isExcel) {
        const XLSX = await import('xlsx');
        const buffer = await f.arrayBuffer();
        const wb = XLSX.read(buffer, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        if (!sheetName) return setParseError('Berkas Excel kosong atau tidak memiliki lembar data.');
        const raw = XLSX.utils.sheet_to_json<(string | number | boolean)[]>(wb.Sheets[sheetName], { header: 1 });
        grid = raw.map((r) => r.map((c) => (c == null ? '' : String(c))));
      } else {
        grid = parseCsv(await f.text());
      }
    } catch (err: any) {
      return setParseError('Gagal membaca berkas: ' + (err.message || 'Format tidak didukung'));
    }

    if (grid.length < 2) return setParseError('Berkas kosong atau hanya berisi judul kolom.');
    const header = grid[0].map((h) => COLS[h.trim().toLowerCase().replace(/[\s-]+/g, '_')] ?? '');
    const missing = REQUIRED.filter((c) => !header.includes(c));
    if (missing.length) return setParseError(`Kolom wajib belum ada: ${missing.join(', ')}. Kolom yang dikenali: nim, nama, kode_prodi, semester, kelas, status.`);
    const body = grid.slice(1);
    if (body.length > MAX_ROWS) return setParseError(`Maksimal ${MAX_ROWS.toLocaleString('id-ID')} baris per impor.`);
    setRows(body.map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()]).filter(([h]) => h))));
  };

  const validate = async () => {
    if (busy || !rows.length) return;
    setBusy('validate'); setMsg(null);
    try { setResult(await api.dptImport(fileName || 'import.csv', rows)); }
    catch (e) { setMsg({ ok: false, text: errMsg(e) }); } finally { setBusy(null); }
  };

  const commit = async () => {
    if (busy || !result) return;
    const skip = result.rejected;
    if (!window.confirm(`Impor ${result.valid.toLocaleString('id-ID')} baris valid ke DPT?${skip ? `\n\n${skip.toLocaleString('id-ID')} baris yang ditolak TIDAK akan diimpor.` : ''}\n\nPerubahan tercatat di audit log.`)) return;
    setBusy('commit'); setMsg(null);
    try { await api.dptCommit(result.batchId); setDone(true); setMsg({ ok: true, text: 'Impor DPT berhasil.' }); onCommitted(); }
    catch (e) { setMsg({ ok: false, text: errMsg(e) }); } finally { setBusy(null); }
  };

  return (
    <div className="rounded-2xl border border-line bg-surface/60 p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-navy flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-leaf" />
            Impor DPT dari Excel (.xlsx) / CSV
          </h4>
          <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
            Mendukung berkas Excel (<span className="font-mono">.xlsx</span> / <span className="font-mono">.xls</span>) dan CSV (UTF-8).
            Kolom: <span className="font-mono">nim, nama, kode_prodi, semester, kelas, status</span>. Jurusan ditentukan dari kode program studi.
            Setiap berkas divalidasi dulu (NIM ganda, data kosong/tidak valid) dan tidak mengubah DPT sebelum Anda konfirmasi.
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Tutup" className="text-muted hover:text-ink cursor-pointer"><X className="w-4 h-4" /></button>
      </div>

      {locked ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><AlertCircle className="w-4 h-4 shrink-0" />DPT sudah dibekukan. Perubahan setelah beku hanya lewat pengajuan satu petugas dan persetujuan petugas lain.</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={input}
              type="file"
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              className="sr-only"
              id="dpt-file"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            <label htmlFor="dpt-file" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-xs font-semibold text-navy hover:border-brand/40 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-leaf" />
              Pilih berkas Excel / CSV
            </label>
            <span className="text-xs text-muted truncate">{fileName || 'Belum ada berkas'}</span>
          </div>

          {parseError && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"><AlertCircle className="w-4 h-4 shrink-0" /><span>{parseError}</span></div>}

          {rows.length > 0 && !result && (
            <div className="space-y-3">
              <div className="overflow-x-auto rounded-xl border border-line bg-white">
                <table className="w-full text-[11px] text-left">
                  <thead className="bg-surface text-navy font-bold"><tr>{['nim', 'full_name', 'study_program_code', 'semester', 'class_name', 'student_status'].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
                  <tbody className="divide-y divide-line">
                    {rows.slice(0, 5).map((r, i) => <tr key={i}>{['nim', 'full_name', 'study_program_code', 'semester', 'class_name', 'student_status'].map((h) => <td key={h} className="px-3 py-1.5 font-mono">{r[h] ?? ''}</td>)}</tr>)}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-muted">Pratinjau 5 dari {rows.length.toLocaleString('id-ID')} baris.</p>
              <button type="button" onClick={validate} disabled={!!busy} className="inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-2.5 text-xs font-bold text-white hover:bg-brand cursor-pointer disabled:opacity-60">
                {busy === 'validate' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Validasi {rows.length.toLocaleString('id-ID')} baris
              </button>
            </div>
          )}

          {result && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                {[['Total baris', result.total, 'text-navy'], ['Valid', result.valid, 'text-emerald-700'], ['Ditolak', result.rejected, result.rejected ? 'text-rose-700' : 'text-slate-600']].map(([l, v, c]) => (
                  <div key={String(l)} className="rounded-xl border border-line bg-white py-2"><div className="text-[10px] text-muted">{l}</div><div className={`text-lg font-extrabold tabular-nums ${c}`}>{Number(v).toLocaleString('id-ID')}</div></div>
                ))}
              </div>
              {result.rejectedSample.length > 0 && (
                <div className="rounded-xl border border-rose-200 bg-white p-3 text-[11px] space-y-1">
                  <div className="font-bold text-rose-800">Contoh baris ditolak (maks. 20):</div>
                  {result.rejectedSample.map((s) => <div key={s.row} className="text-rose-900"><span className="font-mono">Baris {s.row + 1}</span> · <span className="font-mono">{s.nim ?? '(kosong)'}</span> — {s.error}</div>)}
                </div>
              )}
              {!done && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={commit} disabled={!!busy || result.valid === 0} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 cursor-pointer disabled:opacity-50">
                    {busy === 'commit' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}Impor {result.valid.toLocaleString('id-ID')} baris valid
                  </button>
                  <button type="button" onClick={() => { setResult(null); setRows([]); setFileName(''); if (input.current) input.current.value = ''; }} className="rounded-xl border border-line bg-white px-4 py-2.5 text-xs font-semibold text-muted cursor-pointer">Pilih berkas lain</button>
                </div>
              )}
            </div>
          )}

          {msg && <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>{msg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}<span>{msg.text}</span></div>}
        </>
      )}
    </div>
  );
};
