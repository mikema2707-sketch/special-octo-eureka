/**
 * server.js (v5.4.0)
 * Servidor local ApexStats v5.4.0 (Node.js 18+, ZERO dependências externas).
 * - GET  /api/status        -> estado do servidor, APIs e chaves
 * - GET  /api/matches       -> jogos reais em cache + manuais + cálculos dos 3 Bots
 * - GET  /api/sync-stream   -> Sincronização em 2 tempos via SSE (Fase 1 Hoje+48h imediata -> Fase 2 completa)
 * - POST /api/sync          -> Sincronização REST tradicional
 * - POST /api/manual-match  -> Adiciona 1 jogo real manual
 * - POST /api/manual-import -> Importa vários jogos reais de uma vez (colar jornada Futsal ou .ics)
 * - POST /api/manual-odds   -> Atualiza odds reais (Betclic/Betano) num jogo existente
 * - DELETE /api/manual-match/:id -> Apaga jogo manual
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const {
  loadEnv,
  syncRealMatches,
  settleBacktestOnly,
  loadCachedRealMatches,
  loadManualMatches,
  saveManualMatches
} = require('./collector');
const {
  loadPredictionHistory,
  recordPreMatchPredictions,
  manualSettlePrediction,
  clearPredictionHistory,
  computeBacktestStats
} = require('./backtest');
const { evaluateMatches } = require('./engine');
const { ESPN_LEAGUES, MANUAL_LEAGUE_PRESETS } = require('./canonical');

loadEnv();

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const AUTO_SYNC_MINUTES = Number(process.env.AUTO_SYNC_MINUTES || 0);

let isSyncing = false;

const ROAD1000_PATH = path.join(__dirname, 'data', 'road1000-state.json');
const PUBLIC_ROAD1000_PATH = path.join(__dirname, 'public', 'data', 'road1000-state.json');

function loadRoad1000State() {
  for (const p of [ROAD1000_PATH, PUBLIC_ROAD1000_PATH]) {
    if (fs.existsSync(p)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {}
    }
  }
  return null;
}

function saveRoad1000State(obj) {
  for (const p of [ROAD1000_PATH, PUBLIC_ROAD1000_PATH]) {
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(p, JSON.stringify(obj, null, 2), 'utf8');
  }
}


const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 4 * 1024 * 1024) {
        req.destroy();
        reject(new Error('Payload demasiado grande'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('JSON inválido')); }
    });
    req.on('error', reject);
  });
}

function parseWeights(queryParams) {
  const parseNum = (k, def) => {
    if (!queryParams.has(k)) return def;
    const n = Number(queryParams.get(k));
    return Number.isFinite(n) ? n : def;
  };
  return {
    w1: parseNum('w1', 0.50),
    w2: parseNum('w2', 0.30),
    w3: parseNum('w3', 0.20),
    halfLifeDays: parseNum('halfLife', 4)
  };
}

function mergeManualsInto(realApiMatches) {
  const manuals = loadManualMatches();
  const manualOverrides = new Map();
  const standaloneManuals = [];
  for (const m of manuals) {
    if (m.overrideTargetId) manualOverrides.set(m.overrideTargetId, m);
    else standaloneManuals.push(m);
  }
  const merged = realApiMatches.map(m => {
    const ov = manualOverrides.get(m.id);
    if (!ov) return m;
    return {
      ...m,
      odds: { ...(m.odds || {}), ...(ov.odds || {}) },
      provenance: {
        ...(m.provenance || {}),
        odds: 'REAL',
        oddsNote: `Odds reais inseridas manualmente (${Object.keys(ov.odds || {}).join(', ')})`
      }
    };
  });
  return { allReal: [...merged, ...standaloneManuals], manualCount: standaloneManuals.length };
}

function buildCombinedPayload(queryParams, overrideMatches = null) {
  const cached = loadCachedRealMatches();
  const baseMatches = Array.isArray(overrideMatches) ? overrideMatches : (cached?.matches || []);
  const { allReal, manualCount } = mergeManualsInto(baseMatches);
  const cfg = parseWeights(queryParams);
  const evaluated = evaluateMatches(allReal, cfg);

  return {
    nodeConnected: true,
    version: '5.4.0',
    isSyncing,
    syncedAt: cached?.syncedAt || null,
    durationSec: cached?.durationSec || null,
    smartSkippedCount: cached?.smartSkippedCount || 0,
    daysAhead: cached?.daysAhead || Number(process.env.DEFAULT_SYNC_DAYS || 14),
    summary: cached?.summary || {
      totalReal: allReal.length,
      todayReal: 0,
      futureReal: allReal.length,
      withRealStats: allReal.filter(m => m.provenance?.stats === 'REAL').length,
      withRealOdds: allReal.filter(m => m.provenance?.odds === 'REAL').length,
      withoutRealOdds: allReal.filter(m => m.provenance?.odds !== 'REAL').length,
      oddsQuotaRemaining: null
    },
    manualCount,
    apiStatus: {
      espn: true,
      clubElo: cached?.apiStatus?.clubElo ?? true,
      espnFootballStandings: cached?.apiStatus?.espnFootballStandings ?? true,
      openLigaDb: true,
      openTennis: cached?.apiStatus?.openTennis ?? true,
      basketElo: cached?.apiStatus?.basketElo ?? true,
      theSportsDb: true,
      rss: true,
      apiSportsKeyConfigured: Boolean(process.env.API_SPORTS_KEY),
      footballDataKeyConfigured: Boolean(process.env.FOOTBALL_DATA_API_KEY),
      oddsApiKeyConfigured: Boolean(process.env.ODDS_API_KEY)
    },
    totalMonitoredLeagues: ESPN_LEAGUES.length,
    monitoredLeagues: cached?.monitoredLeagues || ESPN_LEAGUES.map(l => ({
      category: l.category, region: l.region, league: l.league, path: l.path,
      priority: l.priority || 3, count: 0, status: 'pending', skipped: false
    })),
    manualPresets: MANUAL_LEAGUE_PRESETS,
    logs: cached?.logs || [],
    matches: evaluated
  };
}

function createManualMatchObject(body, idxSuffix = 0) {
  const id = `manual_${Date.now()}_${idxSuffix}`;
  const odds = {};
  const bk = String(body.bookmaker || 'Betclic PT').trim();
  const oH = Number(body.oddHome);
  const oD = Number(body.oddDraw);
  const oA = Number(body.oddAway);
  let hasOdds = false;
  const isTwoWay = body.category === 'Ténis' || body.category === 'Basquetebol';
  if (isTwoWay && oH > 1.01 && oA > 1.01) {
    odds[bk] = { home: oH, away: oA };
    hasOdds = true;
  } else if (!isTwoWay && oH > 1.01 && oD > 1.01 && oA > 1.01) {
    odds[bk] = { home: oH, draw: oD, away: oA };
    hasOdds = true;
  }

  const parsedDate = new Date(body.date);
  const safeIso = Number.isNaN(parsedDate.getTime()) ? new Date(Date.now() + 3600000).toISOString() : parsedDate.toISOString();

  return {
    id,
    dataOrigin: 'REAL_MANUAL',
    sourceName: `Real (Manual · ${bk})`,
    category: body.category || 'Futsal',
    region: body.region || 'Portugal',
    league: body.league || (body.category === 'Futsal' ? 'Liga Placard' : 'Competição Real'),
    date: safeIso,
    status: 'SCHEDULED',
    statusDetail: 'Confirmado manualmente',
    home: String(body.home).trim(),
    away: String(body.away).trim(),
    surface: body.category === 'Ténis' ? (body.surface || 'Piso Rápido') : null,
    format: body.category === 'Ténis' ? (body.format || 'Bo3') : null,
    stats: (body.category === 'Ténis' || body.category === 'Basquetebol')
      ? { eloHome: Number(body.eloHome) || (body.category === 'Basquetebol' ? 1600 : 1680), eloAway: Number(body.eloAway) || (body.category === 'Basquetebol' ? 1560 : 1620), surfaceBonusHome: 0, surfaceBonusAway: 0 }
      : {
          xgHome: Number(body.xgHome) || (body.category === 'Futsal' ? 3.5 : 1.55),
          xgaHome: Number(body.xgaHome) || (body.category === 'Futsal' ? 2.4 : 1.15),
          xgAway: Number(body.xgAway) || (body.category === 'Futsal' ? 2.8 : 1.20),
          xgaAway: Number(body.xgaAway) || (body.category === 'Futsal' ? 3.1 : 1.40)
        },
    context: {
      formHome: String(body.formHome || '').toUpperCase().replace(/[^WDL]/g, '').slice(0, 5),
      formAway: String(body.formAway || '').toUpperCase().replace(/[^WDL]/g, '').slice(0, 5),
      absencesHome: Number(body.absencesHome) || 0,
      absencesAway: Number(body.absencesAway) || 0,
      restDaysHome: 4,
      restDaysAway: 4
    },
    odds,
    news: [],
    resilienceHome: 3,
    resilienceAway: 3,
    provenance: {
      fixture: 'REAL',
      stats: body.statsReal ? 'REAL' : 'TESTE',
      statsNote: body.statsReal ? 'Estatísticas inseridas manualmente' : 'Base estimada (TESTE)',
      odds: hasOdds ? 'REAL' : 'TESTE',
      oddsNote: hasOdds ? `Odds reais inseridas (${bk})` : 'Sem odds reais inseridas (TESTE)',
      roster: 'TESTE',
      h2h: 'TESTE',
      news: 'REAL'
    }
  };
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  if (pathname === '/api/status' && req.method === 'GET') {
    const cached = loadCachedRealMatches();
    return sendJson(res, 200, {
      ok: true,
      nodeConnected: true,
      version: '5.4.0',
      isSyncing,
      syncedAt: cached?.syncedAt || null,
      cachedCount: cached?.matches?.length || 0,
      apiStatus: {
        espn: true,
        clubElo: cached?.apiStatus?.clubElo ?? true,
      espnFootballStandings: cached?.apiStatus?.espnFootballStandings ?? true,
        rss: true,
        apiSportsKeyConfigured: Boolean(process.env.API_SPORTS_KEY),
        footballDataKeyConfigured: Boolean(process.env.FOOTBALL_DATA_API_KEY),
        oddsApiKeyConfigured: Boolean(process.env.ODDS_API_KEY)
      }
    });
  }

  if (pathname === '/api/matches' && req.method === 'GET') {
    return sendJson(res, 200, buildCombinedPayload(parsedUrl.searchParams));
  }

  // Novo endpoint SSE: Sync em 2 tempos com entrega imediata da Fase 1 (Hoje + 48h)
  if (pathname === '/api/sync-stream' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    const sendEvt = (event, data) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    if (isSyncing) {
      sendEvt('error_msg', { error: 'Sincronização já em curso. Aguarda alguns segundos.' });
      return res.end();
    }

    const days = Number(parsedUrl.searchParams.get('days') || process.env.DEFAULT_SYNC_DAYS || 14);
    const force = parsedUrl.searchParams.get('force') === '1';
    isSyncing = true;

    try {
      await syncRealMatches(days, {
        force,
        onProgress: (p) => sendEvt('progress', p),
        onPhase1: (phase1Matches) => {
          const payload1 = buildCombinedPayload(parsedUrl.searchParams, phase1Matches);
          sendEvt('phase1', payload1);
        }
      });
      const finalPayload = buildCombinedPayload(parsedUrl.searchParams);
      sendEvt('complete', finalPayload);
    } catch (err) {
      sendEvt('error_msg', { error: err.message || 'Falha na sincronização' });
    } finally {
      isSyncing = false;
      if (!res.writableEnded) res.end();
    }
    return;
  }

  if (pathname === '/api/sync' && (req.method === 'POST' || req.method === 'GET')) {
    if (isSyncing) {
      return sendJson(res, 409, { ok: false, error: 'Sincronização já em curso. Aguarda alguns segundos.' });
    }
    const days = Number(parsedUrl.searchParams.get('days') || process.env.DEFAULT_SYNC_DAYS || 14);
    const force = parsedUrl.searchParams.get('force') === '1';
    isSyncing = true;
    try {
      await syncRealMatches(days, { force });
      return sendJson(res, 200, { ok: true, ...buildCombinedPayload(parsedUrl.searchParams) });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message || 'Falha ao recolher APIs reais' });
    } finally {
      isSyncing = false;
    }
  }

  if (pathname === '/api/manual-match' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (!body.home || !body.away || !body.category || !body.date) {
        return sendJson(res, 400, { ok: false, error: 'Preenche Categoria, Data e as duas Equipas/Jogadores.' });
      }
      const list = loadManualMatches();
      const newMatch = createManualMatchObject(body, 0);
      list.push(newMatch);
      saveManualMatches(list);
      try { recordPreMatchPredictions(evaluateMatches([newMatch])); } catch {}
      return sendJson(res, 201, { ok: true, match: newMatch });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  // Novo endpoint: Importação em massa (Futsal colar jornada ou ficheiro .ics)
  if (pathname === '/api/manual-import' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const items = Array.isArray(body.matches) ? body.matches : [];
      if (!items.length) {
        return sendJson(res, 400, { ok: false, error: 'Nenhum jogo válido recebido para importar.' });
      }
      const list = loadManualMatches();
      let imported = 0;
      items.forEach((item, idx) => {
        if (!item.home || !item.away) return;
        list.push(createManualMatchObject(item, idx));
        imported++;
      });
      saveManualMatches(list);
      try { recordPreMatchPredictions(evaluateMatches(list.slice(-imported))); } catch {}
      return sendJson(res, 201, { ok: true, imported });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname === '/api/manual-odds' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (!body.matchId || !body.bookmaker) {
        return sendJson(res, 400, { ok: false, error: 'Falta matchId ou corretora.' });
      }
      const oH = Number(body.oddHome);
      const oD = Number(body.oddDraw);
      const oA = Number(body.oddAway);
      const validTwo = body.isTwoWay && Number.isFinite(oH) && oH > 1.01 && Number.isFinite(oA) && oA > 1.01;
      const validThree = !body.isTwoWay && Number.isFinite(oH) && oH > 1.01 && Number.isFinite(oD) && oD > 1.01 && Number.isFinite(oA) && oA > 1.01;
      if (!validTwo && !validThree) {
        return sendJson(res, 400, { ok: false, error: 'Odds inválidas (devem ser superiores a 1.01).' });
      }
      const list = loadManualMatches();
      const bk = String(body.bookmaker).trim();
      const oddObj = body.isTwoWay ? { home: +oH.toFixed(2), away: +oA.toFixed(2) } : { home: +oH.toFixed(2), draw: +oD.toFixed(2), away: +oA.toFixed(2) };

      // 1) Se for um jogo manual existente (ex.: Futsal), atualiza diretamente o próprio registo!
      const directIdx = list.findIndex(m => m.id === body.matchId);
      if (directIdx >= 0) {
        list[directIdx].odds = { ...(list[directIdx].odds || {}), [bk]: oddObj };
        list[directIdx].provenance = {
          ...(list[directIdx].provenance || {}),
          odds: 'REAL',
          oddsNote: `Odds reais inseridas (${bk})`
        };
      } else {
        // 2) Se for jogo vindo de API, guarda override associado ao matchId
        const ovIdx = list.findIndex(m => m.overrideTargetId === body.matchId);
        if (ovIdx >= 0) list[ovIdx].odds[bk] = oddObj;
        else list.push({ overrideTargetId: body.matchId, odds: { [bk]: oddObj } });
      }
      saveManualMatches(list);
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname.startsWith('/api/manual-match/') && req.method === 'DELETE') {
    const id = decodeURIComponent(pathname.replace('/api/manual-match/', ''));
    const list = loadManualMatches().filter(m => m.id !== id && m.overrideTargetId !== id);
    saveManualMatches(list);
    return sendJson(res, 200, { ok: true });
  }


  // Endpoints de Backtesting & Histórico Real (v5.4)
  if (pathname === '/api/backtest' && req.method === 'GET') {
    const store = loadPredictionHistory();
    return sendJson(res, 200, {
      ok: true,
      ...store,
      stats: computeBacktestStats(store.records)
    });
  }

  if (pathname === '/api/backtest/settle-auto' && (req.method === 'POST' || req.method === 'GET')) {
    try {
      const out = await settleBacktestOnly();
      const store = loadPredictionHistory();
      return sendJson(res, 200, {
        ok: true,
        settledNow: out.settled,
        logs: out.logs,
        ...store,
        stats: computeBacktestStats(store.records)
      });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message });
    }
  }

  if (pathname === '/api/backtest/settle-manual' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const out = manualSettlePrediction(body.recordKey, body.winnerSide, body.scoreHome, body.scoreAway);
      if (!out.ok) return sendJson(res, 400, out);
      const store = loadPredictionHistory();
      return sendJson(res, 200, {
        ok: true,
        ...store,
        stats: computeBacktestStats(store.records)
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname === '/api/backtest/clear' && req.method === 'POST') {
    const store = clearPredictionHistory();
    return sendJson(res, 200, { ok: true, ...store, stats: computeBacktestStats(store.records) });
  }


  // Endpoints Desafio "Dos 10€ aos 1000€" (v5.4)
  if (pathname === '/api/road1000' && req.method === 'GET') {
    const saved = loadRoad1000State();
    return sendJson(res, 200, { ok: true, state: saved });
  }

  if (pathname === '/api/road1000/save' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      if (!body || typeof body !== 'object') {
        return sendJson(res, 400, { ok: false, error: 'Estado inválido.' });
      }
      body.updatedAt = new Date().toISOString();
      saveRoad1000State(body);
      return sendJson(res, 200, { ok: true, updatedAt: body.updatedAt });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname === '/data/road1000-state.json') {
    if (fs.existsSync(ROAD1000_PATH)) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      return fs.createReadStream(ROAD1000_PATH).pipe(res);
    }
  }

  if (pathname === '/data/prediction-history.json') {
    const p = path.join(__dirname, 'data', 'prediction-history.json');
    if (fs.existsSync(p)) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      return fs.createReadStream(p).pipe(res);
    }
  }

  // Servir ficheiros estáticos em public/ (e também /data/real-matches.json para testes de modo nuvem)
  if (pathname === '/data/real-matches.json') {
    const p = path.join(__dirname, 'data', 'real-matches.json');
    if (fs.existsSync(p)) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      return fs.createReadStream(p).pipe(res);
    }
  }

  const safePath = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(PUBLIC_DIR, path.normalize(safePath).replace(/^(\.\.[\/\\])+/, ''));
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 - Ficheiro não encontrado');
  }
});

server.listen(PORT, () => {
  console.log('=======================================================');
  console.log(`  ApexStats v5.4.0 (Smart Skip + SSE + ClubElo) ativo em:`);
  console.log(`  --> http://localhost:${PORT}`);
  console.log('=======================================================');
  if (AUTO_SYNC_MINUTES > 0) {
    console.log(`  Auto-sync ativo a cada ${AUTO_SYNC_MINUTES} min.`);
    setInterval(() => {
      if (!isSyncing) {
        isSyncing = true;
        syncRealMatches(Number(process.env.DEFAULT_SYNC_DAYS || 14))
          .catch(e => console.error('[AutoSync]', e.message))
          .finally(() => { isSyncing = false; });
      }
    }, AUTO_SYNC_MINUTES * 60 * 1000);
  }
});
