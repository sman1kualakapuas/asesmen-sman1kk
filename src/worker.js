const MAIN_STATE_ID = 'main_state';
const MAX_RESULTS_LIMIT = 1500;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

let schemaInitialized = false;

/**
 * Mengirim respons JSON dengan header CORS standar.
 */
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

/**
 * Memastikan tabel D1 tersedia walau migrasi manual belum dijalankan.
 */
async function ensureSchema(db) {
  if (schemaInitialized || !db) return;

  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS app_state (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS exam_results (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        student_name TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        subject_name TEXT NOT NULL,
        correct_count INTEGER NOT NULL,
        total_count INTEGER NOT NULL,
        score REAL NOT NULL,
        violations INTEGER NOT NULL DEFAULT 0,
        auto_submitted INTEGER NOT NULL DEFAULT 0,
        violation_logs TEXT NOT NULL DEFAULT '[]',
        submitted_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_exam_results_created_at
       ON exam_results (created_at DESC)`
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_exam_results_username
       ON exam_results (username)`
    ),
  ]);

  schemaInitialized = true;
}

/**
 * Mem-parse body JSON request secara aman.
 */
async function parseJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/**
 * Mengubah baris tabel exam_results menjadi objek hasil ujian frontend.
 */
function mapResultRow(row) {
  let parsedLogs = [];
  try {
    const raw = JSON.parse(row.violation_logs || '[]');
    if (Array.isArray(raw)) parsedLogs = raw;
  } catch {
    parsedLogs = [];
  }

  return {
    id: row.id,
    username: row.username,
    studentName: row.student_name,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    correctCount: Number(row.correct_count || 0),
    totalCount: Number(row.total_count || 0),
    score: Number(row.score || 0),
    violations: Number(row.violations || 0),
    autoSubmitted: Boolean(row.auto_submitted),
    violationLogs: parsedLogs,
    submittedAt: row.submitted_at,
  };
}

/**
 * Menyimpan daftar hasil ujian ke tabel exam_results dengan upsert.
 */
async function upsertExamResults(db, records) {
  const valid = records.filter((item) => item && item.id);
  if (!valid.length) return 0;

  const nowIso = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO exam_results (
      id, username, student_name, subject_id, subject_name,
      correct_count, total_count, score, violations, auto_submitted,
      violation_logs, submitted_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      username = excluded.username,
      student_name = excluded.student_name,
      subject_id = excluded.subject_id,
      subject_name = excluded.subject_name,
      correct_count = excluded.correct_count,
      total_count = excluded.total_count,
      score = excluded.score,
      violations = excluded.violations,
      auto_submitted = excluded.auto_submitted,
      violation_logs = excluded.violation_logs,
      submitted_at = excluded.submitted_at`
  );

  const batch = valid.map((item) =>
    stmt.bind(
      String(item.id),
      String(item.username || 'siswa'),
      String(item.studentName || 'Siswa'),
      String(item.subjectId || ''),
      String(item.subjectName || ''),
      Number(item.correctCount || 0),
      Number(item.totalCount || 0),
      Number(item.score || 0),
      Number(item.violations || 0),
      item.autoSubmitted ? 1 : 0,
      JSON.stringify(Array.isArray(item.violationLogs) ? item.violationLogs : []),
      String(item.submittedAt || nowIso),
      nowIso
    )
  );

  await db.batch(batch);
  return valid.length;
}

/**
 * Menangani endpoint /api/* untuk kesehatan, sinkronisasi state, dan hasil ujian.
 */
async function handleApiRequest(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const db = env.DB;
  if (url.pathname === '/api/health') {
    return jsonResponse({
      ok: true,
      service: 'asesmen-sman1kk',
      databaseConfigured: Boolean(db),
      timestamp: new Date().toISOString(),
    });
  }

  if (!db) {
    return jsonResponse(
      {
        ok: false,
        configured: false,
        error: 'Binding Cloudflare D1 (DB) belum dikonfigurasi pada wrangler.jsonc.',
      },
      503
    );
  }

  await ensureSchema(db);

  if (url.pathname === '/api/sync' && request.method === 'GET') {
    const stateRow = await db
      .prepare('SELECT payload, updated_at FROM app_state WHERE id = ?')
      .bind(MAIN_STATE_ID)
      .first();

    const resultRows = await db
      .prepare(
        `SELECT id, username, student_name, subject_id, subject_name,
                correct_count, total_count, score, violations, auto_submitted,
                violation_logs, submitted_at
         FROM exam_results
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .bind(MAX_RESULTS_LIMIT)
      .all();

    let parsedState = null;
    if (stateRow && stateRow.payload) {
      try {
        parsedState = JSON.parse(stateRow.payload);
      } catch {
        parsedState = null;
      }
    }

    return jsonResponse({
      ok: true,
      state: parsedState,
      results: (resultRows?.results || []).map(mapResultRow),
      updatedAt: stateRow?.updated_at || null,
    });
  }

  if (url.pathname === '/api/sync' && (request.method === 'PUT' || request.method === 'POST')) {
    const body = await parseJsonBody(request);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ ok: false, error: 'Payload JSON tidak valid.' }, 400);
    }

    const updatedAt = String(body.updatedAt || new Date().toISOString());
    const statePayload = {
      classes: Array.isArray(body.classes) ? body.classes : [],
      teachers: Array.isArray(body.teachers) ? body.teachers : [],
      subjects: Array.isArray(body.subjects) ? body.subjects : [],
      questions: Array.isArray(body.questions) ? body.questions : [],
      studentsCompact: Array.isArray(body.studentsCompact) ? body.studentsCompact : [],
      studentCount: Number(body.studentCount || 0),
      updatedAt,
    };

    await db
      .prepare(
        `INSERT INTO app_state (id, payload, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at`
      )
      .bind(MAIN_STATE_ID, JSON.stringify(statePayload), updatedAt)
      .run();

    if (Array.isArray(body.results) && body.results.length > 0) {
      await upsertExamResults(db, body.results);
    }

    return jsonResponse({ ok: true, updatedAt });
  }

  if (url.pathname === '/api/results' && request.method === 'POST') {
    const body = await parseJsonBody(request);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ ok: false, error: 'Payload hasil ujian tidak valid.' }, 400);
    }

    const records = Array.isArray(body.records)
      ? body.records
      : Array.isArray(body)
        ? body
        : [body];

    const savedCount = await upsertExamResults(db, records);
    return jsonResponse({ ok: true, savedCount });
  }

  return jsonResponse({ ok: false, error: 'Endpoint API tidak ditemukan.' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApiRequest(request, env, url);
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            error: err instanceof Error ? err.message : 'Terjadi kesalahan server Worker.',
          },
          500
        );
      }
    }

    if (env.ASSETS) {
      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status !== 404) {
        return assetResponse;
      }

      if (request.method === 'GET') {
        const accept = request.headers.get('Accept') || '';
        if (accept.includes('text/html') && !url.pathname.includes('.')) {
          const indexUrl = new URL('/index.html', url.origin);
          return env.ASSETS.fetch(new Request(indexUrl.toString(), request));
        }
      }

      return assetResponse;
    }

    return new Response('Static assets binding (ASSETS) belum tersedia.', { status: 404 });
  },
};
