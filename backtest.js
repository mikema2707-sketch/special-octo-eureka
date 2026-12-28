/**
 * backtest.js (v5.4)
 * Motor de Registo Automático & Backtesting Real (ApexStats v5.4)
 * - Congela previsões pré-jogo de jogos REAIS (nunca grava DEMO) antes do apito inicial
 * - Liquida automaticamente jogos terminados via APIs gratuitas (ESPN, OpenLigaDB, TheSportsDB)
 * - Calcula Taxa de Acerto, Brier Score, Log-Loss, Calibração por Estrelas (1-5★),
 *   ROI Simulado em Odds Reais e Ranking por Liga/Modalidade
 */

const fs = require('fs');
const path = require('path');
const { ESPN_LEAGUES, canonicalizeName, teamsMatch } = require('./canonical');

const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DATA_DIR = path.join(__dirname, 'public', 'data');
const HISTORY_PATH = path.join(DATA_DIR, 'prediction-history.json');
const PUBLIC_HISTORY_PATH = path.join(PUBLIC_DATA_DIR, 'prediction-history.json');

const MAX_RECORDS = 2500;

function readJsonSafe(p, fallback) {
  if (!fs.existsSync(p)) return fallback;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

function writeJsonSafe(p, obj) {
  const dir = path.dirname(p);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(p, JSON.stringify(obj, null, 2), 'utf8');
}

function loadPredictionHistory() {
  const raw = readJsonSafe(HISTORY_PATH, null) || readJsonSafe(PUBLIC_HISTORY_PATH, null);
  if (raw && Array.isArray(raw.records)) return raw;
  return {
    schemaVersion: 5.4,
    updatedAt: null,
    lastSettledAt: null,
    records: []
  };
}

function savePredictionHistory(store) {
  store.schemaVersion = 5.4;
  store.updatedAt = new Date().toISOString();
  // Manter ordenação dos mais recentes primeiro e limitar tamanho máximo
  store.records.sort((a, b) => Date.parse(b.date || 0) - Date.parse(a.date || 0));
  if (store.records.length > MAX_RECORDS) {
    store.records = store.records.slice(0, MAX_RECORDS);
  }
  writeJsonSafe(HISTORY_PATH, store);
  writeJsonSafe(PUBLIC_HISTORY_PATH, store);
  return store;
}

function inferEspnPath(match) {
  // 1) Tentar extrair do ID suportando ligas com underscore (ex.: espn_soccer_por.league_cup_12345 -> soccer/por.league_cup)
  if (typeof match.id === 'string' && match.id.startsWith('espn_')) {
    const rest = match.id.slice(5);
    const lastUnd = rest.lastIndexOf('_');
    if (lastUnd > 0) {
      const beforeId = rest.slice(0, lastUnd);
      const firstUnd = beforeId.indexOf('_');
      if (firstUnd > 0) {
        const candidate = `${beforeId.slice(0, firstUnd)}/${beforeId.slice(firstUnd + 1)}`;
        if (ESPN_LEAGUES.some(l => l.path === candidate)) return candidate;
      }
    }
  }
  // 2) Tentar mapear por categoria + região + liga
  const hit = ESPN_LEAGUES.find(l =>
    l.category === match.category &&
    l.region === match.region &&
    (l.league === match.league || (match.category === 'Ténis' && l.category === 'Ténis'))
  );
  return hit ? hit.path : null;
}

function fmtYYYYMMDD(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function computeRecordMetrics(rec, actualIdx) {
  const probsPct = Array.isArray(rec.finalProbs) ? rec.finalProbs : [];
  const probs = probsPct.map(p => Math.max(0.005, Math.min(0.995, Number(p) / 100)));
  const sumP = probs.reduce((a, b) => a + b, 0) || 1;
  const normP = probs.map(p => p / sumP);

  let brier = 0;
  for (let k = 0; k < normP.length; k++) {
    const y = k === actualIdx ? 1 : 0;
    brier += Math.pow(normP[k] - y, 2);
  }
  const pActual = normP[actualIdx] ?? 0.01;
  const logLoss = -Math.log(Math.max(0.01, pActual));
  const hit = rec.bestIdx === actualIdx;

  let unitProfit = null;
  if (rec.oddsReal && Number.isFinite(rec.bestOdd) && rec.bestOdd > 1.01) {
    unitProfit = hit ? +(rec.bestOdd - 1).toFixed(3) : -1;
  }

  return {
    actualIdx,
    hit,
    brier: +brier.toFixed(4),
    logLoss: +logLoss.toFixed(4),
    unitProfit
  };
}

// Regista ou atualiza previsões pré-jogo (NUNCA mexe em jogos que já começaram nem grava DEMO!)
function recordPreMatchPredictions(evaluatedMatches, logs = null) {
  const store = loadPredictionHistory();
  const nowMs = Date.now();
  const freezeMarginMs = 10 * 60 * 1000; // Congela 10 min antes do início

  const byKey = new Map();
  for (const r of store.records) {
    byKey.set(r.recordKey, r);
  }

  let added = 0;
  let updated = 0;

  for (const m of (evaluatedMatches || [])) {
    if (!m || m.dataOrigin === 'DEMO' || !m.analysis) continue;
    const ts = Date.parse(m.date);
    if (!Number.isFinite(ts)) continue;
    // Só regista previsões pré-jogo (ainda por iniciar)
    if (m.status === 'LIVE' || ts <= nowMs + freezeMarginMs) continue;

    const recordKey = m.matchKey || `${m.category}|${canonicalizeName(m.home)}|${canonicalizeName(m.away)}|${String(m.date).slice(0, 10)}`;
    const an = m.analysis;
    const oe = an.oddsEval || {};
    const espnPath = inferEspnPath(m);

    const existing = byKey.get(recordKey);
    if (existing) {
      // Se já foi liquidado ou já começou, nunca altera!
      if (existing.status !== 'PENDING' || Date.parse(existing.date) <= nowMs + freezeMarginMs) continue;
      // Atualiza com os dados pré-jogo mais recentes (ex.: quando entram odds reais ou notícias)
      existing.date = m.date;
      existing.espnPath = existing.espnPath || espnPath;
      existing.statsReal = m.provenance?.stats === 'REAL';
      existing.oddsReal = m.provenance?.odds === 'REAL';
      existing.modelLabel = an.bot1?.modelLabel || existing.modelLabel;
      existing.finalProbs = an.finalProbs;
      existing.bestIdx = an.bestIdx;
      existing.pickLabel = an.pickLabel;
      existing.successRate = an.successRate;
      existing.stars = an.stars;
      existing.bestOdd = oe.bestOdd ?? null;
      existing.bestBookmaker = oe.bestBookmaker ?? null;
      existing.evPct = oe.evPct ?? null;
      existing.updatedAt = new Date().toISOString();
      updated++;
    } else {
      const rec = {
        recordKey,
        matchId: m.id,
        espnPath,
        dataOrigin: m.dataOrigin,
        category: m.category,
        region: m.region,
        league: m.league,
        date: m.date,
        home: m.home,
        away: m.away,
        isTwoWay: Boolean(an.bot1?.isTwoWay),
        statsReal: m.provenance?.stats === 'REAL',
        oddsReal: m.provenance?.odds === 'REAL',
        modelLabel: an.bot1?.modelLabel || '',
        finalProbs: an.finalProbs,
        bestIdx: an.bestIdx,
        pickLabel: an.pickLabel,
        successRate: an.successRate,
        stars: an.stars,
        bestOdd: oe.bestOdd ?? null,
        bestBookmaker: oe.bestBookmaker ?? null,
        evPct: oe.evPct ?? null,
        recordedAt: new Date().toISOString(),
        status: 'PENDING',
        scoreHome: null,
        scoreAway: null,
        actualIdx: null,
        hit: null,
        brier: null,
        logLoss: null,
        unitProfit: null,
        settledBy: null,
        settledAt: null
      };
      store.records.push(rec);
      byKey.set(recordKey, rec);
      added++;
    }
  }

  savePredictionHistory(store);
  if (logs) {
    logs.push(`[Backtest] Previsões pré-jogo congeladas: +${added} novas · ${updated} atualizadas · Total histórico: ${store.records.length}.`);
  }
  return { added, updated, total: store.records.length };
}

function applySettlement(rec, scoreHome, scoreAway, winnerSide, sourceLabel) {
  const sH = Number(scoreHome);
  const sA = Number(scoreAway);
  let actualIdx = null;

  if (rec.isTwoWay) {
    if (winnerSide === 'home') actualIdx = 0;
    else if (winnerSide === 'away') actualIdx = 1;
    else if (Number.isFinite(sH) && Number.isFinite(sA) && sH !== sA) {
      actualIdx = sH > sA ? 0 : 1;
    }
  } else {
    if (Number.isFinite(sH) && Number.isFinite(sA)) {
      actualIdx = sH > sA ? 0 : (sH === sA ? 1 : 2);
    } else if (winnerSide === 'home') actualIdx = 0;
    else if (winnerSide === 'draw') actualIdx = 1;
    else if (winnerSide === 'away') actualIdx = 2;
  }

  if (actualIdx === null) return false;
  const metrics = computeRecordMetrics(rec, actualIdx);
  rec.status = 'SETTLED';
  rec.scoreHome = Number.isFinite(sH) ? sH : null;
  rec.scoreAway = Number.isFinite(sA) ? sA : null;
  rec.actualIdx = metrics.actualIdx;
  rec.hit = metrics.hit;
  rec.brier = metrics.brier;
  rec.logLoss = metrics.logLoss;
  rec.unitProfit = metrics.unitProfit;
  rec.settledBy = sourceLabel;
  rec.settledAt = new Date().toISOString();
  return true;
}

// Extrai resultados finais de um scoreboard da ESPN
function extractEspnFinishedGames(data, category) {
  const events = Array.isArray(data?.events) ? data.events : [];
  const finished = [];

  for (const ev of events) {
    const compList = [];
    if (Array.isArray(ev.groupings)) {
      for (const g of ev.groupings) {
        if (Array.isArray(g.competitions)) compList.push(...g.competitions);
      }
    }
    if (Array.isArray(ev.competitions)) compList.push(...ev.competitions);

    for (const comp of compList) {
      const st = comp?.status?.type?.state || ev?.status?.type?.state;
      const completed = comp?.status?.type?.completed || st === 'post';
      if (!completed) continue;

      const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
      if (competitors.length < 2) continue;

      let hComp, aComp;
      if (category === 'Ténis') {
        hComp = competitors[0];
        aComp = competitors[1];
      } else {
        hComp = competitors.find(c => c.homeAway === 'home') || competitors[0];
        aComp = competitors.find(c => c.homeAway === 'away') || competitors[1];
      }

      const home = hComp?.team?.displayName || hComp?.athlete?.displayName || '';
      const away = aComp?.team?.displayName || aComp?.athlete?.displayName || '';
      if (!home || !away) continue;

      const sH = Number(hComp?.score);
      const sA = Number(aComp?.score);
      let winnerSide = null;
      if (hComp?.winner === true) winnerSide = 'home';
      else if (aComp?.winner === true) winnerSide = 'away';
      else if (Number.isFinite(sH) && Number.isFinite(sA)) {
        winnerSide = sH > sA ? 'home' : (sH < sA ? 'away' : 'draw');
      }

      finished.push({
        date: comp.date || ev.date || '',
        home,
        away,
        scoreHome: Number.isFinite(sH) ? sH : null,
        scoreAway: Number.isFinite(sA) ? sA : null,
        winnerSide
      });
    }
  }
  return finished;
}

// Liquida automaticamente previsões PENDING cuja data já passou (> 2h) usando APIs gratuitas
async function settlePendingPredictions(fetchJsonSafe, mapPool, logs = null) {
  const store = loadPredictionHistory();
  const nowMs = Date.now();
  const minAgeMs = 2.5 * 3600 * 1000;
  const maxAgeMs = 16 * 86400 * 1000;

  const due = [];
  let expiredCount = 0;

  for (const rec of store.records) {
    if (rec.status !== 'PENDING') continue;
    const ts = Date.parse(rec.date);
    if (!Number.isFinite(ts)) continue;
    const age = nowMs - ts;
    if (age > maxAgeMs) {
      rec.status = 'EXPIRED';
      rec.settledBy = 'Expirado (>16d sem resultado na API)';
      rec.settledAt = new Date().toISOString();
      expiredCount++;
      continue;
    }
    if (age >= minAgeMs) {
      due.push(rec);
    }
  }

  if (due.length === 0) {
    if (expiredCount > 0) savePredictionHistory(store);
    if (logs) logs.push(`[Backtest] 0 jogos pendentes prontos para liquidação automática.`);
    return { settled: 0, expired: expiredCount, pendingDue: 0 };
  }

  let settledCount = 0;

  // 1) Agrupar pedidos por (espnPath + dia) para minimizar chamadas à ESPN
  const espnGroups = new Map();
  for (const rec of due) {
    const p = rec.espnPath || inferEspnPath(rec);
    if (!p) continue;
    const dayStr = String(rec.date).slice(0, 10);
    const gKey = `${p}|${dayStr}`;
    if (!espnGroups.has(gKey)) espnGroups.set(gKey, { path: p, dayStr, category: rec.category, recs: [] });
    espnGroups.get(gKey).recs.push(rec);
  }

  const espnTasks = [...espnGroups.values()].slice(0, 45);
  await mapPool(espnTasks, 5, async (task) => {
    const baseDt = new Date(`${task.dayStr}T12:00:00Z`);
    const prevDt = new Date(baseDt.getTime() - 86400000);
    const nextDt = new Date(baseDt.getTime() + 86400000);
    // Evitar cruzar viragem de ano no mesmo pedido ESPN
    const startDt = prevDt.getUTCFullYear() === baseDt.getUTCFullYear() ? prevDt : baseDt;
    const endDt = nextDt.getUTCFullYear() === baseDt.getUTCFullYear() ? nextDt : baseDt;
    const range = `${fmtYYYYMMDD(startDt)}-${fmtYYYYMMDD(endDt)}`;
    const url = `https://site.api.espn.com/apis/site/v2/sports/${task.path}/scoreboard?dates=${range}&limit=200`;
    const res = await fetchJsonSafe(url, {}, 10000);
    if (!res.ok || !res.data) return;

    const finished = extractEspnFinishedGames(res.data, task.category);
    for (const rec of task.recs) {
      if (rec.status !== 'PENDING') continue;
      // Aceita correspondência direta ou invertida (em Ténis a ordem dos jogadores na ESPN pode trocar)
      const direct = finished.find(f => teamsMatch(f.home, rec.home) && teamsMatch(f.away, rec.away));
      if (direct) {
        if (applySettlement(rec, direct.scoreHome, direct.scoreAway, direct.winnerSide, 'ESPN Auto')) {
          settledCount++;
        }
        continue;
      }
      if (rec.isTwoWay) {
        const swapped = finished.find(f => teamsMatch(f.home, rec.away) && teamsMatch(f.away, rec.home));
        if (swapped) {
          const invWinner = swapped.winnerSide === 'home' ? 'away' : (swapped.winnerSide === 'away' ? 'home' : null);
          if (applySettlement(rec, swapped.scoreAway, swapped.scoreHome, invWinner, 'ESPN Auto')) {
            settledCount++;
          }
        }
      }
    }
  });

  // 2) OpenLigaDB para jogos pendentes da Bundesliga / 2. Bundesliga
  const germanPending = due.filter(r => r.status === 'PENDING' && r.region === 'Alemanha' && /Bundesliga/i.test(r.league || ''));
  if (germanPending.length > 0) {
    for (const key of ['bl1', 'bl2']) {
      const res = await fetchJsonSafe(`https://api.openligadb.de/getmatchdata/${key}`, {}, 9000);
      if (!res.ok || !Array.isArray(res.data)) continue;
      for (const ev of res.data) {
        if (!ev.matchIsFinished) continue;
        const finalRes = (ev.matchResults || []).find(mr => mr.resultTypeID === 2) || (ev.matchResults || [])[0];
        if (!finalRes) continue;
        const target = germanPending.find(r =>
          r.status === 'PENDING' &&
          teamsMatch(ev?.team1?.teamName, r.home) &&
          teamsMatch(ev?.team2?.teamName, r.away)
        );
        if (target && applySettlement(target, finalRes.pointsTeam1, finalRes.pointsTeam2, null, 'OpenLigaDB Auto')) {
          settledCount++;
        }
      }
    }
  }

  // 3) TheSportsDB fallback para ligas principais (Portugal, Top 5, EuroLeague, ACB, NBA, Brasil, etc.)
  const stillPending = due.filter(r => r.status === 'PENDING');
  if (stillPending.length > 0) {
    const tsdbMap = [
      { id: '4344', match: r => r.region === 'Portugal' && /Liga Portugal/i.test(r.league) && !/2/.test(r.league) },
      { id: '4628', match: r => r.region === 'Portugal' && /2/.test(r.league) },
      { id: '4328', match: r => r.region === 'Inglaterra' && /Premier/i.test(r.league) },
      { id: '4335', match: r => r.region === 'Espanha' && /LaLiga$/i.test(r.league) },
      { id: '4332', match: r => r.region === 'Itália' && /Serie A/i.test(r.league) },
      { id: '4334', match: r => r.region === 'França' && /Ligue 1/i.test(r.league) },
      { id: '4337', match: r => r.region === 'Países Baixos' && /Eredivisie/i.test(r.league) },
      { id: '4351', match: r => r.region === 'Brasil' && /Série A/i.test(r.league) },
      { id: '4387', match: r => r.category === 'Basquetebol' && /NBA/i.test(r.league) },
      { id: '4546', match: r => r.category === 'Basquetebol' && /EuroLeague/i.test(r.league) },
      { id: '4408', match: r => r.category === 'Basquetebol' && /ACB/i.test(r.league) }
    ];
    const neededTsdb = tsdbMap.filter(t => stillPending.some(t.match));
    await mapPool(neededTsdb, 3, async (t) => {
      const res = await fetchJsonSafe(`https://www.thesportsdb.com/api/v1/json/3/eventspastleague.php?id=${t.id}`, {}, 9000);
      if (!res.ok || !Array.isArray(res.data?.events)) return;
      for (const ev of res.data.events) {
        const sH = Number(ev.intHomeScore), sA = Number(ev.intAwayScore);
        if (!Number.isFinite(sH) || !Number.isFinite(sA)) continue;
        const target = stillPending.find(r =>
          r.status === 'PENDING' &&
          teamsMatch(ev.strHomeTeam, r.home) &&
          teamsMatch(ev.strAwayTeam, r.away)
        );
        if (target && applySettlement(target, sH, sA, null, 'TheSportsDB Auto')) {
          settledCount++;
        }
      }
    });
  }

  store.lastSettledAt = new Date().toISOString();
  savePredictionHistory(store);
  if (logs) {
    logs.push(`[Backtest] Liquidação automática: ${settledCount} jogo(s) verificados com resultado oficial (${due.length - settledCount} ainda por confirmar · ${expiredCount} expirados).`);
  }
  return { settled: settledCount, expired: expiredCount, pendingDue: due.length };
}

function manualSettlePrediction(recordKey, winnerSide, scoreHome = null, scoreAway = null) {
  const store = loadPredictionHistory();
  const rec = store.records.find(r => r.recordKey === recordKey || r.matchId === recordKey);
  if (!rec) return { ok: false, error: 'Registo não encontrado no histórico.' };
  const ok = applySettlement(rec, scoreHome, scoreAway, winnerSide, 'Manual');
  if (!ok) return { ok: false, error: 'Resultado inválido.' };
  savePredictionHistory(store);
  return { ok: true, record: rec };
}

function clearPredictionHistory() {
  const store = {
    schemaVersion: 5.4,
    updatedAt: new Date().toISOString(),
    lastSettledAt: null,
    records: []
  };
  savePredictionHistory(store);
  return store;
}

function computeBacktestStats(records, filters = {}) {
  let list = Array.isArray(records) ? records : [];
  if (filters.category && filters.category !== 'Todas') {
    list = list.filter(r => r.category === filters.category);
  }
  if (filters.quality === 'statsReal') list = list.filter(r => r.statsReal);
  else if (filters.quality === 'oddsReal') list = list.filter(r => r.oddsReal);

  const settled = list.filter(r => r.status === 'SETTLED');
  const pending = list.filter(r => r.status === 'PENDING');
  const hits = settled.filter(r => r.hit).length;
  const hitRatePct = settled.length ? +((hits / settled.length) * 100).toFixed(1) : null;
  const avgBrier = settled.length ? +(settled.reduce((s, r) => s + (r.brier || 0), 0) / settled.length).toFixed(3) : null;
  const avgLogLoss = settled.length ? +(settled.reduce((s, r) => s + (r.logLoss || 0), 0) / settled.length).toFixed(3) : null;

  const withRealOdds = settled.filter(r => r.oddsReal && Number.isFinite(r.unitProfit));
  const totalProfitUnits = +withRealOdds.reduce((s, r) => s + r.unitProfit, 0).toFixed(2);
  const roiPct = withRealOdds.length ? +((totalProfitUnits / withRealOdds.length) * 100).toFixed(1) : null;

  const posEv = withRealOdds.filter(r => Number.isFinite(r.evPct) && r.evPct > 0);
  const posEvProfit = +posEv.reduce((s, r) => s + r.unitProfit, 0).toFixed(2);
  const posEvRoiPct = posEv.length ? +((posEvProfit / posEv.length) * 100).toFixed(1) : null;

  // Calibração por Estrelas (1★..5★)
  const byStars = [5, 4, 3, 2, 1].map(st => {
    const grp = settled.filter(r => r.stars === st);
    const h = grp.filter(r => r.hit).length;
    const avgPred = grp.length ? +(grp.reduce((s, r) => s + (r.successRate || 0), 0) / grp.length).toFixed(1) : null;
    const realPct = grp.length ? +((h / grp.length) * 100).toFixed(1) : null;
    return {
      stars: st,
      total: grp.length,
      hits: h,
      avgPredictedPct: avgPred,
      realHitPct: realPct,
      diffPct: (avgPred !== null && realPct !== null) ? +(realPct - avgPred).toFixed(1) : null
    };
  });

  // Ranking por Liga
  const leagueMap = new Map();
  for (const r of settled) {
    const k = `${r.region} · ${r.league} (${r.category})`;
    if (!leagueMap.has(k)) {
      leagueMap.set(k, { key: k, category: r.category, region: r.region, league: r.league, total: 0, hits: 0, brierSum: 0, oddsCount: 0, profitUnits: 0 });
    }
    const obj = leagueMap.get(k);
    obj.total++;
    if (r.hit) obj.hits++;
    obj.brierSum += (r.brier || 0);
    if (r.oddsReal && Number.isFinite(r.unitProfit)) {
      obj.oddsCount++;
      obj.profitUnits += r.unitProfit;
    }
  }

  const byLeague = [...leagueMap.values()].map(l => ({
    ...l,
    hitRatePct: +((l.hits / l.total) * 100).toFixed(1),
    avgBrier: +(l.brierSum / l.total).toFixed(3),
    profitUnits: +l.profitUnits.toFixed(2),
    roiPct: l.oddsCount > 0 ? +((l.profitUnits / l.oddsCount) * 100).toFixed(1) : null
  })).sort((a, b) => (b.total >= 3 ? 1 : 0) - (a.total >= 3 ? 1 : 0) || b.hitRatePct - a.hitRatePct || a.avgBrier - b.avgBrier);

  return {
    totalRecorded: list.length,
    totalSettled: settled.length,
    totalPending: pending.length,
    hits,
    hitRatePct,
    avgBrier,
    avgLogLoss,
    realOddsSettled: withRealOdds.length,
    totalProfitUnits,
    roiPct,
    posEvCount: posEv.length,
    posEvProfit,
    posEvRoiPct,
    byStars,
    byLeague
  };
}

module.exports = {
  loadPredictionHistory,
  savePredictionHistory,
  recordPreMatchPredictions,
  settlePendingPredictions,
  manualSettlePrediction,
  clearPredictionHistory,
  computeBacktestStats
};
