import crypto from 'node:crypto';
import { mockStore, resetMockStore } from './mockDemoStore';

export async function mockDbQuery<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const s = sql.trim().toLowerCase();

  // 1. Health check / SELECT 1
  if (s === 'select 1') {
    return [{ '?column?': 1 }] as any;
  }

  // 2. api.tick()
  if (s.includes('api.tick()')) {
    // Tick mock: expired sessions
    const now = new Date();
    for (const vs of mockStore.voterSessions) {
      if (vs.status === 'ACTIVE' && vs.expiresAt <= now) vs.status = 'EXPIRED';
    }
    return [] as any;
  }

  // 3. currentElection / v_election_public
  if (s.includes('api.v_election_public')) {
    const el = mockStore.election;
    return [{
      election_id: el.id,
      name: el.name,
      status: el.status,
      start_at: el.start_at,
      end_at: el.end_at,
    }] as any;
  }

  // 4. v_turnout
  if (s.includes('api.v_turnout ') || s.endsWith('api.v_turnout')) {
    const total = mockStore.students.length;
    const voted = mockStore.students.filter((st) => st.participationStatus === 'VOTED').length;
    const notVoted = total - voted;
    const pct = total > 0 ? Math.round((voted / total) * 1000) / 10 : 0;
    return [{
      election_id: mockStore.election.id,
      total_dpt: total,
      voted,
      not_voted: notVoted,
      participation_pct: pct,
      updated_at: new Date().toISOString(),
    }] as any;
  }

  // 5. v_turnout_by_prodi
  if (s.includes('api.v_turnout_by_prodi')) {
    const out: any[] = [];
    for (const p of mockStore.studyPrograms) {
      const studs = mockStore.students.filter((st) => st.prodiId === p.id);
      const total = studs.length;
      const voted = studs.filter((st) => st.participationStatus === 'VOTED').length;
      const pct = total > 0 ? Math.round((voted / total) * 1000) / 10 : 0;
      out.push({
        election_id: mockStore.election.id,
        prodi: p.name,
        total,
        voted,
        participation_pct: pct,
      });
    }
    return out as any;
  }

  // 6. v_turnout_hourly
  if (s.includes('api.v_turnout_hourly')) {
    const now = new Date();
    const h1 = new Date(now.getTime() - 3600_000).toISOString();
    const h2 = new Date(now.getTime() - 7200_000).toISOString();
    return [
      { election_id: mockStore.election.id, hour_start: h2, votes: 1 },
      { election_id: mockStore.election.id, hour_start: h1, votes: 1 },
    ] as any;
  }

  // 7. v_election_phases
  if (s.includes('api.v_election_phases')) {
    return mockStore.phases.map((p) => ({
      election_id: mockStore.election.id,
      phase_id: p.id,
      sort_order: p.sortOrder,
      phase_name: p.phaseName,
      start_at: p.startAt,
      end_at: p.endAt,
      description: p.description,
    })) as any;
  }

  // 8. v_announcements_public
  if (s.includes('api.v_announcements_public')) {
    return mockStore.announcements.map((a) => ({
      election_id: mockStore.election.id,
      announcement_id: a.id,
      title: a.title,
      category: a.category,
      summary: a.summary,
      content: a.content,
      is_important: a.isImportant,
      published_at: a.publishedAt,
    })) as any;
  }

  // 9. v_candidates_detail
  if (s.includes('api.v_candidates_detail')) {
    return mockStore.candidates.map((c) => ({
      election_id: mockStore.election.id,
      ticket_id: c.ticketId,
      ticket_number: c.ticketNumber,
      tagline: c.tagline,
      photo_path: c.photoPath,
      vision_summary: c.visionSummary,
      vision: c.vision,
      mission_summary: c.missionSummary,
      mission: c.mission,
      registered_at: c.registeredAt,
      ketua_name: c.ketuaName,
      ketua_prodi: c.ketuaProdi,
      ketua_semester: c.ketuaSemester,
      ketua_profile: c.ketuaBio,
      wakil_name: c.wakilName,
      wakil_prodi: c.wakilProdi,
      wakil_semester: c.wakilSemester,
      wakil_profile: c.wakilBio,
      programs: c.programs,
      org_history: c.orgHistory,
    })) as any;
  }

  // 10. v_public_results
  if (s.includes('api.v_public_results')) {
    if (mockStore.election.status !== 'CERTIFIED' && mockStore.election.status !== 'ARCHIVED') {
      return [] as any;
    }
    const lastRun = mockStore.tallyRuns.find((r) => r.status === 'CERTIFIED');
    if (!lastRun) return [] as any;

    const totalVotes = lastRun.results.reduce((acc, r) => acc + r.votes, 0);
    return lastRun.results.map((r) => {
      const cand = mockStore.candidates.find((c) => c.ticketId === r.ticketId);
      const pct = totalVotes > 0 ? Math.round((r.votes / totalVotes) * 10000) / 100 : 0;
      return {
        election_id: mockStore.election.id,
        ticket_number: cand?.ticketNumber ?? 1,
        tagline: cand?.tagline ?? '',
        votes: r.votes,
        vote_pct: pct,
        result_hash: lastRun.resultHash,
        certified_at: lastRun.certifiedAt,
      };
    }) as any;
  }

  // 11. login_nim
  if (s.includes('api.login_nim(')) {
    const nim = String(params[1] ?? '').trim();
    const sessionCode = params[4] ? String(params[4]).trim() : null;

    if (mockStore.election.status !== 'OPEN') {
      return [{ status_code: 'CLOSED' }] as any;
    }

    const student = mockStore.students.find((st) => st.nim === nim);
    if (!student) return [{ status_code: 'NOT_FOUND' }] as any;
    if (student.eligibilityStatus === 'PENDING_REVIEW' || student.eligibilityStatus === 'INELIGIBLE') {
      return [{ status_code: 'NOT_ELIGIBLE' }] as any;
    }
    if (student.participationStatus === 'VOTED') {
      return [{ status_code: 'ALREADY_VOTED' }] as any;
    }

    const prodi = mockStore.studyPrograms.find((p) => p.id === student.prodiId);
    const cls = mockStore.classes.find((c) => c.id === student.classId);
    const maskedNim = nim.length >= 8 ? `${nim.slice(0, 6)}••••` : nim;

    if (student.verificationStatus === 'UNVERIFIED') {
      return [{
        status_code: 'WAITING_VERIFICATION',
        student_name: student.fullName,
        masked_nim: maskedNim,
        prodi_name: prodi?.name ?? '',
        semester_no: cls?.semester ?? 0,
        class_label: cls?.className ?? '-',
      }] as any;
    }
    if (student.verificationStatus === 'REMOTE_PENDING') {
      return [{
        status_code: 'REMOTE_SUBMITTED',
        student_name: student.fullName,
        masked_nim: maskedNim,
        prodi_name: prodi?.name ?? '',
        semester_no: cls?.semester ?? 0,
        class_label: cls?.className ?? '-',
      }] as any;
    }
    if (student.verificationStatus === 'REJECTED') {
      return [{
        status_code: 'REJECTED',
        student_name: student.fullName,
        masked_nim: maskedNim,
        prodi_name: prodi?.name ?? '',
        semester_no: cls?.semester ?? 0,
        class_label: cls?.className ?? '-',
      }] as any;
    }

    // VERIFIED: buat sesi
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    mockStore.voterSessions.push({
      id: crypto.randomUUID(),
      studentId: student.id,
      token,
      expiresAt,
      status: 'ACTIVE',
    });

    return [{
      status_code: 'OK',
      session_token: token,
      session_expires_at: expiresAt.toISOString(),
      student_name: student.fullName,
      masked_nim: maskedNim,
      prodi_name: prodi?.name ?? '',
      semester_no: cls?.semester ?? 0,
      class_label: cls?.className ?? '-',
    }] as any;
  }

  // 12. check_voter_status
  if (s.includes('api.check_voter_status(')) {
    const nim = String(params[1] ?? '').trim();
    const student = mockStore.students.find((st) => st.nim === nim);
    if (!student) return [{ status_code: 'NOT_FOUND' }] as any;

    const prodi = mockStore.studyPrograms.find((p) => p.id === student.prodiId);
    const dept = mockStore.departments.find((d) => d.id === prodi?.deptId);
    const cls = mockStore.classes.find((c) => c.id === student.classId);
    const maskedNim = nim.length >= 8 ? `${nim.slice(0, 6)}••••` : nim;

    const session = mockStore.classSessions.find((cs) => cs.classId === cls?.id && !cs.closedAt);
    const sessionStatus = session ? 'IN_PROGRESS' : 'NOT_STARTED';

    let code: string = student.verificationStatus;
    if (student.participationStatus === 'VOTED') code = 'ALREADY_VOTED';
    else if (student.eligibilityStatus !== 'ELIGIBLE') code = 'NOT_ELIGIBLE';

    return [{
      status_code: code,
      student_name: student.fullName,
      masked_nim: maskedNim,
      department_name: dept?.name ?? '',
      prodi_name: prodi?.name ?? '',
      class_name: cls?.className ?? '-',
      semester_no: cls?.semester ?? 0,
      verification_status: student.verificationStatus,
      verification_method: student.verificationMethod,
      class_session_status: sessionStatus,
    }] as any;
  }

  // 13. submit_remote_verification
  if (s.includes('api.submit_remote_verification(')) {
    const nim = String(params[1] ?? '').trim();
    const cat = String(params[2] ?? '').trim().toUpperCase();
    const reason = String(params[3] ?? '').trim();
    const url = params[4] ? String(params[4]).trim() : null;

    const student = mockStore.students.find((st) => st.nim === nim);
    if (!student) return [{ code: 'NOT_FOUND' }] as any;
    if (student.participationStatus === 'VOTED') return [{ code: 'ALREADY_VOTED' }] as any;

    student.verificationStatus = 'REMOTE_PENDING';
    student.remoteReasonCategory = cat;
    student.remoteReasonText = reason;
    student.remoteEvidenceUrl = url;
    student.remoteSubmittedAt = new Date().toISOString();

    mockStore.auditLogs.unshift({
      id: crypto.randomUUID(),
      timestamp: new Date().toLocaleString('id-ID'),
      actor: student.fullName,
      role: 'MAHASISWA',
      actionType: 'PENGAJUAN_VERIFIKASI_SUSULAN',
      targetType: 'voter_eligibility',
      targetId: student.id,
      status: 'SUCCESS',
      metadata: { category: cat },
    });

    return [{ code: 'OK' }] as any;
  }

  // 14. cast_vote
  if (s.includes('api.cast_vote(')) {
    const token = String(params[0] ?? '').trim();
    const ticketId = String(params[1] ?? '').trim();

    const sess = mockStore.voterSessions.find((vs) => vs.token === token && vs.status === 'ACTIVE');
    if (!sess) return [{ status_code: 'SESSION_INVALID' }] as any;

    const student = mockStore.students.find((st) => st.id === sess.studentId);
    if (!student || student.participationStatus === 'VOTED') {
      return [{ status_code: 'ALREADY_VOTED' }] as any;
    }

    const cand = mockStore.candidates.find((c) => c.ticketId === ticketId);
    if (!cand) return [{ status_code: 'INVALID_CANDIDATE' }] as any;

    // Atomik: kunci pemilih
    student.participationStatus = 'VOTED';
    student.eligibilityStatus = 'VOTED';
    student.participationRecordedAt = new Date().toISOString();
    student.votedChannel = 'LURING';
    sess.status = 'COMPLETED';

    const r1 = crypto.randomBytes(2).toString('hex').toUpperCase();
    const r2 = crypto.randomBytes(2).toString('hex').toUpperCase();
    const receiptCode = `PMR-${r1}-${r2}`;

    const prodi = mockStore.studyPrograms.find((p) => p.id === student.prodiId);
    const departmentId = prodi?.deptId ?? mockStore.departments[0]?.id;

    mockStore.ballots.push({
      id: crypto.randomUUID(),
      ticketId,
      departmentId,
      tokenHash: crypto.createHash('sha256').update(receiptCode).digest('hex'),
      receiptCode,
      castAt: new Date().toISOString(),
    });

    mockStore.auditLogs.unshift({
      id: crypto.randomUUID(),
      timestamp: new Date().toLocaleString('id-ID'),
      actor: 'MAHASISWA',
      role: 'MAHASISWA',
      actionType: 'HAK_PILIH_DIGUNAKAN',
      targetType: 'voter_eligibility',
      targetId: student.id,
      status: 'SUCCESS',
      metadata: {},
    });

    return [{ status_code: 'OK', receipt_code: receiptCode }] as any;
  }

  // 15. verify_receipt
  if (s.includes('api.verify_receipt(')) {
    const receipt = String(params[1] ?? '').trim();
    const ok = mockStore.ballots.some((b) => b.receiptCode.toUpperCase() === receipt.toUpperCase());
    return [{ ok }] as any;
  }

  // 16. logout voter
  if (s.includes('api.logout(')) {
    const token = String(params[0] ?? '').trim();
    const sess = mockStore.voterSessions.find((vs) => vs.token === token);
    if (sess) sess.status = 'COMPLETED';
    return [] as any;
  }

  // 17. staff_login
  if (s.includes('api.staff_login(')) {
    const user = String(params[0] ?? '').trim().toLowerCase();
    const pw = String(params[1] ?? '').trim();

    const u = mockStore.staffUsers.find((su) => su.username === user);
    if (!u || u.passwordPlain !== pw) {
      return [{ status_code: 'INVALID' }] as any;
    }
    return [{
      status_code: 'OK',
      user_id: u.id,
      full_name: u.fullName,
      title: u.title,
      roles: u.roles,
      mfa_required: false,
    }] as any;
  }

  // 18. search_voters
  if (s.includes('api.search_voters(')) {
    const q = params[2] ? String(params[2]).toLowerCase().trim() : null;
    let list = mockStore.students;
    if (q) {
      list = list.filter((st) => st.nim.includes(q) || st.fullName.toLowerCase().includes(q));
    }
    return list.map((st) => {
      const p = mockStore.studyPrograms.find((sp) => sp.id === st.prodiId);
      const c = mockStore.classes.find((cl) => cl.id === st.classId);
      return {
        nim: st.nim,
        full_name: st.fullName,
        prodi: p?.name ?? '',
        class_name: c?.className ?? '-',
        eligibility_status: st.eligibilityStatus,
        participation_status: st.participationStatus,
        participation_recorded_at: st.participationRecordedAt,
        voted_channel: st.votedChannel,
        ink_marked: st.inkMarked,
      };
    }) as any;
  }

  // 19. list_audit_logs
  if (s.includes('api.list_audit_logs(')) {
    return mockStore.auditLogs.map((l) => ({
      log_id: l.id,
      created_at: l.timestamp,
      actor_name: l.actor,
      actor_role: l.role,
      action: l.actionType,
      target_type: l.targetType,
      status: l.status,
      metadata: l.metadata,
    })) as any;
  }

  // 20. list_anomalies
  if (s.includes('api.list_anomalies(')) {
    return mockStore.anomalies.map((a) => ({
      anomaly_id: a.id,
      anomaly_type: a.type,
      detected_at: a.detectedAt,
      priority: a.priority,
      status: a.status,
      details: a.details,
      source_label: a.source,
      affected_count: a.affectedCount,
      findings_note: a.findingsNote,
    })) as any;
  }

  // 21. v_classes
  if (s.includes('api.v_classes')) {
    return mockStore.classes.map((c) => {
      const p = mockStore.studyPrograms.find((sp) => sp.id === c.prodiId);
      return {
        class_id: c.id,
        prodi: p?.name ?? '',
        class_name: c.className,
        semester: c.semester,
      };
    }) as any;
  }

  // 22. v_class_progress
  if (s.includes('api.v_class_progress')) {
    return mockStore.classes.map((c) => {
      const p = mockStore.studyPrograms.find((sp) => sp.id === c.prodiId);
      const studs = mockStore.students.filter((st) => st.classId === c.id);
      const total = studs.length;
      const voted = studs.filter((st) => st.participationStatus === 'VOTED').length;
      const inked = studs.filter((st) => st.inkMarked).length;
      return {
        prodi: p?.name ?? '',
        class_name: c.className,
        total,
        voted,
        inked,
      };
    }) as any;
  }

  // 23. v_ink_pending
  if (s.includes('api.v_ink_pending')) {
    const list = mockStore.students.filter((st) => st.participationStatus === 'VOTED' && !st.inkMarked);
    return list.map((st) => {
      const p = mockStore.studyPrograms.find((sp) => sp.id === st.prodiId);
      const c = mockStore.classes.find((cl) => cl.id === st.classId);
      return {
        nim: st.nim,
        full_name: st.fullName,
        prodi: p?.name ?? '',
        class_name: c?.className ?? '-',
        participation_status: st.participationStatus,
        participation_recorded_at: st.participationRecordedAt,
        voted_channel: st.votedChannel,
        ink_marked: st.inkMarked,
      };
    }) as any;
  }

  // 24. bawasra_lookup
  if (s.includes('api.bawasra_lookup(')) {
    const nim = String(params[2] ?? '').trim();
    const st = mockStore.students.find((s) => s.nim === nim);
    if (!st) return [{ status_code: 'NOT_FOUND' }] as any;
    const p = mockStore.studyPrograms.find((sp) => sp.id === st.prodiId);
    const c = mockStore.classes.find((cl) => cl.id === st.classId);
    return [{
      status_code: 'OK',
      full_name: st.fullName,
      class_label: c?.className ?? '-',
      prodi_name: p?.name ?? '',
      has_voted: st.participationStatus === 'VOTED',
      ink_marked: st.inkMarked,
      has_active_session: mockStore.voterSessions.some((vs) => vs.studentId === st.id && vs.status === 'ACTIVE'),
    }] as any;
  }

  // 25. mark_ink
  if (s.includes('api.mark_ink(')) {
    const nim = String(params[2] ?? '').trim();
    const st = mockStore.students.find((s) => s.nim === nim);
    if (!st) return [{ code: 'NOT_FOUND' }] as any;
    if (st.participationStatus !== 'VOTED') return [{ code: 'NOT_VOTED' }] as any;
    if (st.inkMarked) return [{ code: 'ALREADY_MARKED' }] as any;
    st.inkMarked = true;
    return [{ code: 'OK' }] as any;
  }

  // 26. release_voter_session
  if (s.includes('api.release_voter_session(')) {
    const nim = String(params[2] ?? '').trim();
    const st = mockStore.students.find((s) => s.nim === nim);
    if (!st) return [{ code: 'NO_ACTIVE_SESSION' }] as any;
    const vs = mockStore.voterSessions.find((v) => v.studentId === st.id && v.status === 'ACTIVE');
    if (!vs) return [{ code: 'NO_ACTIVE_SESSION' }] as any;
    vs.status = 'COMPLETED';
    return [{ code: 'OK' }] as any;
  }

  // 27. set_election_status
  if (s.includes('api.set_election_status(')) {
    const nextStatus = String(params[2] ?? '').trim() as any;
    mockStore.election.status = nextStatus;
    return [{ code: 'OK' }] as any;
  }

  // 28. freeze_dpt
  if (s.includes('api.freeze_dpt(')) {
    return [{ code: 'OK' }] as any;
  }

  // 29. v_tally_runs
  if (s.includes('api.v_tally_runs')) {
    return mockStore.tallyRuns.map((r) => ({
      election_id: mockStore.election.id,
      tally_run_id: r.id,
      status: r.status,
      total_ballots: r.totalBallots,
      total_voted: r.totalVoted,
      reconciled: r.reconciled,
      result_hash: r.resultHash,
      started_at: r.startedAt,
      certified_at: r.certifiedAt,
    })) as any;
  }

  // 30. run_tally
  if (s.includes('api.run_tally(')) {
    if (mockStore.election.status !== 'CLOSED') {
      return [{ status_code: 'ELECTION_NOT_CLOSED' }] as any;
    }
    const totalBallots = mockStore.ballots.length;
    const totalVoted = mockStore.students.filter((st) => st.participationStatus === 'VOTED').length;
    const runId = crypto.randomUUID();
    const resultHash = crypto.createHash('sha256').update(`tally-${runId}-${Date.now()}`).digest('hex');

    const results = mockStore.candidates.map((c) => ({
      ticketId: c.ticketId,
      votes: mockStore.ballots.filter((b) => b.ticketId === c.ticketId).length,
    }));

    mockStore.tallyRuns.push({
      id: runId,
      status: 'COMPLETED',
      totalBallots,
      totalVoted,
      reconciled: totalBallots === totalVoted,
      resultHash,
      startedAt: new Date().toISOString(),
      certifiedAt: null,
      results,
    });

    return [{
      status_code: 'OK',
      tally_run_id: runId,
      total_ballots: totalBallots,
      total_voted: totalVoted,
      reconciled: totalBallots === totalVoted,
      result_hash: resultHash,
    }] as any;
  }

  // 31. certify_results
  if (s.includes('api.certify_results(')) {
    const runId = String(params[2] ?? '').trim();
    const run = mockStore.tallyRuns.find((r) => r.id === runId);
    if (!run) return [{ code: 'NOT_FOUND' }] as any;
    run.status = 'CERTIFIED';
    run.certifiedAt = new Date().toISOString();
    mockStore.election.status = 'CERTIFIED';
    return [{ code: 'OK' }] as any;
  }

  // 32. v_departments_summary
  if (s.includes('api.v_departments_summary')) {
    return mockStore.departments.map((d) => {
      const pList = mockStore.studyPrograms.filter((p) => p.deptId === d.id);
      const cList = mockStore.classes.filter((c) => pList.some((p) => p.id === c.prodiId));
      const sList = mockStore.students.filter((st) => cList.some((c) => c.id === st.classId));
      const total = sList.length;
      const verified = sList.filter((st) => st.verificationStatus === 'VERIFIED' || st.participationStatus === 'VOTED').length;
      const voted = sList.filter((st) => st.participationStatus === 'VOTED').length;
      const unvoted = total - voted;
      const unverified = sList.filter((st) => st.verificationStatus === 'UNVERIFIED' && st.participationStatus !== 'VOTED').length;
      const pct = total > 0 ? Math.round((voted / total) * 1000) / 10 : 0;
      return {
        department_id: d.id,
        department_code: d.code,
        department_name: d.name,
        prodi_count: pList.length,
        class_count: cList.length,
        total_dpt: total,
        verified_count: verified,
        voted_count: voted,
        unvoted_count: unvoted,
        unverified_count: unverified,
        participation_pct: pct,
        election_id: mockStore.election.id,
      };
    }) as any;
  }

  // 33. v_prodi_hierarchy
  if (s.includes('api.v_prodi_hierarchy')) {
    const deptId = params[1] ? String(params[1]) : null;
    let pList = mockStore.studyPrograms;
    if (deptId) pList = pList.filter((p) => p.deptId === deptId);

    return pList.map((p) => {
      const d = mockStore.departments.find((dept) => dept.id === p.deptId);
      const cList = mockStore.classes.filter((c) => c.prodiId === p.id);
      const sList = mockStore.students.filter((st) => st.prodiId === p.id);
      const total = sList.length;
      const verified = sList.filter((st) => st.verificationStatus === 'VERIFIED' || st.participationStatus === 'VOTED').length;
      const voted = sList.filter((st) => st.participationStatus === 'VOTED').length;
      const unvoted = total - voted;
      const unverified = sList.filter((st) => st.verificationStatus === 'UNVERIFIED' && st.participationStatus !== 'VOTED').length;
      const remotePending = sList.filter((st) => st.verificationStatus === 'REMOTE_PENDING').length;
      const pct = total > 0 ? Math.round((voted / total) * 1000) / 10 : 0;
      return {
        department_id: d?.id ?? '',
        department_name: d?.name ?? '',
        prodi_id: p.id,
        prodi_code: p.code,
        prodi_name: p.name,
        level: p.level,
        class_count: cList.length,
        total_dpt: total,
        verified_count: verified,
        voted_count: voted,
        unvoted_count: unvoted,
        unverified_count: unverified,
        remote_pending_count: remotePending,
        participation_pct: pct,
        election_id: mockStore.election.id,
      };
    }) as any;
  }

  // 34. v_class_hierarchy
  if (s.includes('api.v_class_hierarchy')) {
    return mockStore.classes.map((c) => {
      const p = mockStore.studyPrograms.find((sp) => sp.id === c.prodiId);
      const d = mockStore.departments.find((dept) => dept.id === p?.deptId);
      const sList = mockStore.students.filter((st) => st.classId === c.id);
      const total = sList.length;
      const verified = sList.filter((st) => st.verificationStatus === 'VERIFIED' || st.participationStatus === 'VOTED').length;
      const voted = sList.filter((st) => st.participationStatus === 'VOTED').length;
      const unvoted = total - voted;
      const unverified = sList.filter((st) => st.verificationStatus === 'UNVERIFIED' && st.participationStatus !== 'VOTED').length;
      const remotePending = sList.filter((st) => st.verificationStatus === 'REMOTE_PENDING').length;

      const sess = mockStore.classSessions.find((cs) => cs.classId === c.id && !cs.closedAt);
      return {
        department_id: d?.id ?? '',
        department_name: d?.name ?? '',
        prodi_id: p?.id ?? '',
        prodi_name: p?.name ?? '',
        prodi_code: p?.code ?? '',
        class_id: c.id,
        class_name: c.className,
        semester: c.semester,
        total_dpt: total,
        verified_count: verified,
        voted_count: voted,
        unvoted_count: unvoted,
        unverified_count: unverified,
        remote_pending_count: remotePending,
        session_status: sess ? 'IN_PROGRESS' : 'NOT_STARTED',
        session_id: sess?.id ?? null,
        session_mode: sess?.mode ?? null,
        session_opened_at: sess?.openedAt ?? null,
        session_closed_at: sess?.closedAt ?? null,
        election_id: mockStore.election.id,
      };
    }) as any;
  }

  // 35. get_class_students
  if (s.includes('api.get_class_students(')) {
    const classId = String(params[2] ?? '').trim();
    const studs = mockStore.students.filter((st) => st.classId === classId);
    return studs.map((st) => ({
      student_id: st.id,
      nim: st.nim,
      full_name: st.fullName,
      student_status: st.studentStatus,
      eligibility_status: st.eligibilityStatus,
      verification_status: st.verificationStatus,
      verification_method: st.verificationMethod,
      verified_at: st.verifiedAt,
      participation_status: st.participationStatus,
      participation_recorded_at: st.participationRecordedAt,
      voted_channel: st.votedChannel,
      remote_reason_category: st.remoteReasonCategory,
      remote_reason_text: st.remoteReasonText,
      remote_evidence_url: st.remoteEvidenceUrl,
      remote_submitted_at: st.remoteSubmittedAt,
      rejection_reason: st.rejectionReason,
      ink_marked: st.inkMarked,
    })) as any;
  }

  // 36. verify_student_in_class
  if (s.includes('api.verify_student_in_class(')) {
    const nim = String(params[2] ?? '').trim();
    const st = mockStore.students.find((s) => s.nim === nim);
    if (!st) return [{ code: 'NOT_FOUND' }] as any;
    if (st.participationStatus === 'VOTED') return [{ code: 'ALREADY_VOTED' }] as any;
    st.verificationStatus = 'VERIFIED';
    st.verificationMethod = 'CLASS_PRESENCE';
    st.verifiedAt = new Date().toISOString();
    return [{ code: 'OK' }] as any;
  }

  // 37. v_remote_requests
  if (s.includes('api.v_remote_requests')) {
    const requests = mockStore.students.filter(
      (st) => st.remoteReasonCategory != null || ['REMOTE_PENDING', 'REJECTED'].includes(st.verificationStatus)
    );
    return requests.map((st) => {
      const p = mockStore.studyPrograms.find((sp) => sp.id === st.prodiId);
      const d = mockStore.departments.find((dept) => dept.id === p?.deptId);
      const c = mockStore.classes.find((cl) => cl.id === st.classId);
      return {
        eligibility_id: st.id,
        election_id: mockStore.election.id,
        student_id: st.id,
        nim: st.nim,
        full_name: st.fullName,
        department_name: d?.name ?? '',
        prodi_name: p?.name ?? '',
        class_name: c?.className ?? '',
        verification_status: st.verificationStatus,
        remote_reason_category: st.remoteReasonCategory,
        remote_reason_text: st.remoteReasonText,
        remote_evidence_url: st.remoteEvidenceUrl,
        remote_submitted_at: st.remoteSubmittedAt,
        verified_at: st.verifiedAt,
        rejection_reason: st.rejectionReason,
        reviewer_name: 'Chairul Umam, S.Tr.',
      };
    }) as any;
  }

  // 38. review_remote_verification
  if (s.includes('api.review_remote_verification(')) {
    const nim = String(params[2] ?? '').trim();
    const decision = String(params[3] ?? '').trim().toUpperCase();
    const note = params[4] ? String(params[4]).trim() : null;

    const st = mockStore.students.find((s) => s.nim === nim);
    if (!st) return [{ code: 'NOT_FOUND' }] as any;
    if (st.participationStatus === 'VOTED') return [{ code: 'ALREADY_VOTED' }] as any;

    if (decision === 'APPROVE') {
      st.verificationStatus = 'VERIFIED';
      st.verificationMethod = 'REMOTE_REQUEST';
      st.verifiedAt = new Date().toISOString();
    } else {
      st.verificationStatus = 'REJECTED';
      st.rejectionReason = note;
    }
    return [{ code: 'OK' }] as any;
  }

  // 39. start_class_session
  if (s.includes('api.start_class_session(')) {
    const classId = String(params[2] ?? '').trim();
    const mode = String(params[3] ?? 'LURING') as any;
    const location = String(params[4] ?? 'Ruang Kelas');

    const cls = mockStore.classes.find((c) => c.id === classId);
    const code = (cls?.className.replace(/[^A-Z0-9]/g, '') ?? 'SESI') + Math.floor(10 + Math.random() * 90);
    const sid = crypto.randomUUID();

    mockStore.classSessions.push({
      id: sid,
      classId,
      mode,
      location,
      sessionCode: code,
      openedAt: new Date().toISOString(),
      closedAt: null,
    });

    return [{ status_code: 'OK', session_id: sid, session_code: code }] as any;
  }

  // 40. close_class_session
  if (s.includes('api.close_class_session(')) {
    const sid = String(params[1] ?? '').trim();
    const sess = mockStore.classSessions.find((cs) => cs.id === sid);
    if (sess) sess.closedAt = new Date().toISOString();
    return [{ code: 'OK' }] as any;
  }

  // 41. DPT Staging & import
  if (s.includes('api.stage_dpt_import(')) {
    const batchId = crypto.randomUUID();
    return [{ status_code: 'OK', batch_id: batchId }] as any;
  }
  if (s.includes('api.validate_dpt_import(')) {
    return [{ code: 'OK' }] as any;
  }
  if (s.includes('api.dpt_import_summary(')) {
    return [{ s: { total: 10, valid: 10, rejected: 0, rejected_sample: [] } }] as any;
  }
  if (s.includes('api.commit_dpt_import(')) {
    return [{ code: 'OK' }] as any;
  }

  // 42. create_announcement
  if (s.includes('api.create_announcement(')) {
    const title = String(params[2] ?? '').trim();
    const cat = String(params[3] ?? 'PEMBERITAHUAN').trim();
    const summary = String(params[4] ?? '').trim();
    const content = String(params[5] ?? '').trim();
    const imp = !!params[6];

    mockStore.announcements.unshift({
      id: crypto.randomUUID(),
      title,
      category: cat,
      summary,
      content,
      status: 'DIPUBLIKASIKAN',
      isImportant: imp,
      publishedAt: new Date().toISOString(),
      author: 'KPUM Polmed',
    });
    return [{ status_code: 'OK', announcement_id: crypto.randomUUID() }] as any;
  }

  // 43. create_candidate_ticket
  if (s.includes('api.create_candidate_ticket(')) {
    const ticketNumber = Number(params[2] ?? mockStore.candidates.length + 1);
    const tagline = String(params[3] ?? '');
    const photoPath = String(params[4] ?? '/images/logo-polmed.png');
    const visionSummary = String(params[5] ?? '');
    const vision = String(params[6] ?? '');
    const missionSummary = Array.isArray(params[7]) ? params[7] : [];
    const mission = Array.isArray(params[8]) ? params[8] : [];
    const ketuaName = String(params[9] ?? 'Calon Ketua');
    const ketuaProdi = String(params[10] ?? '');
    const ketuaSemester = Number(params[11] ?? 5);
    const ketuaBio = String(params[12] ?? '');
    const wakilName = String(params[13] ?? 'Calon Wakil');
    const wakilProdi = String(params[14] ?? '');
    const wakilSemester = Number(params[15] ?? 5);
    const wakilBio = String(params[16] ?? '');

    const newTicketId = crypto.randomUUID();
    mockStore.candidates.push({
      ticketId: newTicketId,
      ticketNumber,
      tagline,
      photoPath,
      visionSummary,
      vision,
      missionSummary,
      mission,
      status: 'PUBLISHED',
      registeredAt: new Date().toISOString().split('T')[0],
      ketuaName,
      ketuaProdi,
      ketuaSemester,
      ketuaBio,
      wakilName,
      wakilProdi,
      wakilSemester,
      wakilBio,
      programs: [
        { title: 'Program Unggulan 1', description: 'Pelayanan aspirasi mahasiswa berintegritas.' },
      ],
      orgHistory: [
        { role: 'Pengurus Ormawa', org: 'Politeknik Negeri Medan', year: '2025' },
      ],
    });

    return [{ status_code: 'OK', ticket_id: newTicketId }] as any;
  }

  // 44. list_staff_users
  if (s.includes('api.list_staff_users(')) {
    return mockStore.staffUsers.map((u) => ({
      user_id: u.id,
      username: u.username,
      full_name: u.fullName,
      title: u.title,
      email: u.email,
      roles: u.roles,
      status: u.status,
    })) as any;
  }

  // 45. list_dpt_change_requests
  if (s.includes('api.list_dpt_change_requests(')) {
    return mockStore.dptChangeRequests.map((r) => {
      const st = mockStore.students.find((s) => s.id === r.studentId);
      const pr = mockStore.studyPrograms.find((sp) => sp.id === st?.prodiId);
      return {
        request_id: r.id,
        eligibility_id: st?.id ?? '',
        nim: st?.nim ?? '',
        full_name: st?.fullName ?? '',
        prodi_name: pr?.name ?? '',
        old_status: r.oldStatus,
        new_status: r.newStatus,
        reason: r.reason,
        status: r.status,
        requested_by_name: r.requestedBy,
        requested_at: r.requestedAt,
        decided_by_name: r.decidedBy,
        decided_at: r.decidedAt,
      };
    }) as any;
  }

  // 46. request_dpt_change
  if (s.includes('api.request_dpt_change(')) {
    const nim = String(params[2] ?? '').trim();
    const newStatus = String(params[3] ?? '').trim();
    const reason = String(params[4] ?? '').trim();
    const st = mockStore.students.find((s) => s.nim === nim);
    if (!st) return [{ status_code: 'NOT_FOUND' }] as any;

    const reqId = crypto.randomUUID();
    mockStore.dptChangeRequests.unshift({
      id: reqId,
      studentId: st.id,
      oldStatus: st.eligibilityStatus,
      newStatus,
      reason,
      status: 'PENDING',
      requestedBy: 'Petugas KPUM',
      requestedAt: new Date().toISOString(),
      decidedBy: null,
      decidedAt: null,
    });
    return [{ status_code: 'OK', request_id: reqId }] as any;
  }

  // 47. approve_dpt_change
  if (s.includes('api.approve_dpt_change(')) {
    const reqId = String(params[1] ?? '').trim();
    const req = mockStore.dptChangeRequests.find((r) => r.id === reqId);
    if (!req) return [{ code: 'NOT_FOUND' }] as any;
    req.status = 'APPROVED';
    req.decidedBy = 'Ketua KPUM';
    req.decidedAt = new Date().toISOString();

    const st = mockStore.students.find((s) => s.id === req.studentId);
    if (st) st.eligibilityStatus = req.newStatus as any;
    return [{ code: 'OK' }] as any;
  }

  // 48. update_election_phase
  if (s.includes('api.update_election_phase(')) {
    const phaseId = String(params[2] ?? '').trim();
    const phaseName = String(params[3] ?? '').trim();
    const startAt = String(params[4] ?? '').trim();
    const endAt = String(params[5] ?? '').trim();
    const desc = String(params[6] ?? '').trim();

    const p = mockStore.phases.find((ph) => ph.id === phaseId);
    if (p) {
      p.phaseName = phaseName;
      p.startAt = startAt;
      p.endAt = endAt;
      p.description = desc;
    }
    return [{ code: 'OK' }] as any;
  }

  // 49. activate_demo_election / close_demo_election / reset_demo_election
  if (s.includes('api.activate_demo_election(')) {
    mockStore.election.status = 'OPEN';
    mockStore.election.start_at = new Date(Date.now() - 3600_000);
    mockStore.election.end_at = new Date(Date.now() + 30 * 86400_000);
    return [{ code: 'OK' }] as any;
  }
  if (s.includes('api.close_demo_election(')) {
    mockStore.election.status = 'CLOSED';
    mockStore.election.end_at = new Date();
    return [{ code: 'OK' }] as any;
  }
  if (s.includes('api.reset_demo_election(')) {
    resetMockStore();
    return [{ code: 'OK' }] as any;
  }

  // 50. v_tally_runs
  if (s.includes('api.v_tally_runs')) {
    return mockStore.tallyRuns.map((r) => ({
      tally_run_id: r.id,
      election_id: mockStore.election.id,
      status: r.status,
      total_ballots: r.totalBallots,
      total_voted: r.totalVoted,
      reconciled: r.reconciled,
      result_hash: r.resultHash,
      started_at: r.startedAt,
      certified_at: r.certifiedAt,
    })) as any;
  }

  // 51. run_tally
  if (s.includes('api.run_tally(')) {
    const totalBallots = mockStore.ballots.length;
    const totalVoted = mockStore.students.filter((st) => st.participationStatus === 'VOTED').length;
    const runId = crypto.randomUUID();

    const results = mockStore.candidates.map((c) => {
      const votes = mockStore.ballots.filter((b) => b.ticketId === c.ticketId).length;
      return { ticketId: c.ticketId, votes };
    });

    const hash = crypto.createHash('sha256').update(`${runId}:${totalBallots}:${Date.now()}`).digest('hex');

    mockStore.tallyRuns.unshift({
      id: runId,
      startedAt: new Date().toISOString(),
      certifiedAt: null,
      totalBallots,
      totalVoted,
      reconciled: true,
      resultHash: hash,
      status: 'COMPLETED',
      results,
    });

    return [{
      status_code: 'OK',
      tally_run_id: runId,
      total_ballots: totalBallots,
      total_voted: totalVoted,
      reconciled: true,
      result_hash: hash,
    }] as any;
  }

  // 52. certify_results
  if (s.includes('api.certify_results(')) {
    const runId = String(params[2] ?? '');
    const run = mockStore.tallyRuns.find((r) => r.id === runId) || mockStore.tallyRuns[0];
    if (run) {
      run.certifiedAt = new Date().toISOString();
      run.status = 'CERTIFIED';
    }
    mockStore.election.status = 'CERTIFIED';
    return [{ code: 'OK' }] as any;
  }

  // 53. issue_department_tokens
  if (s.includes('api.issue_department_tokens(')) {
    const actor = String(params[0] ?? '');
    const elId = String(params[1] ?? mockStore.election.id);
    const exp = new Date(Date.now() + 72 * 3600_000).toISOString();
    const issued: any[] = [];
    const charset = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

    for (const d of mockStore.departments) {
      for (const tok of mockStore.departmentTokens) {
        if (tok.departmentId === d.id && tok.status === 'ISSUED') {
          tok.status = 'REVOKED';
          tok.revocationReason = 'Diterbitkan ulang secara berkala oleh KPUM';
        }
      }
      const bytes = crypto.randomBytes(12);
      let raw = '';
      for (let i = 0; i < 12; i++) raw += charset[bytes[i] % charset.length];
      const hash = crypto.createHash('sha256').update(raw).digest('hex');

      mockStore.departmentTokens.push({
        id: crypto.randomUUID(),
        electionId: elId,
        departmentId: d.id,
        tokenHash: hash,
        tokenPrefix: d.code,
        clearToken: raw,
        recipientRole: 'SAKSI_JURUSAN',
        issuedBy: actor,
        issuedAt: new Date().toISOString(),
        expiresAt: exp,
        status: 'ISSUED',
        failedAttempts: 0,
        lockedUntil: null,
        lastUsedAt: null,
        revocationReason: null,
      });

      issued.push({
        department_id: d.id,
        department_code: d.code,
        department_name: d.name,
        token_prefix: d.code,
        token: raw,
        expires_at: exp,
      });
    }
    return issued as any;
  }

  // 54. list_department_tokens
  if (s.includes('api.list_department_tokens(')) {
    return mockStore.departmentTokens.map((t) => {
      const d = mockStore.departments.find((dept) => dept.id === t.departmentId);
      return {
        token_id: t.id,
        department_id: t.departmentId,
        department_code: d?.code ?? '',
        department_name: d?.name ?? '',
        status: t.status,
        issued_at: t.issuedAt,
        expires_at: t.expiresAt,
        failed_attempts: t.failedAttempts,
        locked_until: t.lockedUntil,
        last_used_at: t.lastUsedAt,
        revocation_reason: t.revocationReason,
        revoked_at: t.revokedAt,
      };
    }) as any;
  }

  // 55. revoke_department_token
  if (s.includes('api.revoke_department_token(')) {
    const tokenId = String(params[1] ?? '');
    const reason = String(params[2] ?? '');
    const tok = mockStore.departmentTokens.find((t) => t.id === tokenId);
    if (!tok) return [{ revoke_department_token: 'NOT_FOUND' }] as any;
    tok.status = 'REVOKED';
    tok.revocationReason = reason;
    tok.revokedAt = new Date().toISOString();
    return [{ revoke_department_token: 'OK' }] as any;
  }

  // 56. reissue_department_token
  if (s.includes('api.reissue_department_token(')) {
    const deptId = String(params[2] ?? '');
    const d = mockStore.departments.find((dept) => dept.id === deptId);
    const exp = new Date(Date.now() + 72 * 3600_000).toISOString();
    for (const tok of mockStore.departmentTokens) {
      if (tok.departmentId === deptId && tok.status === 'ISSUED') {
        tok.status = 'REVOKED';
        tok.revocationReason = 'Diterbitkan ulang secara individual oleh KPUM';
      }
    }
    const bytes = crypto.randomBytes(12);
    const charset = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let raw = '';
    for (let i = 0; i < 12; i++) raw += charset[bytes[i] % charset.length];
    const hash = crypto.createHash('sha256').update(raw).digest('hex');
    const newId = crypto.randomUUID();

    mockStore.departmentTokens.push({
      id: newId,
      electionId: mockStore.election.id,
      departmentId: deptId,
      tokenHash: hash,
      tokenPrefix: d?.code ?? '',
      clearToken: raw,
      recipientRole: 'SAKSI_JURUSAN',
      issuedBy: String(params[0] ?? ''),
      issuedAt: new Date().toISOString(),
      expiresAt: exp,
      status: 'ISSUED',
      failedAttempts: 0,
      lockedUntil: null,
      lastUsedAt: null,
      revocationReason: null,
    });

    return [{
      token_id: newId,
      department_code: d?.code ?? '',
      department_name: d?.name ?? '',
      token: raw,
      expires_at: exp,
    }] as any;
  }

  // 57. open_department_results
  if (s.includes('api.open_department_results(')) {
    const deptCode = String(params[0] ?? '').trim().toUpperCase();
    let token = String(params[1] ?? '').trim().toUpperCase();
    if (token.includes('-')) token = token.split('-')[1];

    const d = mockStore.departments.find((dept) => dept.code.toUpperCase() === deptCode);
    if (!d) return [{ status_code: 'INVALID' }] as any;

    if (mockStore.election.status !== 'CERTIFIED' && mockStore.election.status !== 'ARCHIVED') {
      return [{ status_code: 'NOT_CERTIFIED' }] as any;
    }

    const tok = mockStore.departmentTokens.find((t) => t.departmentId === d.id && t.status === 'ISSUED');
    if (!tok) return [{ status_code: 'INVALID' }] as any;

    const hash = crypto.createHash('sha256').update(token).digest('hex');
    if (tok.tokenHash !== hash && tok.clearToken?.toUpperCase() !== token) {
      tok.failedAttempts += 1;
      if (tok.failedAttempts >= 5) tok.lockedUntil = new Date(Date.now() + 300_000).toISOString();
      return [{ status_code: tok.failedAttempts >= 5 ? 'LOCKED' : 'INVALID' }] as any;
    }

    if (tok.lockedUntil && new Date(tok.lockedUntil) > new Date()) {
      return [{ status_code: 'LOCKED' }] as any;
    }

    tok.failedAttempts = 0;
    tok.lockedUntil = null;
    tok.lastUsedAt = new Date().toISOString();

    const deptBallots = mockStore.ballots.filter((b) => b.departmentId === d.id);
    const prodis = mockStore.studyPrograms.filter((p) => p.deptId === d.id);
    const deptVoted = mockStore.students.filter((st) => prodis.some((p) => p.id === st.prodiId) && st.participationStatus === 'VOTED').length;

    const totalDeptVotes = deptBallots.length;
    const isProtected = totalDeptVotes < 30;
    const lastRun = mockStore.tallyRuns.find((r) => r.status === 'CERTIFIED') || mockStore.tallyRuns[0];

    return mockStore.candidates.map((c) => {
      const votes = isProtected ? 0 : deptBallots.filter((b) => b.ticketId === c.ticketId).length;
      return {
        status_code: 'OK',
        department_id: d.id,
        department_code: d.code,
        department_name: d.name,
        ba_number: `BA-HASIL/PEMIRA-POLMED/2026/${d.code}`,
        total_ballots: totalDeptVotes,
        total_voted: deptVoted,
        reconciled: totalDeptVotes === deptVoted,
        result_hash: lastRun?.resultHash ?? 'hash-simulasi',
        certified_at: lastRun?.certifiedAt ?? new Date().toISOString(),
        threshold_protected: isProtected,
        candidate_ticket_id: c.ticketId,
        ticket_number: c.ticketNumber,
        candidate_tagline: c.tagline,
        votes,
      };
    }) as any;
  }

  // Fallback default
  console.warn('[mockDb] Query unhandled, returning empty list:', s.slice(0, 80));
  return [] as any;
}
