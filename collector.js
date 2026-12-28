/**
 * collector.js (v5.4.1)
 * Correções críticas para GitHub Actions + 9 APIs gratuitas:
 * - Headers realistas de browser + concorrência controlada (5) + timeout 12s (evita bloqueio Akamai/403/429)
 * - ESPN com fallback automático para endpoint sem ?dates= caso o intervalo longo/viragem de ano dê erro 400
 * - Fase 2 NUNCA apaga os jogos obtidos na Fase 1 em caso de erro
 * - TheSportsDB alargado a 12 grandes ligas (Portugal 1/2, Top 5, Champions, MLS, Brasileirão, Championship, Eredivisie)
 * - OpenLigaDB agora recolhe TAMBÉM jogos futuros da Bundesliga / 2. Bundesliga (além das tabelas)
 * - Registo detalhado dos erros exatos nos logs para diagnóstico imediato
 */

const fs = require('fs');
const path = require('path');
const {
  TOP7_COUNTRIES,
  ESPN_LEAGUES,
  RSS_FEEDS,
  canonicalizeName,
  makeMatchKey,
  teamsMatch,
  classifyHeadline,
  stripAccents,
  stripTeamPrefix: canonicalStripTeamPrefix
} = require('./canonical');

const stripTeamPrefix = typeof canonicalStripTeamPrefix === 'function'
  ? canonicalStripTeamPrefix
  : (rawName) => {
      const norm = stripAccents(rawName);
      if (!norm) return '';
      const stripped = norm
        .replace(/\b(fc|cf|sc|sl|ac|cd|ud|afc|gd|ad|cr|ca|se|ec|rcd|rc|ss|ssc|as|us|fk|sk|bk|kv|jk|sv|if|vfb|vfl|tsg|fsv|ogc|rsc|krc|kaa|bsc|gnk|hnk|sad|club|clube)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return stripped || norm;
    };
const { evaluateMatches } = require('./engine');
const {
  recordPreMatchPredictions,
  settlePendingPredictions,
  loadPredictionHistory,
  computeBacktestStats
} = require('./backtest');

const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DATA_DIR = path.join(__dirname, 'public', 'data');
const REAL_CACHE_PATH = path.join(DATA_DIR, 'real-matches.json');
const PUBLIC_REAL_CACHE_PATH = path.join(PUBLIC_DATA_DIR, 'real-matches.json');
const MANUAL_CACHE_PATH = path.join(DATA_DIR, 'manual-matches.json');
const HEALTH_PATH = path.join(DATA_DIR, 'league-health.json');
const CLUBELO_CACHE_PATH = path.join(DATA_DIR, 'clubelo-cache.json');
const STANDINGS_CACHE_PATH = path.join(DATA_DIR, 'standings-cache.json');
const OPENLIGA_CACHE_PATH = path.join(DATA_DIR, 'openliga-cache.json');
const TENNIS_ELO_CACHE_PATH = path.join(DATA_DIR, 'tennis-elo-cache.json');
const BASKET_ELO_CACHE_PATH = path.join(DATA_DIR, 'basket-elo-cache.json');
const ESPN_FOOTBALL_STANDINGS_CACHE_PATH = path.join(DATA_DIR, 'espn-football-standings-cache.json');
const RSS_CACHE_PATH = path.join(DATA_DIR, 'rss-cache.json');

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9,pt;q=0.8'
};

const COUNTRY_PT_MAP = {
  'Portugal': 'Portugal', 'England': 'Inglaterra', 'Spain': 'Espanha', 'Italy': 'Itália',
  'Germany': 'Alemanha', 'France': 'França', 'Netherlands': 'Países Baixos', 'Belgium': 'Bélgica',
  'Scotland': 'Escócia', 'Turkey': 'Turquia', 'Greece': 'Grécia', 'Austria': 'Áustria',
  'Switzerland': 'Suíça', 'Denmark': 'Dinamarca', 'Norway': 'Noruega', 'Sweden': 'Suécia',
  'Finland': 'Finlândia', 'Ireland': 'Irlanda', 'Poland': 'Polónia', 'Czech-Republic': 'Chéquia',
  'Romania': 'Roménia', 'Croatia': 'Croácia', 'Serbia': 'Sérvia', 'Ukraine': 'Ucrânia',
  'Hungary': 'Hungria', 'Bulgaria': 'Bulgária', 'Cyprus': 'Chipre', 'Wales': 'País de Gales',
  'Russia': 'Rússia', 'Saudi-Arabia': 'Arábia Saudita', 'Japan': 'Japão', 'South-Korea': 'Coreia do Sul',
  'Australia': 'Austrália', 'India': 'Índia', 'Thailand': 'Tailândia', 'Malaysia': 'Malásia',
  'Indonesia': 'Indonésia', 'Singapore': 'Singapura', 'Qatar': 'Catar', 'United-Arab-Emirates': 'Emirados Árabes',
  'Brazil': 'Brasil', 'Mexico': 'México', 'Colombia': 'Colômbia', 'Uruguay': 'Uruguai',
  'Ecuador': 'Equador', 'Paraguay': 'Paraguai', 'Bolivia': 'Bolívia', 'Costa-Rica': 'Costa Rica',
  'USA': 'EUA / Canadá', 'Canada': 'EUA / Canadá', 'South-Africa': 'África do Sul', 'Egypt': 'Egito'
};
function normalizeCountryPT(raw) {
  return COUNTRY_PT_MAP[raw] || raw || 'Internacional';
}

const AMERICAS_COUNTRIES = new Set([
  'USA', 'Canada', 'Mexico', 'Brazil', 'Argentina', 'Colombia', 'Chile',
  'Uruguay', 'Ecuador', 'Peru', 'Paraguay', 'Bolivia', 'Venezuela', 'Costa Rica'
]);

function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function readJsonFile(p, fallback) {
  if (!fs.existsSync(p)) return fallback;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

function writeJsonFile(p, obj) {
  const dir = path.dirname(p);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(p, JSON.stringify(obj, null, 2), 'utf8');
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function fmtYYYYMMDD(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function fmtISODate(date) {
  return date.toISOString().slice(0, 10);
}

function americanToDecimal(ml) {
  const n = Number(ml);
  if (!Number.isFinite(n) || n === 0) return null;
  if (n > 0) return +(1 + n / 100).toFixed(2);
  return +(1 + 100 / Math.abs(n)).toFixed(2);
}

async function fetchJsonSafe(url, headers = {}, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { ...BROWSER_HEADERS, ...headers },
      signal: ctrl.signal
    });
    if (res.status === 304) return { ok: true, status: 304, headers: res.headers, data: null };
    if (!res.ok) return { ok: false, status: res.status, headers: res.headers, error: `HTTP ${res.status}` };
    const data = await res.json();
    return { ok: true, status: res.status, headers: res.headers, data };
  } catch (err) {
    const reason = err?.cause?.code || err?.name || err?.message || 'Erro de rede';
    return { ok: false, status: 0, headers: null, error: String(reason) };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextSafe(url, headers = {}, timeoutMs = 11000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { ...BROWSER_HEADERS, ...headers },
      signal: ctrl.signal
    });
    if (res.status === 304) return { ok: true, status: 304, headers: res.headers, text: null };
    if (!res.ok) return { ok: false, status: res.status, headers: res.headers, error: `HTTP ${res.status}` };
    const text = await res.text();
    return { ok: true, status: res.status, headers: res.headers, text };
  } catch (err) {
    const reason = err?.cause?.code || err?.name || err?.message || 'Timeout';
    return { ok: false, status: 0, headers: null, error: String(reason) };
  } finally {
    clearTimeout(timer);
  }
}

async function mapPool(items, concurrency, fn) {
  if (!items.length) return [];
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

function parseRecordToStats(recordSummary) {
  const parts = String(recordSummary || '').split('-').map(Number);
  if (parts.length < 2 || parts.some(n => !Number.isFinite(n))) return null;
  const w = parts[0] || 0;
  const d = parts.length === 3 ? (parts[1] || 0) : 0;
  const l = parts.length === 3 ? (parts[2] || 0) : (parts[1] || 0);
  const played = w + d + l;
  if (played === 0) return null;
  const winRate = w / played;
  const lossRate = l / played;
  return {
    played, w, d, l,
    xgApprox: +(0.95 + winRate * 1.45).toFixed(2),
    xgaApprox: +(0.75 + lossRate * 1.35).toFixed(2),
    eloApprox: Math.round(1500 + (winRate - lossRate) * 260)
  };
}

function mergeMatchLists(base, incoming) {
  const result = [...base];
  for (const m of incoming) {
    const dup = result.find(x =>
      x.id === m.id ||
      (x.category === m.category &&
       Math.abs(Date.parse(x.date) - Date.parse(m.date)) <= 36 * 3600 * 1000 &&
       teamsMatch(x.home, m.home) &&
       teamsMatch(x.away, m.away))
    );
    if (!dup) {
      result.push(m);
    } else {
      if (Object.keys(m.odds || {}).length > 0) {
        dup.odds = { ...(dup.odds || {}), ...m.odds };
        if (m.provenance?.odds === 'REAL') {
          dup.provenance.odds = 'REAL';
          dup.provenance.oddsNote = m.provenance.oddsNote;
        }
      }
      if (m.fdCode && !dup.fdCode) dup.fdCode = m.fdCode;
      if (m.oddsSportKey && !dup.oddsSportKey) dup.oddsSportKey = m.oddsSportKey;
      if (m.apiSportsId && !dup.apiSportsId) dup.apiSportsId = m.apiSportsId;
      if (typeof m.id === 'string' && m.id.startsWith('apisports_') && !dup.apiSportsId) {
        dup.apiSportsId = m.id.replace('apisports_', '');
      }
    }
  }
  return result;
}

function parseEspnEvents(cfg, data) {
  const events = Array.isArray(data?.events) ? data.events : [];
  const leagueMatches = [];

  for (const ev of events) {
    const compList = [];
    if (Array.isArray(ev.groupings)) {
      for (const g of ev.groupings) {
        if (Array.isArray(g.competitions)) compList.push(...g.competitions);
      }
    }
    if (Array.isArray(ev.competitions)) compList.push(...ev.competitions);

    for (const comp of compList) {
      const state = comp?.status?.type?.state || ev?.status?.type?.state || 'pre';
      if (state === 'post') continue;

      const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
      if (competitors.length < 2) continue;

      let homeComp, awayComp;
      if (cfg.category === 'Ténis') {
        homeComp = competitors[0];
        awayComp = competitors[1];
      } else {
        homeComp = competitors.find(c => c.homeAway === 'home') || competitors[0];
        awayComp = competitors.find(c => c.homeAway === 'away') || competitors[1];
      }

      const homeName = homeComp?.team?.displayName || homeComp?.athlete?.displayName || '';
      const awayName = awayComp?.team?.displayName || awayComp?.athlete?.displayName || '';
      if (!homeName || !awayName || homeName === 'TBD' || awayName === 'TBD') continue;

      const isoDate = comp.date || ev.date || new Date().toISOString();
      const recHome = homeComp?.records?.[0]?.summary || '';
      const recAway = awayComp?.records?.[0]?.summary || '';
      const stH = parseRecordToStats(recHome);
      const stA = parseRecordToStats(recAway);

      const oddsObj = {};
      let hasRealOdds = false;
      if (Array.isArray(comp.odds) && comp.odds.length > 0) {
        for (const od of comp.odds) {
          const provName = od?.provider?.name || 'ESPN Bet';
          const toDec = (val) => {
            if (val === null || val === undefined || val === '') return null;
            const num = Number(String(val).replace('+', ''));
            if (!Number.isFinite(num) || num === 0) return null;
            // Se estiver entre 1.01 e 40 e tiver decimais ou < 100 positivo sem sinal, pode já ser decimal
            if (num > 1.01 && num < 50 && String(val).includes('.')) return +num.toFixed(2);
            return americanToDecimal(num);
          };
          const hDec = toDec(od?.homeTeamOdds?.moneyLine ?? od?.moneyline?.home?.close?.odds ?? od?.moneyline?.home?.open?.odds);
          const aDec = toDec(od?.awayTeamOdds?.moneyLine ?? od?.moneyline?.away?.close?.odds ?? od?.moneyline?.away?.open?.odds);
          const dDec = toDec(od?.drawOdds?.moneyLine ?? od?.moneyline?.draw?.close?.odds ?? od?.moneyline?.draw?.open?.odds);
          const isTwoWaySport = cfg.category === 'Ténis' || cfg.category === 'Basquetebol';
          if (isTwoWaySport && hDec && aDec) {
            oddsObj[provName] = { home: hDec, away: aDec };
            hasRealOdds = true;
          } else if (!isTwoWaySport && hDec && aDec && dDec) {
            oddsObj[provName] = { home: hDec, draw: dDec, away: aDec };
            hasRealOdds = true;
          }
        }
      }

      const isGrandSlam = /australian open|roland garros|french open|wimbledon|us open/i.test(ev.name || '');

      leagueMatches.push({
        id: `espn_${cfg.path.replace('/', '_')}_${comp.id || ev.id}`,
        matchKey: makeMatchKey(cfg.category, homeName, awayName, isoDate),
        dataOrigin: 'REAL_API',
        sourceName: 'ESPN API',
        category: cfg.category,
        region: cfg.region,
        league: cfg.category === 'Ténis' ? (ev.name || cfg.league) : cfg.league,
        oddsSportKey: cfg.oddsKey,
        fdCode: cfg.fdCode,
        priority: cfg.priority || 3,
        date: isoDate,
        status: state === 'in' ? 'LIVE' : 'SCHEDULED',
        statusDetail: comp?.status?.type?.shortDetail || 'Agendado',
        venue: comp?.venue?.fullName || ev?.venue?.fullName || '',
        home: homeName,
        away: awayName,
        surface: cfg.category === 'Ténis' ? (/clay|roland/i.test(ev.name || '') ? 'Terra Batida' : /grass|wimbledon/i.test(ev.name || '') ? 'Relva' : 'Piso Rápido') : null,
        format: cfg.category === 'Ténis' ? (isGrandSlam && cfg.path === 'tennis/atp' ? 'Bo5' : 'Bo3') : null,
        records: { home: recHome || null, away: recAway || null },
        stats: (cfg.category === 'Ténis' || cfg.category === 'Basquetebol')
          ? {
              eloHome: stH ? stH.eloApprox : (cfg.category === 'Basquetebol' ? 1560 : 1620),
              eloAway: stA ? stA.eloApprox : (cfg.category === 'Basquetebol' ? 1550 : 1600),
              surfaceBonusHome: 0,
              surfaceBonusAway: 0,
              playedHome: stH ? stH.played : 0,
              playedAway: stA ? stA.played : 0
            }
          : {
              xgHome: stH ? stH.xgApprox : 1.40,
              xgaHome: stH ? stH.xgaApprox : 1.25,
              xgAway: stA ? stA.xgApprox : 1.25,
              xgaAway: stA ? stA.xgaApprox : 1.35,
              playedHome: stH ? stH.played : 0,
              playedAway: stA ? stA.played : 0
            },
        context: {
          formHome: homeComp?.form || '',
          formAway: awayComp?.form || '',
          absencesHome: 0,
          absencesAway: 0,
          restDaysHome: 4,
          restDaysAway: 4
        },
        odds: oddsObj,
        news: [],
        h2h: [],
        rosters: { home: [], away: [] },
        resilienceHome: 3,
        resilienceAway: 3,
        provenance: {
          fixture: 'REAL',
          stats: (stH && stA) ? 'REAL' : 'TESTE',
          statsNote: (stH && stA) ? `Registo época real (${recHome} vs ${recAway})` : 'Base estimada (TESTE — a enriquecer)',
          odds: hasRealOdds ? 'REAL' : 'TESTE',
          oddsNote: hasRealOdds ? 'Odds reais (ESPN)' : 'Sem odds reais — adiciona ODDS_API_KEY ou insere manualmente',
          roster: 'TESTE',
          h2h: 'TESTE',
          news: 'TESTE'
        }
      });
    }
  }
  return leagueMatches;
}

// 1. ESPN Collector (GRÁTIS, SEM CHAVE — com headers browser + fallback sem ?dates=)
async function fetchEspnLeagueRange(cfg, rangeParam) {
  const baseUrl = `https://site.api.espn.com/apis/site/v2/sports/${cfg.path}/scoreboard`;
  let res = await fetchJsonSafe(`${baseUrl}?dates=${rangeParam}&limit=200`, {}, 12000);

  if (!res.ok && res.status !== 404) {
    const fallback = await fetchJsonSafe(baseUrl, {}, 12000);
    if (fallback.ok && fallback.data) {
      res = fallback;
    }
  }

  if (!res.ok || !res.data) {
    return {
      cfg,
      matches: [],
      status: res.status === 404 ? 'unavailable' : 'error',
      error: res.error || 'Sem resposta'
    };
  }

  return {
    cfg,
    matches: parseEspnEvents(cfg, res.data),
    status: 'ok',
    error: null
  };
}


// Divide o intervalo em blocos <= 7 dias sem cruzar a viragem de ano (evita erro HTTP 400 na ESPN no Natal/Ano Novo!)
function buildEspnDateChunks(startDate, daysAhead) {
  const safe = Math.max(0, Math.min(30, Number(daysAhead) || 14));
  const chunks = [];
  let cursor = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()));
  const end = new Date(cursor.getTime() + safe * 86400000);

  while (cursor <= end) {
    let chunkEnd = new Date(Math.min(end.getTime(), cursor.getTime() + 6 * 86400000));
    // Se cruzar de 31 Dez para 1 Jan, partir exatamente na viragem do ano
    if (chunkEnd.getUTCFullYear() !== cursor.getUTCFullYear()) {
      chunkEnd = new Date(Date.UTC(cursor.getUTCFullYear(), 11, 31));
    }
    chunks.push(`${fmtYYYYMMDD(cursor)}-${fmtYYYYMMDD(chunkEnd)}`);
    cursor = new Date(chunkEnd.getTime() + 86400000);
  }
  return chunks.length ? chunks : [`${fmtYYYYMMDD(startDate)}-${fmtYYYYMMDD(startDate)}`];
}

async function fetchEspnLeagueMultiRange(cfg, rangeList) {
  const ranges = Array.isArray(rangeList) ? rangeList : [rangeList];
  let merged = [];
  let bestStatus = 'error';
  let lastError = null;

  for (const rng of ranges) {
    const r = await fetchEspnLeagueRange(cfg, rng);
    if (r.status === 'ok') {
      bestStatus = 'ok';
      if (r.matches.length) merged = mergeMatchLists(merged, r.matches);
    } else if (bestStatus !== 'ok') {
      bestStatus = r.status;
      lastError = r.error;
    }
  }
  return { cfg, matches: merged, status: bestStatus, error: bestStatus === 'ok' ? null : lastError };
}

function shouldSmartSkip(cfg, healthMap, forceFull, skipDays) {
  if (forceFull) return false;
  if (cfg.priority === 1 || TOP7_COUNTRIES.includes(cfg.region)) return false;
  const h = healthMap[cfg.path];
  if (!h) return false;
  if (h.lastStatus === 'error') return false;
  const ageDays = (Date.now() - Date.parse(h.lastChecked || 0)) / 86400000;
  if (!Number.isFinite(ageDays) || ageDays >= skipDays) return false;
  if (h.lastStatus === 'unavailable' || (h.lastStatus === 'ok' && h.lastCount === 0 && (h.lastDaysChecked || 0) >= 7)) {
    return true;
  }
  return false;
}

// 2. ClubElo (GRÁTIS, SEM CHAVE, cache 24h · fallback automático -1d/-2d + matching por país)
const REGION_TO_CLUBELO_COUNTRY = {
  'Portugal': 'POR', 'Inglaterra': 'ENG', 'Espanha': 'ESP', 'Itália': 'ITA',
  'Alemanha': 'GER', 'França': 'FRA', 'Países Baixos': 'NED', 'Bélgica': 'BEL',
  'Escócia': 'SCO', 'Turquia': 'TUR', 'Grécia': 'GRE', 'Áustria': 'AUT',
  'Suíça': 'SUI', 'Dinamarca': 'DEN', 'Noruega': 'NOR', 'Suécia': 'SWE',
  'Finlândia': 'FIN', 'Irlanda': 'IRL', 'Polónia': 'POL', 'Chéquia': 'CZE',
  'Roménia': 'ROU', 'Croácia': 'CRO', 'Sérvia': 'SRB', 'Ucrânia': 'UKR',
  'Hungria': 'HUN', 'Bulgária': 'BUL', 'Israel': 'ISR', 'Chipre': 'CYP',
  'País de Gales': 'WAL', 'Rússia': 'RUS'
};

async function loadClubEloMap(logs) {
  const now = new Date();
  const todayStr = fmtISODate(now);
  const cached = readJsonFile(CLUBELO_CACHE_PATH, null);
  if (cached && cached.date === todayStr && cached.ratings && Object.keys(cached.ratings).length > 50 && cached.v === 2) {
    logs.push(`[ClubElo] Cache 24h ativa (${Object.keys(cached.ratings).length} clubes europeus reais · 0 pedidos).`);
    return cached.ratings;
  }

  // Tenta hoje, ontem e anteontem (caso o CSV de hoje ainda não tenha sido publicado no fuso do servidor)
  const candidateDates = [
    todayStr,
    fmtISODate(new Date(now.getTime() - 86400000)),
    fmtISODate(new Date(now.getTime() - 2 * 86400000))
  ];

  let csvText = null;
  let usedDate = todayStr;
  let lastErr = '';

  for (const dStr of candidateDates) {
    const res = await fetchTextSafe(`http://api.clubelo.com/${dStr}`, {}, 10000);
    if (res.ok && res.text && res.text.includes('Club,Country')) {
      csvText = res.text;
      usedDate = dStr;
      break;
    }
    lastErr = res.error || 'CSV inválido';
  }

  if (!csvText) {
    if (cached && cached.ratings && Object.keys(cached.ratings).length > 50) {
      logs.push(`[ClubElo] Indisponível agora (${lastErr}); a usar cache anterior (${cached.date}).`);
      return cached.ratings;
    }
    logs.push(`[ClubElo] Indisponível (${lastErr}).`);
    return {};
  }

  const ratings = {};
  const lines = csvText.split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < 5) continue;
    const clubName = cols[1]?.trim();
    const countryCode = (cols[2]?.trim() || '').toUpperCase();
    const eloVal = Number(cols[4]);
    if (clubName && Number.isFinite(eloVal)) {
      const canon = canonicalizeName(clubName);
      const stripped = stripTeamPrefix(clubName);
      const entry = { elo: Math.round(eloVal), country: countryCode };
      if (canon) ratings[canon] = entry;
      if (stripped && !ratings[stripped]) ratings[stripped] = entry;
      if (countryCode && stripped) ratings[`${countryCode}|${stripped}`] = entry;
    }
  }

  writeJsonFile(CLUBELO_CACHE_PATH, { v: 2, date: todayStr, sourceDate: usedDate, count: Object.keys(ratings).length, ratings });
  logs.push(`[ClubElo] Descarregado (${usedDate} · grátis/sem chave): ${Object.keys(ratings).length} entradas de Elo real.`);
  return ratings;
}

function enrichWithClubElo(matches, clubEloMap, logs) {
  const keys = Object.keys(clubEloMap || {});
  if (!keys.length) return matches;
  let enriched = 0;

  const readEloVal = (v) => (typeof v === 'number' ? v : (v && Number.isFinite(v.elo) ? v.elo : null));
  const readCountry = (v) => (v && typeof v === 'object' ? (v.country || '') : '');

  const findElo = (teamName, region) => {
    const c = canonicalizeName(teamName);
    const s = stripTeamPrefix(teamName);
    const expectedCountry = REGION_TO_CLUBELO_COUNTRY[region] || '';

    // 1) Correspondência exata com país (evita colisões como Nacional POR vs Nacional URU)
    if (expectedCountry && s && clubEloMap[`${expectedCountry}|${s}`]) {
      return readEloVal(clubEloMap[`${expectedCountry}|${s}`]);
    }
    if (expectedCountry && c && clubEloMap[`${expectedCountry}|${stripTeamPrefix(c)}`]) {
      return readEloVal(clubEloMap[`${expectedCountry}|${stripTeamPrefix(c)}`]);
    }
    // 2) Correspondência exata por nome canónico ou sem prefixo
    if (c && clubEloMap[c]) {
      const v = clubEloMap[c];
      if (!expectedCountry || !readCountry(v) || readCountry(v) === expectedCountry) return readEloVal(v);
    }
    if (s && clubEloMap[s]) {
      const v = clubEloMap[s];
      if (!expectedCountry || !readCountry(v) || readCountry(v) === expectedCountry) return readEloVal(v);
    }
    // 3) Correspondência parcial sem prefixos (ex.: "nacional" <-> "nacional funchal") filtrada pelo país!
    const query = (s && s.length >= 4) ? s : c;
    if (query && query.length >= 4) {
      const hit = keys.find(k => {
        if (k.includes('|')) return false;
        const v = clubEloMap[k];
        if (expectedCountry && readCountry(v) && readCountry(v) !== expectedCountry) return false;
        const ks = stripTeamPrefix(k);
        return ks.length >= 4 && (ks === query || ks.includes(query) || query.includes(ks));
      });
      if (hit) return readEloVal(clubEloMap[hit]);
    }
    return null;
  };

  for (const m of matches) {
    if (m.category !== 'Futebol' && m.category !== 'Soccer') continue;
    const eH = findElo(m.home, m.region);
    const eA = findElo(m.away, m.region);
    if (eH && eA) {
      m.stats = { ...(m.stats || {}), clubEloHome: eH, clubEloAway: eA };
      if (m.provenance.stats !== 'REAL') {
        m.provenance.stats = 'REAL';
        m.provenance.statsNote = `ClubElo real (${eH} vs ${eA})`;
      } else if (!String(m.provenance.statsNote || '').includes('ClubElo')) {
        m.provenance.statsNote = `${m.provenance.statsNote} + ClubElo (${eH} vs ${eA})`;
      }
      enriched++;
    }
  }

  if (logs) logs.push(`[ClubElo] Elo real aplicado a ${enriched} jogo(s) de Futebol.`);
  return matches;
}

// 2b. ESPN Standings Futebol (GRÁTIS, SEM CHAVE, cache 12h — 19 principais ligas mundiais incl. Liga Portugal!)
async function loadEspnFootballStandings(logs, forceFull = false) {
  const cached = readJsonFile(ESPN_FOOTBALL_STANDINGS_CACHE_PATH, null);
  if (!forceFull && cached && (Date.now() - Date.parse(cached.savedAt || 0)) < 12 * 3600 * 1000 && cached.teams && Object.keys(cached.teams).length > 30) {
    logs.push(`[ESPN Standings Futebol] Cache 12h ativa (${Object.keys(cached.teams).length} equipas reais em 19 ligas · 0 pedidos).`);
    return cached.teams;
  }

  const leagues = [
    { path: 'soccer/por.1', region: 'Portugal', league: 'Liga Portugal Betclic' },
    { path: 'soccer/eng.1', region: 'Inglaterra', league: 'Premier League' },
    { path: 'soccer/eng.2', region: 'Inglaterra', league: 'EFL Championship' },
    { path: 'soccer/esp.1', region: 'Espanha', league: 'LaLiga' },
    { path: 'soccer/ita.1', region: 'Itália', league: 'Serie A' },
    { path: 'soccer/ger.1', region: 'Alemanha', league: 'Bundesliga' },
    { path: 'soccer/fra.1', region: 'França', league: 'Ligue 1' },
    { path: 'soccer/ned.1', region: 'Países Baixos', league: 'Eredivisie' },
    { path: 'soccer/bel.1', region: 'Bélgica', league: 'Belgian Pro League' },
    { path: 'soccer/sco.1', region: 'Escócia', league: 'Scottish Premiership' },
    { path: 'soccer/tur.1', region: 'Turquia', league: 'Süper Lig' },
    { path: 'soccer/gre.1', region: 'Grécia', league: 'Super League Greece' },
    { path: 'soccer/bra.1', region: 'Brasil', league: 'Brasileirão Série A' },
    { path: 'soccer/arg.1', region: 'Argentina', league: 'Liga Profesional Argentina' },
    { path: 'soccer/mex.1', region: 'México', league: 'Liga MX' },
    { path: 'soccer/usa.1', region: 'EUA / Canadá', league: 'MLS' },
    { path: 'soccer/ksa.1', region: 'Arábia Saudita', league: 'Saudi Pro League' },
    { path: 'soccer/uefa.champions', region: 'Europa (UEFA)', league: 'UEFA Champions League' },
    { path: 'soccer/uefa.europa', region: 'Europa (UEFA)', league: 'UEFA Europa League' }
  ];

  const teams = {};
  let okLeagues = 0;

  await mapPool(leagues, 5, async (lg) => {
    const url = `https://site.api.espn.com/apis/v2/sports/${lg.path}/standings`;
    const res = await fetchJsonSafe(url, {}, 9500);
    if (!res.ok || !res.data) return;
    const entries = parseEspnStandingsEntries(res.data, []);
    if (!entries.length) return;
    okLeagues++;

    for (const ent of entries) {
      const name = ent?.team?.displayName || ent?.team?.name || '';
      if (!name) continue;
      const statsArr = Array.isArray(ent.stats) ? ent.stats : [];
      const getStat = (names) => {
        for (const nm of names) {
          const hit = statsArr.find(x => x.name === nm || x.abbreviation === nm);
          if (hit && Number.isFinite(Number(hit.value))) return Number(hit.value);
        }
        return null;
      };
      const played = getStat(['gamesPlayed', 'GP']);
      const wins = getStat(['wins', 'W']) || 0;
      const ties = getStat(['ties', 'D', 'T']) || 0;
      const losses = getStat(['losses', 'L']) || 0;
      const gf = getStat(['pointsFor', 'GF', 'F']);
      const ga = getStat(['pointsAgainst', 'GA', 'A']);
      const pts = getStat(['points', 'P', 'PTS']);
      const rank = getStat(['rank', 'RK']);
      const effPlayed = played || (wins + ties + losses);
      if (!effPlayed || effPlayed <= 0 || gf === null || ga === null) continue;

      const rec = {
        name,
        region: lg.region,
        league: lg.league,
        played: effPlayed,
        wins,
        ties,
        losses,
        gf,
        ga,
        xg: +(gf / effPlayed).toFixed(2),
        xga: +(ga / effPlayed).toFixed(2),
        pts: pts !== null ? pts : (wins * 3 + ties),
        pos: rank !== null ? rank : null
      };

      const c = canonicalizeName(name);
      const s = stripTeamPrefix(name);
      if (c) teams[`${lg.region}|${c}`] = rec;
      if (s) teams[`${lg.region}|${s}`] = rec;
      // Também guarda chave global para competições europeias (UEFA)
      if (c && !teams[c]) teams[c] = rec;
    }
  });

  const count = Object.keys(teams).length;
  if (count > 0) {
    writeJsonFile(ESPN_FOOTBALL_STANDINGS_CACHE_PATH, { savedAt: new Date().toISOString(), count, teams });
    logs.push(`[ESPN Standings Futebol] Grátis/sem chave: ${okLeagues}/${leagues.length} ligas → ${count} entradas de classificação e golos reais.`);
  } else {
    logs.push('[ESPN Standings Futebol] Sem tabelas devolvidas nesta tentativa.');
  }
  return teams;
}

function enrichWithEspnFootballStandings(matches, standingsMap, logs) {
  const keys = Object.keys(standingsMap || {});
  if (!keys.length) return matches;
  let enriched = 0;

  const findRow = (teamName, region) => {
    const c = canonicalizeName(teamName);
    const s = stripTeamPrefix(teamName);
    if (region && c && standingsMap[`${region}|${c}`]) return standingsMap[`${region}|${c}`];
    if (region && s && standingsMap[`${region}|${s}`]) return standingsMap[`${region}|${s}`];
    if (c && standingsMap[c]) return standingsMap[c];
    if (region && s && s.length >= 4) {
      const prefix = `${region}|`;
      const hit = keys.find(k => k.startsWith(prefix) && (k.slice(prefix.length).includes(s) || s.includes(k.slice(prefix.length))));
      if (hit) return standingsMap[hit];
    }
    return null;
  };

  for (const m of matches) {
    if (m.category !== 'Futebol' && m.category !== 'Soccer') continue;
    // Se já tem golos reais da época (ex.: football-data.org ou OpenLigaDB com >= 4 jogos), não sobrescreve
    if (m.provenance?.stats === 'REAL' && Number(m.stats?.playedHome) >= 4 && Number(m.stats?.playedAway) >= 4) continue;

    const rH = findRow(m.home, m.region);
    const rA = findRow(m.away, m.region);
    if (!rH || !rA || rH.played < 2 || rA.played < 2) continue;

    m.stats = {
      ...(m.stats || {}),
      xgHome: rH.xg,
      xgaHome: rH.xga,
      xgAway: rA.xg,
      xgaAway: rA.xga,
      playedHome: rH.played,
      playedAway: rA.played,
      posHome: rH.pos,
      posAway: rA.pos,
      ptsHome: rH.pts,
      ptsAway: rA.pts
    };
    if (!m.records) m.records = { home: null, away: null };
    if (!m.records.home) {
      m.records.home = `${rH.pos ? `${rH.pos}º · ` : ''}${rH.pts} pts (${rH.wins}V-${rH.ties}E-${rH.losses}D)`;
    }
    if (!m.records.away) {
      m.records.away = `${rA.pos ? `${rA.pos}º · ` : ''}${rA.pts} pts (${rA.wins}V-${rA.ties}E-${rA.losses}D)`;
    }
    m.provenance.stats = 'REAL';
    m.provenance.statsNote = `Tabela época real ESPN (${rH.xg} vs ${rA.xg} golos/j)`;
    enriched++;
  }

  if (logs && enriched > 0) {
    logs.push(`[ESPN Standings Futebol] Classificações e médias de golos reais aplicadas a ${enriched} jogo(s).`);
  }
  return matches;
}

// 3. OpenLigaDB (GRÁTIS, SEM CHAVE) — Jogos futuros + Classificações reais Alemanha (BL1/BL2)
async function collectFromOpenLigaDB(daysAhead, logs) {
  const leagues = [
    { key: 'bl1', name: 'Bundesliga' },
    { key: 'bl2', name: '2. Bundesliga' }
  ];
  const nowMs = Date.now();
  const maxMs = nowMs + daysAhead * 86400000;
  const collected = [];

  for (const lg of leagues) {
    const res = await fetchJsonSafe(`https://api.openligadb.de/getmatchdata/${lg.key}`, {}, 9000);
    if (!res.ok || !Array.isArray(res.data)) continue;
    for (const ev of res.data) {
      if (ev.matchIsFinished) continue;
      const home = ev?.team1?.teamName || '';
      const away = ev?.team2?.teamName || '';
      const isoDate = ev.matchDateTimeUTC || ev.matchDateTime;
      const ts = Date.parse(isoDate);
      if (!home || !away || !Number.isFinite(ts) || ts < nowMs - 3 * 3600000 || ts > maxMs) continue;

      collected.push({
        id: `openliga_${ev.matchID}`,
        matchKey: makeMatchKey('Futebol', home, away, new Date(ts).toISOString()),
        dataOrigin: 'REAL_API',
        sourceName: 'OpenLigaDB API',
        category: 'Futebol',
        region: 'Alemanha',
        league: lg.name,
        oddsSportKey: lg.key === 'bl1' ? 'soccer_germany_bundesliga' : 'soccer_germany_bundesliga2',
        fdCode: lg.key === 'bl1' ? 'BL1' : null,
        priority: lg.key === 'bl1' ? 1 : 2,
        date: new Date(ts).toISOString(),
        status: ts <= nowMs ? 'LIVE' : 'SCHEDULED',
        statusDetail: ev?.group?.groupName || 'Agendado',
        venue: ev?.location?.locationStadium || '',
        home,
        away,
        records: { home: null, away: null },
        stats: { xgHome: 1.45, xgaHome: 1.25, xgAway: 1.25, xgaAway: 1.35, playedHome: 0, playedAway: 0 },
        context: { formHome: '', formAway: '', absencesHome: 0, absencesAway: 0, restDaysHome: 4, restDaysAway: 4 },
        odds: {},
        news: [],
        h2h: [],
        rosters: { home: [], away: [] },
        resilienceHome: 3,
        resilienceAway: 3,
        provenance: {
          fixture: 'REAL',
          stats: 'TESTE',
          statsNote: 'A aguardar tabela OpenLigaDB',
          odds: 'TESTE',
          oddsNote: 'Sem odds reais — adiciona ODDS_API_KEY ou insere manualmente',
          roster: 'TESTE',
          h2h: 'TESTE',
          news: 'TESTE'
        }
      });
    }
  }
  logs.push(`[OpenLigaDB] Jogos futuros recolhidos (grátis/sem chave): ${collected.length} jogo(s) BL1/BL2.`);
  return collected;
}

async function enrichWithOpenLigaDB(matches, logs) {
  const hasGerman = matches.some(m => m.region === 'Alemanha' && m.league.includes('Bundesliga'));
  if (!hasGerman) return { matches, active: true };

  const cache = readJsonFile(OPENLIGA_CACHE_PATH, {});
  const seasonYear = new Date().getUTCMonth() >= 6 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1;
  const leagues = [
    { key: 'bl1', matchLeague: 'Bundesliga' },
    { key: 'bl2', matchLeague: '2. Bundesliga' }
  ];

  let enriched = 0;
  let fetched = 0;

  for (const lg of leagues) {
    let table = null;
    const entry = cache[lg.key];
    if (entry && (Date.now() - Date.parse(entry.savedAt || 0)) < 24 * 3600 * 1000 && Array.isArray(entry.table)) {
      table = entry.table;
    } else {
      const res = await fetchJsonSafe(`https://api.openligadb.de/getbltable/${lg.key}/${seasonYear}`, {}, 9000);
      if (res.ok && Array.isArray(res.data) && res.data.length > 5) {
        table = res.data;
        cache[lg.key] = { savedAt: new Date().toISOString(), table };
        fetched++;
      }
    }
    if (!table) continue;

    for (const m of matches) {
      if (m.region !== 'Alemanha') continue;
      if (lg.key === 'bl1' && m.league !== 'Bundesliga') continue;
      if (lg.key === 'bl2' && m.league !== '2. Bundesliga') continue;

      const rowH = table.find(r => teamsMatch(r.teamName, m.home) || teamsMatch(r.shortName, m.home));
      const rowA = table.find(r => teamsMatch(r.teamName, m.away) || teamsMatch(r.shortName, m.away));
      if (rowH && rowA && rowH.matches > 0 && rowA.matches > 0) {
        m.stats = {
          ...(m.stats || {}),
          xgHome: +(rowH.goals / rowH.matches).toFixed(2),
          xgaHome: +(rowH.opponentGoals / rowH.matches).toFixed(2),
          xgAway: +(rowA.goals / rowA.matches).toFixed(2),
          xgaAway: +(rowA.opponentGoals / rowA.matches).toFixed(2),
          playedHome: rowH.matches,
          playedAway: rowA.matches,
          ptsHome: rowH.points,
          ptsAway: rowA.points
        };
        m.records = {
          home: `${rowH.points} pts (${rowH.won}V-${rowH.draw}E-${rowH.lost}D)`,
          away: `${rowA.points} pts (${rowA.won}V-${rowA.draw}E-${rowA.lost}D)`
        };
        m.provenance.stats = 'REAL';
        m.provenance.statsNote = `OpenLigaDB tabela real (${lg.key.toUpperCase()} ${seasonYear})`;
        enriched++;
      }
    }
  }

  if (fetched > 0) writeJsonFile(OPENLIGA_CACHE_PATH, cache);
  logs.push(`[OpenLigaDB] Tabelas reais aplicadas a ${enriched} jogo(s) alemães.`);
  return { matches, active: true };
}

// 4. Open Tennis Data — JeffSackmann GitHub ATP & WTA (GRÁTIS, SEM CHAVE, cache 7d)
async function loadTennisEloRatings(logs) {
  const cached = readJsonFile(TENNIS_ELO_CACHE_PATH, null);
  if (cached && (Date.now() - Date.parse(cached.savedAt || 0)) < 7 * 86400 * 1000 && cached.players && Object.keys(cached.players).length > 50) {
    logs.push(`[Open Tennis ATP/WTA] Cache semanal ativa (${Object.keys(cached.players).length} tenistas com Elo por piso · 0 pedidos).`);
    return cached.players;
  }

  const yr = new Date().getUTCFullYear();
  const candidateUrls = [
    `https://raw.githubusercontent.com/JeffSackmann/tennis_atp/master/atp_matches_${yr}.csv`,
    `https://raw.githubusercontent.com/JeffSackmann/tennis_atp/master/atp_matches_${yr - 1}.csv`,
    `https://raw.githubusercontent.com/JeffSackmann/tennis_atp/master/atp_matches_${yr - 2}.csv`,
    `https://raw.githubusercontent.com/JeffSackmann/tennis_wta/master/wta_matches_${yr}.csv`,
    `https://raw.githubusercontent.com/JeffSackmann/tennis_wta/master/wta_matches_${yr - 1}.csv`,
    `https://raw.githubusercontent.com/JeffSackmann/tennis_wta/master/wta_matches_${yr - 2}.csv`
  ];

  const players = {};
  const ensure = (name) => {
    const k = stripAccents(name);
    if (!k) return null;
    if (!players[k]) {
      players[k] = { elo: 1550, surf: { Hard: 1550, Clay: 1550, Grass: 1550 }, form: '', matches: 0 };
    }
    return players[k];
  };

  let csvsLoaded = 0;
  let totalRows = 0;

  await Promise.all(candidateUrls.map(async (url) => {
    const res = await fetchTextSafe(url, {}, 10000);
    if (!res.ok || !res.text || !res.text.includes('winner_name')) return;
    csvsLoaded++;
    const lines = res.text.split(/\r?\n/);
    const header = lines[0].split(',');
    const iSurf = header.indexOf('surface');
    const iWin = header.indexOf('winner_name');
    const iLos = header.indexOf('loser_name');
    const iScore = header.indexOf('score');
    if (iWin === -1 || iLos === -1) return;

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',');
      if (cols.length <= Math.max(iWin, iLos)) continue;
      const score = iScore >= 0 ? (cols[iScore] || '') : '';
      if (/W\/O|DEF|RET/i.test(score)) continue;
      const pW = ensure(cols[iWin]);
      const pL = ensure(cols[iLos]);
      if (!pW || !pL) continue;

      const rawSurf = (cols[iSurf] || 'Hard').trim();
      const surf = /clay/i.test(rawSurf) ? 'Clay' : /grass/i.test(rawSurf) ? 'Grass' : 'Hard';

      const expW = 1 / (1 + Math.pow(10, (pL.elo - pW.elo) / 400));
      pW.elo += 28 * (1 - expW);
      pL.elo -= 28 * (1 - expW);

      const expS = 1 / (1 + Math.pow(10, (pL.surf[surf] - pW.surf[surf]) / 400));
      pW.surf[surf] += 24 * (1 - expS);
      pL.surf[surf] -= 24 * (1 - expS);

      pW.form = (pW.form + 'W').slice(-5);
      pL.form = (pL.form + 'L').slice(-5);
      pW.matches++;
      pL.matches++;
      totalRows++;
    }
  }));

  for (const p of Object.values(players)) {
    p.elo = Math.round(p.elo);
    p.surf.Hard = Math.round(p.surf.Hard);
    p.surf.Clay = Math.round(p.surf.Clay);
    p.surf.Grass = Math.round(p.surf.Grass);
  }

  if (Object.keys(players).length > 50) {
    writeJsonFile(TENNIS_ELO_CACHE_PATH, { savedAt: new Date().toISOString(), count: Object.keys(players).length, players });
    logs.push(`[Open Tennis ATP/WTA] ${csvsLoaded} CSV(s) públicos (${totalRows} encontros reais) → ${Object.keys(players).length} tenistas com Elo por piso.`);
  } else {
    logs.push('[Open Tennis ATP/WTA] CSVs públicos indisponíveis nesta tentativa.');
  }
  return players;
}

function enrichWithTennisElo(matches, playersMap, logs) {
  const keys = Object.keys(playersMap);
  if (!keys.length) return matches;
  let enriched = 0;

  const findPlayer = (name) => {
    const n = stripAccents(name);
    if (!n) return null;
    if (playersMap[n]) return playersMap[n];
    const parts = n.split(' ').filter(Boolean);
    const last = parts[parts.length - 1];
    if (last && last.length >= 4) {
      const firstChar = parts[0]?.[0] || '';
      const hit = keys.find(k => k.endsWith(' ' + last) && (!firstChar || k.startsWith(firstChar)));
      if (hit) return playersMap[hit];
    }
    return null;
  };

  for (const m of matches) {
    if (m.category !== 'Ténis') continue;
    const pH = findPlayer(m.home);
    const pA = findPlayer(m.away);
    if (pH && pA) {
      const sKey = /terra|clay/i.test(m.surface || '') ? 'Clay' : /relva|grass/i.test(m.surface || '') ? 'Grass' : 'Hard';
      m.stats = {
        eloHome: pH.elo,
        eloAway: pA.elo,
        surfaceBonusHome: Math.round((pH.surf[sKey] - pH.elo) * 0.65),
        surfaceBonusAway: Math.round((pA.surf[sKey] - pA.elo) * 0.65)
      };
      if (pH.form) m.context.formHome = pH.form;
      if (pA.form) m.context.formAway = pA.form;
      m.provenance.stats = 'REAL';
      m.provenance.statsNote = `Open Tennis ATP/WTA Elo real (${pH.elo} vs ${pA.elo} · piso ${sKey})`;
      enriched++;
    }
  }

  if (logs && enriched > 0) logs.push(`[Open Tennis ATP/WTA] Elo por piso e forma real aplicados a ${enriched} encontro(s).`);
  return matches;
}


// =========================================================================
// 4b. BasketElo Real (GRÁTIS, SEM CHAVE, cache 12h)
// Calcula Elo real com Margem de Vitória (MOV estilo FiveThirtyEight),
// médias reais PPG/OPPG, forma recente (últimos 5 jogos) e dias de descanso (Back-to-Back!)
// a partir de:
//   - ESPN Standings + últimos 28 dias de resultados (NBA, NCAA, WNBA, NBL)
//   - TheSportsDB últimos resultados concluídos (EuroLeague, EuroCup, Liga ACB, Turquia BSL, BBL, NBA)
// =========================================================================
function parseEspnStandingsEntries(node, outList = []) {
  if (!node || typeof node !== 'object') return outList;
  if (Array.isArray(node.entries)) {
    for (const entry of node.entries) outList.push(entry);
  }
  if (Array.isArray(node.children)) {
    for (const ch of node.children) parseEspnStandingsEntries(ch, outList);
  }
  if (node.standings) parseEspnStandingsEntries(node.standings, outList);
  return outList;
}

async function loadBasketballEloRatings(logs, forceFull = false) {
  const cached = readJsonFile(BASKET_ELO_CACHE_PATH, null);
  if (!forceFull && cached && (Date.now() - Date.parse(cached.savedAt || 0)) < 12 * 3600 * 1000 && cached.teams && Object.keys(cached.teams).length > 15) {
    logs.push(`[BasketElo Real] Cache 12h ativa (${Object.keys(cached.teams).length} equipas NBA/EuroLeague/ACB/NCAA · 0 pedidos).`);
    return cached.teams;
  }

  const teams = {};
  const ensureTeam = (rawName, leagueTag = '') => {
    const k = canonicalizeName(rawName);
    if (!k) return null;
    if (!teams[k]) {
      teams[k] = {
        name: rawName,
        league: leagueTag,
        elo: 1500,
        wins: 0,
        losses: 0,
        played: 0,
        ptsFor: 0,
        ptsAgainst: 0,
        ppg: null,
        oppg: null,
        form: '',
        lastPlayedIso: null,
        hasStandings: false
      };
    }
    return teams[k];
  };

  // A) Recolher classificações oficiais da época via ESPN Standings (grátis, sem chave)
  const espnStandingsLeagues = [
    { path: 'basketball/nba', label: 'NBA' },
    { path: 'basketball/wnba', label: 'WNBA' },
    { path: 'basketball/nbl', label: 'NBL' }
  ];

  let standingsTeams = 0;
  await Promise.all(espnStandingsLeagues.map(async (lg) => {
    const url = `https://site.api.espn.com/apis/v2/sports/${lg.path}/standings`;
    const res = await fetchJsonSafe(url, {}, 9000);
    if (!res.ok || !res.data) return;
    const entries = parseEspnStandingsEntries(res.data, []);
    for (const ent of entries) {
      const name = ent?.team?.displayName || ent?.team?.name || '';
      if (!name) continue;
      const statsArr = Array.isArray(ent.stats) ? ent.stats : [];
      const getStat = (names) => {
        for (const nm of names) {
          const hit = statsArr.find(x => x.name === nm || x.abbreviation === nm);
          if (hit && Number.isFinite(Number(hit.value))) return Number(hit.value);
        }
        return null;
      };
      const w = getStat(['wins', 'W']);
      const l = getStat(['losses', 'L']);
      const ppg = getStat(['avgPointsFor', 'PPG']);
      const oppg = getStat(['avgPointsAgainst', 'OPPG']);
      const diff = getStat(['differential', 'pointDifferential', 'DIFF']);
      const played = (w || 0) + (l || 0);
      if (played <= 0) continue;

      const t = ensureTeam(name, lg.label);
      if (!t) continue;
      const winPct = w / played;
      // Elo âncora da época baseado em % vitórias + diferencial médio por jogo
      const netAvg = (ppg !== null && oppg !== null) ? (ppg - oppg) : (diff !== null ? (Math.abs(diff) > 25 ? diff / played : diff) : (winPct - 0.5) * 14);
      const seasonElo = 1500 + (winPct - 0.5) * 320 + clamp(netAvg * 11, -180, 180);

      t.elo = Math.round(clamp(seasonElo, 1220, 1860));
      t.wins = w || 0;
      t.losses = l || 0;
      t.played = played;
      if (ppg !== null && ppg > 40) t.ppg = +ppg.toFixed(1);
      if (oppg !== null && oppg > 40) t.oppg = +oppg.toFixed(1);
      t.hasStandings = true;
      standingsTeams++;
    }
  }));

  // B) Recolher resultados concluídos reais (últimos 28 dias ESPN NBA + TheSportsDB EuroLeague/EuroCup/ACB/BSL/BBL)
  const completedGames = [];
  const now = new Date();
  const pastStart = new Date(now.getTime() - 28 * 86400000);
  const pastEnd = new Date(now.getTime() - 86400000);
  const pastChunks = buildEspnDateChunks(pastStart, 27);

  // ESPN NBA resultados recentes (blocos de 7 dias, sem cruzar ano)
  await mapPool(pastChunks, 3, async (rng) => {
    const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${rng}&limit=200`;
    const res = await fetchJsonSafe(url, {}, 10000);
    if (!res.ok || !Array.isArray(res.data?.events)) return;
    for (const ev of res.data.events) {
      const comp = ev?.competitions?.[0];
      if (!comp || comp?.status?.type?.state !== 'post') continue;
      const comps = Array.isArray(comp.competitors) ? comp.competitors : [];
      const h = comps.find(c => c.homeAway === 'home');
      const a = comps.find(c => c.homeAway === 'away');
      const sH = Number(h?.score), sA = Number(a?.score);
      if (!h?.team?.displayName || !a?.team?.displayName || !Number.isFinite(sH) || !Number.isFinite(sA) || sH === sA) continue;
      completedGames.push({
        league: 'NBA',
        date: comp.date || ev.date || pastEnd.toISOString(),
        home: h.team.displayName,
        away: a.team.displayName,
        scoreHome: sH,
        scoreAway: sA
      });
    }
  });

  // TheSportsDB resultados concluídos recentes (EuroLeague, EuroCup, Liga ACB, Turquia BSL, BBL, NBA fallback)
  const tsdbBasketIds = [
    { id: '4546', label: 'EuroLeague' },
    { id: '4547', label: 'EuroCup' },
    { id: '4408', label: 'Liga ACB' },
    { id: '4475', label: 'Turquia BSL' },
    { id: '4431', label: 'BBL' },
    { id: '4387', label: 'NBA' }
  ];

  await mapPool(tsdbBasketIds, 3, async (lg) => {
    const url = `https://www.thesportsdb.com/api/v1/json/3/eventspastleague.php?id=${lg.id}`;
    const res = await fetchJsonSafe(url, {}, 9000);
    if (!res.ok || !Array.isArray(res.data?.events)) return;
    for (const ev of res.data.events) {
      const sH = Number(ev.intHomeScore), sA = Number(ev.intAwayScore);
      if (!ev.strHomeTeam || !ev.strAwayTeam || !Number.isFinite(sH) || !Number.isFinite(sA) || sH === sA) continue;
      const iso = ev.strTimestamp || `${ev.dateEvent}T19:00:00Z`;
      if (!Number.isFinite(Date.parse(iso))) continue;
      completedGames.push({
        league: lg.label,
        date: new Date(Date.parse(iso)).toISOString(),
        home: ev.strHomeTeam,
        away: ev.strAwayTeam,
        scoreHome: sH,
        scoreAway: sA
      });
    }
  });

  // Deduplicar e ordenar cronologicamente do mais antigo para o mais recente
  completedGames.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const seenGames = new Set();
  let processedGames = 0;

  for (const g of completedGames) {
    const gKey = `${String(g.date).slice(0, 10)}|${canonicalizeName(g.home)}|${canonicalizeName(g.away)}`;
    if (seenGames.has(gKey)) continue;
    seenGames.add(gKey);

    const tH = ensureTeam(g.home, g.league);
    const tA = ensureTeam(g.away, g.league);
    if (!tH || !tA) continue;

    // Fórmula Elo Basquetebol com Margem de Vitória (FiveThirtyEight MOV)
    const homeWon = g.scoreHome > g.scoreAway;
    const eloDiffH = (tH.elo + 65) - tA.elo;
    const expH = 1 / (1 + Math.pow(10, -eloDiffH / 400));
    const margin = Math.abs(g.scoreHome - g.scoreAway);
    const winnerEloDiff = homeWon ? eloDiffH : -eloDiffH;
    const movMult = Math.pow(margin + 3, 0.8) / (7.5 + 0.006 * Math.abs(winnerEloDiff));
    // K ligeiramente menor quando já temos âncora da classificação da época inteira (evita oscilações excessivas)
    const K = (tH.hasStandings && tA.hasStandings) ? 14 : 24;
    const delta = K * movMult * ((homeWon ? 1 : 0) - expH);

    tH.elo += delta;
    tA.elo -= delta;

    tH.form = (tH.form + (homeWon ? 'W' : 'L')).slice(-5);
    tA.form = (tA.form + (homeWon ? 'L' : 'W')).slice(-5);

    if (!tH.hasStandings) {
      tH.played++;
      if (homeWon) tH.wins++; else tH.losses++;
      tH.ptsFor += g.scoreHome;
      tH.ptsAgainst += g.scoreAway;
    }
    if (!tA.hasStandings) {
      tA.played++;
      if (!homeWon) tA.wins++; else tA.losses++;
      tA.ptsFor += g.scoreAway;
      tA.ptsAgainst += g.scoreHome;
    }

    if (!tH.lastPlayedIso || Date.parse(g.date) > Date.parse(tH.lastPlayedIso)) tH.lastPlayedIso = g.date;
    if (!tA.lastPlayedIso || Date.parse(g.date) > Date.parse(tA.lastPlayedIso)) tA.lastPlayedIso = g.date;
    processedGames++;
  }

  // Finalizar médias e arredondamentos
  for (const t of Object.values(teams)) {
    t.elo = Math.round(clamp(t.elo, 1200, 1900));
    if (!t.hasStandings && t.played > 0) {
      t.ppg = +(t.ptsFor / t.played).toFixed(1);
      t.oppg = +(t.ptsAgainst / t.played).toFixed(1);
    }
    delete t.ptsFor;
    delete t.ptsAgainst;
  }

  const totalTeams = Object.keys(teams).length;
  if (totalTeams > 0) {
    writeJsonFile(BASKET_ELO_CACHE_PATH, { savedAt: new Date().toISOString(), count: totalTeams, teams });
    logs.push(`[BasketElo Real] Grátis/sem chave: ${standingsTeams} equipas via Standings + ${processedGames} jogos recentes (MOV) → ${totalTeams} equipas com Elo/PPG/descanso real.`);
  } else {
    logs.push('[BasketElo Real] Sem histórico recente disponível nesta tentativa.');
  }
  return teams;
}

function enrichWithBasketballElo(matches, basketEloMap, logs) {
  const keys = Object.keys(basketEloMap || {});
  if (!keys.length) return matches;
  let enriched = 0;

  const findTeam = (rawName) => {
    const c = canonicalizeName(rawName);
    if (!c) return null;
    if (basketEloMap[c]) return basketEloMap[c];
    if (c.length >= 5) {
      const hit = keys.find(k => k.length >= 5 && (k.includes(c) || c.includes(k)));
      if (hit) return basketEloMap[hit];
    }
    return null;
  };

  for (const m of matches) {
    if (m.category !== 'Basquetebol') continue;
    const tH = findTeam(m.home);
    const tA = findTeam(m.away);
    if (!tH || !tA) continue;
    // Só marca como REAL se ambas tiverem pelo menos 2 jogos no histórico/classificação
    const hasEnoughData = (tH.played >= 2 && tA.played >= 2);
    if (!hasEnoughData) continue;

    m.stats = {
      ...(m.stats || {}),
      eloHome: tH.elo,
      eloAway: tA.elo,
      ppgHome: tH.ppg,
      oppgHome: tH.oppg,
      ppgAway: tA.ppg,
      oppgAway: tA.oppg,
      playedHome: tH.played,
      playedAway: tA.played
    };

    if (tH.form && !m.context.formHome) m.context.formHome = tH.form;
    if (tA.form && !m.context.formAway) m.context.formAway = tA.form;

    // Calcular dias de descanso reais até à data do jogo (deteta Back-to-Back!)
    const matchTs = Date.parse(m.date);
    if (Number.isFinite(matchTs)) {
      if (tH.lastPlayedIso && Number.isFinite(Date.parse(tH.lastPlayedIso))) {
        const diffH = Math.round((matchTs - Date.parse(tH.lastPlayedIso)) / 86400000);
        if (diffH >= 0 && diffH <= 14) m.context.restDaysHome = Math.max(1, diffH);
      }
      if (tA.lastPlayedIso && Number.isFinite(Date.parse(tA.lastPlayedIso))) {
        const diffA = Math.round((matchTs - Date.parse(tA.lastPlayedIso)) / 86400000);
        if (diffA >= 0 && diffA <= 14) m.context.restDaysAway = Math.max(1, diffA);
      }
    }

    if (!m.records) m.records = { home: null, away: null };
    if (!m.records.home && tH.played > 0) m.records.home = `${tH.wins}V-${tH.losses}D`;
    if (!m.records.away && tA.played > 0) m.records.away = `${tA.wins}V-${tA.losses}D`;

    const netH = (tH.ppg && tH.oppg) ? `${(tH.ppg - tH.oppg) >= 0 ? '+' : ''}${(tH.ppg - tH.oppg).toFixed(1)}` : null;
    const netA = (tA.ppg && tA.oppg) ? `${(tA.ppg - tA.oppg) >= 0 ? '+' : ''}${(tA.ppg - tA.oppg).toFixed(1)}` : null;
    const netNote = (netH && netA) ? ` · Diff ${netH} vs ${netA} pts/j` : '';

    m.provenance.stats = 'REAL';
    m.provenance.statsNote = `BasketElo MOV real (${tH.elo} vs ${tA.elo}${netNote})`;
    enriched++;
  }

  if (logs && enriched > 0) {
    logs.push(`[BasketElo Real] Elo MOV, médias PPG e descanso real aplicados a ${enriched} jogo(s) de Basquetebol.`);
  }
  return matches;
}

// 5. TheSportsDB Free Public API (chave pública "3", 12 grandes ligas!)
async function collectFromTheSportsDB(daysAhead, logs) {
  const leagueIds = [
    // Portugal (Top 7)
    { id: '4344', category: 'Futebol', region: 'Portugal', league: 'Liga Portugal Betclic', oddsKey: 'soccer_portugal_primeira_liga', fdCode: 'PPL' },
    { id: '4628', category: 'Futebol', region: 'Portugal', league: 'Liga Portugal 2 Meu Super', oddsKey: null, fdCode: null },
    { id: '4510', category: 'Futebol', region: 'Portugal', league: 'Taça de Portugal', oddsKey: null, fdCode: null },
    // Resto Top 7 Europa
    { id: '4328', category: 'Futebol', region: 'Inglaterra', league: 'Premier League', oddsKey: 'soccer_epl', fdCode: 'PL' },
    { id: '4329', category: 'Futebol', region: 'Inglaterra', league: 'EFL Championship', oddsKey: 'soccer_efl_champ', fdCode: 'ELC' },
    { id: '4335', category: 'Futebol', region: 'Espanha', league: 'LaLiga', oddsKey: 'soccer_spain_la_liga', fdCode: 'PD' },
    { id: '4400', category: 'Futebol', region: 'Espanha', league: 'LaLiga 2 (Hypermotion)', oddsKey: 'soccer_spain_segunda_division', fdCode: null },
    { id: '4332', category: 'Futebol', region: 'Itália', league: 'Serie A', oddsKey: 'soccer_italy_serie_a', fdCode: 'SA' },
    { id: '4331', category: 'Futebol', region: 'Alemanha', league: 'Bundesliga', oddsKey: 'soccer_germany_bundesliga', fdCode: 'BL1' },
    { id: '4334', category: 'Futebol', region: 'França', league: 'Ligue 1', oddsKey: 'soccer_france_ligue_1', fdCode: 'FL1' },
    { id: '4401', category: 'Futebol', region: 'França', league: 'Ligue 2', oddsKey: 'soccer_france_ligue_two', fdCode: null },
    { id: '4337', category: 'Futebol', region: 'Países Baixos', league: 'Eredivisie', oddsKey: 'soccer_netherlands_eredivisie', fdCode: 'DED' },
    { id: '4480', category: 'Futebol', region: 'Europa (UEFA)', league: 'UEFA Champions League', oddsKey: 'soccer_uefa_champs_league', fdCode: 'CL' },
    // Américas (América Latina + Norte)
    { id: '4351', category: 'Soccer', region: 'Brasil', league: 'Brasileirão Série A', oddsKey: 'soccer_brazil_campeonato', fdCode: 'BSA' },
    { id: '4406', category: 'Soccer', region: 'Argentina', league: 'Liga Profesional Argentina', oddsKey: 'soccer_argentina_primera_division', fdCode: null },
    { id: '4350', category: 'Soccer', region: 'México', league: 'Liga MX', oddsKey: 'soccer_mexico_ligamx', fdCode: null },
    { id: '4346', category: 'Soccer', region: 'EUA / Canadá', league: 'MLS', oddsKey: 'soccer_usa_mls', fdCode: null },
    // Basquetebol (Américas & Europa)
    { id: '4387', category: 'Basquetebol', region: 'EUA / Canadá', league: 'NBA', oddsKey: 'basketball_nba', fdCode: null },
    { id: '4546', category: 'Basquetebol', region: 'Europa', league: 'EuroLeague Basketball', oddsKey: 'basketball_euroleague', fdCode: null },
    { id: '4547', category: 'Basquetebol', region: 'Europa', league: 'EuroCup Basketball', oddsKey: null, fdCode: null },
    { id: '4408', category: 'Basquetebol', region: 'Espanha', league: 'Liga ACB (Endesa)', oddsKey: null, fdCode: null },
    { id: '4475', category: 'Basquetebol', region: 'Turquia', league: 'Basketbol Süper Ligi (Turquia)', oddsKey: null, fdCode: null },
    { id: '4431', category: 'Basquetebol', region: 'Inglaterra', league: 'British Basketball League', oddsKey: null, fdCode: null }
  ];

  const collected = [];
  const nowMs = Date.now();
  const maxMs = nowMs + Math.max(7, daysAhead) * 86400000;
  let errors = 0;

  await mapPool(leagueIds, 3, async (cfg) => {
    const url = `https://www.thesportsdb.com/api/v1/json/3/eventsnextleague.php?id=${cfg.id}`;
    const res = await fetchJsonSafe(url, {}, 9000);
    if (!res.ok) { errors++; return; }
    if (!Array.isArray(res.data?.events)) return;

    for (const ev of res.data.events) {
      const home = ev.strHomeTeam;
      const away = ev.strAwayTeam;
      if (!home || !away) continue;
      const rawDt = ev.strTimestamp || `${ev.dateEvent}T${ev.strTime || '15:00:00'}Z`;
      const ts = Date.parse(rawDt);
      if (!Number.isFinite(ts) || ts < nowMs - 3 * 3600000 || ts > maxMs) continue;

      collected.push({
        id: `tsdb_${ev.idEvent}`,
        matchKey: makeMatchKey(cfg.category, home, away, new Date(ts).toISOString()),
        dataOrigin: 'REAL_API',
        sourceName: 'TheSportsDB API',
        category: cfg.category,
        region: cfg.region,
        league: cfg.league,
        oddsSportKey: cfg.oddsKey,
        fdCode: cfg.fdCode,
        priority: 1,
        date: new Date(ts).toISOString(),
        status: 'SCHEDULED',
        statusDetail: ev.intRound ? `Jornada ${ev.intRound}` : 'Agendado',
        venue: ev.strVenue || '',
        home,
        away,
        records: { home: null, away: null },
        stats: cfg.category === 'Basquetebol'
          ? { eloHome: 1560, eloAway: 1550, playedHome: 0, playedAway: 0 }
          : { xgHome: 1.40, xgaHome: 1.25, xgAway: 1.25, xgaAway: 1.35, playedHome: 0, playedAway: 0 },
        context: { formHome: '', formAway: '', absencesHome: 0, absencesAway: 0, restDaysHome: 4, restDaysAway: 4 },
        odds: {},
        news: [],
        h2h: [],
        rosters: { home: [], away: [] },
        resilienceHome: 3,
        resilienceAway: 3,
        provenance: {
          fixture: 'REAL',
          stats: 'TESTE',
          statsNote: 'A aguardar ClubElo / classificação',
          odds: 'TESTE',
          oddsNote: 'Sem odds reais — adiciona ODDS_API_KEY ou insere manualmente',
          roster: 'TESTE',
          h2h: 'TESTE',
          news: 'TESTE'
        }
      });
    }
  });

  logs.push(`[TheSportsDB Free] 23 ligas consultadas (Top 7, Europa, Américas & Basquetebol) (${errors} erros) → ${collected.length} jogo(s) próximos obtidos.`);
  return collected;
}

// 6. API-Sports / API-Football (OPCIONAL GRÁTIS: 100 pedidos/dia)
async function collectFromApiSports(daysAhead, logs) {
  const apiKey = process.env.API_SPORTS_KEY;
  if (!apiKey) {
    logs.push('[API-Sports] Opcional (sem API_SPORTS_KEY — 100 req/dia grátis cobre o mundo todo).');
    return [];
  }

  const maxDays = Math.min(Math.max(1, Number(process.env.API_SPORTS_DAYS || 5)), daysAhead + 1);
  const now = new Date();
  const dates = Array.from({ length: maxDays }, (_, i) => fmtISODate(new Date(now.getTime() + i * 86400000)));
  const collected = [];
  let reqOk = 0;

  await mapPool(dates, 3, async (dateStr) => {
    const url = `https://v3.football.api-sports.io/fixtures?date=${dateStr}`;
    const res = await fetchJsonSafe(url, { 'x-apisports-key': apiKey }, 12000);
    if (!res.ok || !Array.isArray(res.data?.response)) {
      logs.push(`[API-Sports] ${dateStr}: ${res.error || 'resposta inválida'}`);
      return;
    }
    reqOk++;
    for (const item of res.data.response) {
      const st = item?.fixture?.status?.short || 'NS';
      if (['FT', 'AET', 'PEN', 'CANC', 'PST', 'ABD', 'AWD', 'WO'].includes(st)) continue;
      const homeName = item?.teams?.home?.name || '';
      const awayName = item?.teams?.away?.name || '';
      if (!homeName || !awayName) continue;

      const rawCountry = item?.league?.country || 'Internacional';
      const country = normalizeCountryPT(rawCountry);
      const leagueName = item?.league?.name || 'Liga Mundial';
      const category = AMERICAS_COUNTRIES.has(rawCountry) ? 'Soccer' : 'Futebol';
      const isoDate = item?.fixture?.date || `${dateStr}T12:00:00Z`;
      const isLive = ['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(st);

      collected.push({
        id: `apisports_${item.fixture.id}`,
        matchKey: makeMatchKey(category, homeName, awayName, isoDate),
        dataOrigin: 'REAL_API',
        sourceName: 'API-Sports (Global)',
        category,
        region: country,
        league: leagueName,
        priority: 2,
        date: isoDate,
        status: isLive ? 'LIVE' : 'SCHEDULED',
        statusDetail: item?.fixture?.status?.long || 'Agendado',
        venue: item?.fixture?.venue?.name || '',
        home: homeName,
        away: awayName,
        records: { home: null, away: null },
        stats: { xgHome: 1.40, xgaHome: 1.25, xgAway: 1.25, xgaAway: 1.35, playedHome: 0, playedAway: 0 },
        context: { formHome: '', formAway: '', absencesHome: 0, absencesAway: 0, restDaysHome: 4, restDaysAway: 4 },
        odds: {},
        news: [],
        h2h: [],
        rosters: { home: [], away: [] },
        resilienceHome: 3,
        resilienceAway: 3,
        provenance: {
          fixture: 'REAL',
          stats: 'TESTE',
          statsNote: 'A aguardar ClubElo / classificação',
          odds: 'TESTE',
          oddsNote: 'Sem odds reais — adiciona ODDS_API_KEY ou insere manualmente',
          roster: 'TESTE',
          h2h: 'TESTE',
          news: 'TESTE'
        }
      });
    }
  });

  logs.push(`[API-Sports] ${reqOk}/${dates.length} dia(s) consultados → ${collected.length} jogos mundiais.`);
  return collected;
}


// 6b. API-Sports Basketball (OPCIONAL GRÁTIS: 100 pedidos/dia na mesma API_SPORTS_KEY — cobre NBA, EuroLeague, Liga Betclic PT, ACB!)
async function collectFromApiSportsBasketball(daysAhead, logs) {
  const apiKey = process.env.API_SPORTS_KEY;
  if (!apiKey) return [];

  const maxDays = Math.min(Math.max(1, Number(process.env.API_SPORTS_BASKET_DAYS || 3)), daysAhead + 1);
  const now = new Date();
  const dates = Array.from({ length: maxDays }, (_, i) => fmtISODate(new Date(now.getTime() + i * 86400000)));
  const collected = [];
  let reqOk = 0;

  await mapPool(dates, 2, async (dateStr) => {
    const url = `https://v1.basketball.api-sports.io/games?date=${dateStr}`;
    const res = await fetchJsonSafe(url, { 'x-apisports-key': apiKey }, 11000);
    if (!res.ok || !Array.isArray(res.data?.response)) return;
    reqOk++;
    for (const item of res.data.response) {
      const st = item?.status?.short || 'NS';
      if (['FT', 'AOT', 'POST', 'CANC', 'SUSP', 'AWD', 'ABD'].includes(st)) continue;
      const homeName = item?.teams?.home?.name || '';
      const awayName = item?.teams?.away?.name || '';
      if (!homeName || !awayName) continue;

      const country = normalizeCountryPT(item?.country?.name || 'Internacional');
      const leagueName = item?.league?.name || 'Liga Basquetebol';
      const isoDate = item?.date || `${dateStr}T19:00:00Z`;
      const isLive = ['Q1', 'Q2', 'Q3', 'Q4', 'OT', 'BT', 'HT'].includes(st);

      collected.push({
        id: `apisports_bk_${item.id}`,
        matchKey: makeMatchKey('Basquetebol', homeName, awayName, isoDate),
        dataOrigin: 'REAL_API',
        sourceName: 'API-Sports Basketball',
        category: 'Basquetebol',
        region: country,
        league: leagueName,
        oddsSportKey: /nba/i.test(leagueName) ? 'basketball_nba' : /euroleague/i.test(leagueName) ? 'basketball_euroleague' : null,
        priority: /nba|euroleague|portugal|acb/i.test(`${leagueName} ${country}`) ? 1 : 2,
        date: isoDate,
        status: isLive ? 'LIVE' : 'SCHEDULED',
        statusDetail: item?.status?.long || 'Agendado',
        venue: '',
        home: homeName,
        away: awayName,
        records: { home: null, away: null },
        stats: { eloHome: 1560, eloAway: 1550, playedHome: 0, playedAway: 0 },
        context: { formHome: '', formAway: '', absencesHome: 0, absencesAway: 0, restDaysHome: 3, restDaysAway: 3 },
        odds: {},
        news: [],
        h2h: [],
        rosters: { home: [], away: [] },
        resilienceHome: 3,
        resilienceAway: 3,
        provenance: {
          fixture: 'REAL',
          stats: 'TESTE',
          statsNote: 'Elo base Basquetebol (TESTE)',
          odds: 'TESTE',
          oddsNote: 'Sem odds reais — adiciona ODDS_API_KEY ou insere manualmente',
          roster: 'TESTE',
          h2h: 'TESTE',
          news: 'TESTE'
        }
      });
    }
  });

  if (reqOk > 0) {
    logs.push(`[API-Sports Basketball] ${reqOk}/${dates.length} dia(s) → ${collected.length} jogos mundiais de Basquetebol.`);
  }
  return collected;
}

// 7. football-data.org v4 (OPCIONAL GRÁTIS — cache 24h tabelas)
async function enrichWithFootballData(matches, daysAhead, logs) {
  const apiKey = process.env.FOOTBALL_DATA_API_KEY;
  if (!apiKey) {
    logs.push('[football-data.org] Opcional (sem FOOTBALL_DATA_API_KEY no .env/Secrets).');
    return matches;
  }

  const headers = { 'X-Auth-Token': apiKey };
  const now = new Date();
  let added = 0;
  let enriched = 0;

  for (let offset = 0; offset <= daysAhead; offset += 10) {
    const startD = new Date(now.getTime() + offset * 86400000);
    const endD = new Date(now.getTime() + Math.min(daysAhead, offset + 9) * 86400000);
    const url = `https://api.football-data.org/v4/matches?dateFrom=${fmtISODate(startD)}&dateTo=${fmtISODate(endD)}`;
    const res = await fetchJsonSafe(url, headers, 11000);
    if (!res.ok || !res.data) {
      logs.push(`[football-data.org] Aviso (${fmtISODate(startD)}): ${res.error}`);
      continue;
    }

    const list = Array.isArray(res.data.matches) ? res.data.matches : [];
    for (const fm of list) {
      if (['FINISHED', 'CANCELLED', 'POSTPONED'].includes(fm.status)) continue;
      const homeName = fm?.homeTeam?.name || '';
      const awayName = fm?.awayTeam?.name || '';
      if (!homeName || !awayName) continue;

      const compName = fm?.competition?.name || 'Liga Europeia';
      const areaName = normalizeCountryPT(fm?.area?.name || 'Europa');
      const fdCode = fm?.competition?.code || null;
      const category = fdCode === 'BSA' ? 'Soccer' : 'Futebol';
      const isoDate = fm.utcDate;

      const existing = matches.find(m =>
        m.category === category &&
        Math.abs(Date.parse(m.date) - Date.parse(isoDate)) <= 36 * 3600 * 1000 &&
        teamsMatch(m.home, homeName) &&
        teamsMatch(m.away, awayName)
      );

      if (existing) {
        existing.fdCode = fdCode || existing.fdCode;
        existing.sourceName = existing.sourceName.includes('football-data') ? existing.sourceName : `${existing.sourceName} + football-data.org`;
        enriched++;
      } else {
        matches.push({
          id: `fd_${fm.id}`,
          matchKey: makeMatchKey(category, homeName, awayName, isoDate),
          dataOrigin: 'REAL_API',
          sourceName: 'football-data.org',
          category,
          region: areaName,
          league: compName,
          fdCode,
          priority: 1,
          date: isoDate,
          status: ['IN_PLAY', 'PAUSED'].includes(fm.status) ? 'LIVE' : 'SCHEDULED',
          statusDetail: fm.status === 'IN_PLAY' ? 'Em direto' : `Jornada ${fm.matchday || '-'}`,
          venue: '',
          home: homeName,
          away: awayName,
          records: { home: null, away: null },
          stats: { xgHome: 1.40, xgaHome: 1.25, xgAway: 1.25, xgaAway: 1.35, playedHome: 0, playedAway: 0 },
          context: { formHome: '', formAway: '', absencesHome: 0, absencesAway: 0, restDaysHome: 4, restDaysAway: 4 },
          odds: {},
          news: [],
          h2h: [],
          rosters: { home: [], away: [] },
          resilienceHome: 3,
          resilienceAway: 3,
          provenance: {
            fixture: 'REAL',
            stats: 'TESTE',
            statsNote: 'A aguardar classificação real',
            odds: 'TESTE',
            oddsNote: 'Sem odds reais — adiciona ODDS_API_KEY ou insere manualmente',
            roster: 'TESTE',
            h2h: 'TESTE',
            news: 'TESTE'
          }
        });
        added++;
      }
    }
  }

  const standingsCache = readJsonFile(STANDINGS_CACHE_PATH, {});
  const activeCodes = [...new Set(matches.map(m => m.fdCode).filter(Boolean))].slice(0, 8);
  let fromCache = 0;
  let fetchedNow = 0;

  for (const code of activeCodes) {
    let table = null;
    const entry = standingsCache[code];
    if (entry && (Date.now() - Date.parse(entry.savedAt || 0)) < 24 * 3600 * 1000 && Array.isArray(entry.table)) {
      table = entry.table;
      fromCache++;
    } else {
      const res = await fetchJsonSafe(`https://api.football-data.org/v4/competitions/${code}/standings`, headers, 10000);
      if (res.ok && res.data?.standings?.[0]?.table) {
        table = res.data.standings[0].table;
        standingsCache[code] = { savedAt: new Date().toISOString(), table };
        fetchedNow++;
      }
    }
    if (!table) continue;

    for (const m of matches) {
      if (m.fdCode !== code) continue;
      const rowH = table.find(r => teamsMatch(r.team?.name, m.home));
      const rowA = table.find(r => teamsMatch(r.team?.name, m.away));
      if (rowH && rowA && rowH.playedGames > 0 && rowA.playedGames > 0) {
        m.stats = {
          ...(m.stats || {}),
          xgHome: +(rowH.goalsFor / rowH.playedGames).toFixed(2),
          xgaHome: +(rowH.goalsAgainst / rowH.playedGames).toFixed(2),
          xgAway: +(rowA.goalsFor / rowA.playedGames).toFixed(2),
          xgaAway: +(rowA.goalsAgainst / rowA.playedGames).toFixed(2),
          playedHome: rowH.playedGames,
          playedAway: rowA.playedGames,
          posHome: rowH.position,
          posAway: rowA.position,
          ptsHome: rowH.points,
          ptsAway: rowA.points
        };
        if (rowH.form) m.context.formHome = rowH.form.replace(/,/g, '');
        if (rowA.form) m.context.formAway = rowA.form.replace(/,/g, '');
        m.records = {
          home: `${rowH.position}º (${rowH.points} pts · ${rowH.won}V-${rowH.draw}E-${rowH.lost}D)`,
          away: `${rowA.position}º (${rowA.points} pts · ${rowA.won}V-${rowA.draw}E-${rowA.lost}D)`
        };
        m.provenance.stats = 'REAL';
        m.provenance.statsNote = `Classificação real football-data.org (${code})`;
      }
    }
  }

  if (fetchedNow > 0) writeJsonFile(STANDINGS_CACHE_PATH, standingsCache);
  logs.push(`[football-data.org] +${added} novos, ${enriched} enriquecidos · Tabelas: ${fromCache} cache 24h + ${fetchedNow} novas.`);
  return matches;
}

// 8. The Odds API v4 (OPCIONAL GRÁTIS: 500/mês — só próximas 48h!)
async function enrichWithTheOddsApi(matches, logs) {
  const apiKey = process.env.ODDS_API_KEY;
  if (!apiKey) {
    logs.push('[The Odds API] Opcional (sem ODDS_API_KEY — jogos sem odds da ESPN ficarão marcados Sem Odds Reais).');
    return { matches, quotaRemaining: null };
  }

  const region = process.env.ODDS_REGION || 'eu';
  const maxLeagues = Math.max(1, Math.min(50, Number(process.env.ODDS_MAX_LEAGUES || 16)));
  const horizonHours = Math.max(12, Math.min(336, Number(process.env.ODDS_HORIZON_HOURS || 72)));
  const cutoffMs = Date.now() + horizonHours * 3600 * 1000;

  const keyPriority = new Map();
  // Garantir que Liga Portugal Betclic é sempre verificada na The Odds API (mesmo que a ESPN esteja em pausa/cache)
  keyPriority.set('soccer_portugal_primeira_liga', 0);

  for (const m of matches) {
    if (!m.oddsSportKey) continue;
    const ts = Date.parse(m.date);
    if (!Number.isFinite(ts) || ts > cutoffMs) continue;
    const p = m.priority || 3;
    if (!keyPriority.has(m.oddsSportKey) || p < keyPriority.get(m.oddsSportKey)) {
      keyPriority.set(m.oddsSportKey, p);
    }
  }

  // Se houver jogos de Ténis nas próximas 48h, descobre automaticamente torneios ATP/WTA ativos (pedido /v4/sports custa 0 créditos!)
  const hasHotTennis = matches.some(m => m.category === 'Ténis' && Number.isFinite(Date.parse(m.date)) && Date.parse(m.date) <= cutoffMs);
  if (hasHotTennis) {
    const spRes = await fetchJsonSafe(`https://api.the-odds-api.com/v4/sports/?apiKey=${encodeURIComponent(apiKey)}`, {}, 8000);
    if (spRes.ok && Array.isArray(spRes.data)) {
      const tennisKeys = spRes.data
        .filter(s => s.active && /^tennis_(atp|wta)_/i.test(s.key))
        .slice(0, 3);
      for (const tk of tennisKeys) {
        if (!keyPriority.has(tk.key)) keyPriority.set(tk.key, 1);
      }
    }
  }

  const allHotKeys = [...keyPriority.entries()].sort((a, b) => a[1] - b[1]).map(e => e[0]);
  const selectedKeys = allHotKeys.slice(0, maxLeagues);
  let matchedCount = 0;
  let quotaRemaining = null;

  await mapPool(selectedKeys, 4, async (sk) => {
    const url = `https://api.the-odds-api.com/v4/sports/${sk}/odds/?apiKey=${encodeURIComponent(apiKey)}&regions=${encodeURIComponent(region)}&markets=h2h&oddsFormat=decimal`;
    const res = await fetchJsonSafe(url, {}, 10000);
    if (res.headers && res.headers.get('x-requests-remaining')) {
      quotaRemaining = res.headers.get('x-requests-remaining');
    }
    if (!res.ok || !Array.isArray(res.data)) {
      logs.push(`[The Odds API] ${sk}: ${res.error}`);
      return;
    }

    for (const ev of res.data) {
      const isTennisKey = /^tennis_/i.test(sk);
      let target = matches.find(m =>
        (m.oddsSportKey === sk || (isTennisKey && m.category === 'Ténis')) &&
        Math.abs(Date.parse(m.date) - Date.parse(ev.commence_time)) <= 36 * 3600 * 1000 &&
        teamsMatch(m.home, ev.home_team) &&
        teamsMatch(m.away, ev.away_team)
      );
      // Se a ESPN/TheSportsDB não devolveu este jogo mas a The Odds API tem-no agendado com odds reais, cria-o!
      if (!target && ev.home_team && ev.away_team && ev.commence_time) {
        const meta = ESPN_LEAGUES.find(l => l.oddsKey === sk);
        const cat = isTennisKey ? 'Ténis' : (meta?.category || (/basketball/i.test(sk) ? 'Basquetebol' : 'Futebol'));
        const reg = meta?.region || (sk.includes('portugal') ? 'Portugal' : 'Internacional');
        const lgName = meta?.league || ev.sport_title || sk;
        const isTwoWayNew = cat === 'Ténis' || cat === 'Basquetebol';
        target = {
          id: `oddsapi_${ev.id || `${sk}_${Date.parse(ev.commence_time)}`}`,
          matchKey: makeMatchKey(cat, ev.home_team, ev.away_team, ev.commence_time),
          dataOrigin: 'REAL_API',
          sourceName: 'The Odds API',
          category: cat,
          region: reg,
          league: lgName,
          oddsSportKey: sk,
          fdCode: meta?.fdCode || null,
          priority: meta?.priority || 1,
          date: ev.commence_time,
          status: Date.parse(ev.commence_time) <= Date.now() ? 'LIVE' : 'SCHEDULED',
          statusDetail: 'Agendado',
          venue: '',
          home: ev.home_team,
          away: ev.away_team,
          records: { home: null, away: null },
          stats: isTwoWayNew
            ? { eloHome: 1580, eloAway: 1560, playedHome: 0, playedAway: 0 }
            : { xgHome: 1.40, xgaHome: 1.25, xgAway: 1.25, xgaAway: 1.35, playedHome: 0, playedAway: 0 },
          context: { formHome: '', formAway: '', absencesHome: 0, absencesAway: 0, restDaysHome: 4, restDaysAway: 4 },
          odds: {},
          news: [],
          h2h: [],
          rosters: { home: [], away: [] },
          resilienceHome: 3,
          resilienceAway: 3,
          provenance: {
            fixture: 'REAL',
            stats: 'TESTE',
            statsNote: 'A aguardar ClubElo / classificação',
            odds: 'TESTE',
            oddsNote: 'A recolher odds...',
            roster: 'TESTE',
            h2h: 'TESTE',
            news: 'TESTE'
          }
        };
        matches.push(target);
      }
      if (!target) continue;

      const parsedOdds = {};
      for (const bk of (ev.bookmakers || [])) {
        const h2h = (bk.markets || []).find(mk => mk.key === 'h2h');
        if (!h2h || !Array.isArray(h2h.outcomes)) continue;
        const outH = h2h.outcomes.find(o => teamsMatch(o.name, ev.home_team));
        const outA = h2h.outcomes.find(o => teamsMatch(o.name, ev.away_team));
        const outD = h2h.outcomes.find(o => /draw|empate/i.test(o.name));
        if (outH && outA) {
          parsedOdds[bk.title || bk.key] = (target.category === 'Ténis' || target.category === 'Basquetebol')
            ? { home: outH.price, away: outA.price }
            : (outD ? { home: outH.price, draw: outD.price, away: outA.price } : null);
          if (!parsedOdds[bk.title || bk.key]) delete parsedOdds[bk.title || bk.key];
        }
      }

      if (Object.keys(parsedOdds).length > 0) {
        target.odds = { ...target.odds, ...parsedOdds };
        target.provenance.odds = 'REAL';
        target.provenance.oddsNote = `The Odds API (${Object.keys(parsedOdds).length} corretoras reais)`;
        matchedCount++;
      }
    }
  });

  logs.push(`[The Odds API] Janela quente ${horizonHours}h: ${selectedKeys.length} liga(s) → ${matchedCount} jogo(s) com odds reais. Quota restante: ${quotaRemaining ?? 'N/D'}.`);
  return { matches, quotaRemaining };
}


// 8b. API-Sports Pre-Match Odds (OPCIONAL GRÁTIS: usa a mesma API_SPORTS_KEY — apenas 2 pedidos para hoje + amanhã!)
async function enrichWithApiSportsOdds(matches, logs) {
  const apiKey = process.env.API_SPORTS_KEY;
  if (!apiKey) return matches;

  const now = new Date();
  const dates = [fmtISODate(now), fmtISODate(new Date(now.getTime() + 86400000))];
  let matched = 0;

  for (const dateStr of dates) {
    const url = `https://v3.football.api-sports.io/odds?date=${dateStr}&bet=1`;
    const res = await fetchJsonSafe(url, { 'x-apisports-key': apiKey }, 12000);
    if (!res.ok || !Array.isArray(res.data?.response)) continue;

    for (const row of res.data.response) {
      const fixId = row?.fixture?.id;
      if (!fixId) continue;
      const target = matches.find(m => m.id === `apisports_${fixId}` || String(m.apiSportsId || '') === String(fixId));
      if (!target) continue;

      const parsed = {};
      for (const bk of (row.bookmakers || []).slice(0, 6)) {
        const mw = (bk.bets || []).find(b => b.id === 1 || /match winner/i.test(b.name || ''));
        if (!mw || !Array.isArray(mw.values)) continue;
        const vH = mw.values.find(v => v.value === 'Home');
        const vD = mw.values.find(v => v.value === 'Draw');
        const vA = mw.values.find(v => v.value === 'Away');
        const oH = Number(vH?.odd), oD = Number(vD?.odd), oA = Number(vA?.odd);
        if (oH > 1.01 && oD > 1.01 && oA > 1.01) {
          parsed[bk.name || `Bookie ${bk.id}`] = { home: +oH.toFixed(2), draw: +oD.toFixed(2), away: +oA.toFixed(2) };
        }
      }

      if (Object.keys(parsed).length > 0) {
        target.odds = { ...(target.odds || {}), ...parsed };
        target.provenance.odds = 'REAL';
        target.provenance.oddsNote = `API-Sports Odds (${Object.keys(parsed).length} corretoras reais)`;
        matched++;
      }
    }
  }

  if (matched > 0) {
    logs.push(`[API-Sports Odds] Odds reais pré-jogo associadas a ${matched} jogo(s) de hoje/amanhã.`);
  }
  return matches;
}

// 9. RSS Bot 3 (GRÁTIS, SEM CHAVE, cache 3h + ETag/304)
function parseRssItems(xml, sourceName) {
  const items = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRegex.exec(xml)) !== null) {
    const block = m[1];
    const extract = (tag) => {
      const r = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block);
      if (!r) return '';
      return r[1]
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ').trim();
    };
    const title = extract('title');
    const description = extract('description');
    const pubDate = extract('pubDate');
    const link = extract('link');
    if (title) {
      const parsedTs = Date.parse(pubDate);
      items.push({
        title, description, link, source: sourceName,
        date: Number.isFinite(parsedTs) ? new Date(parsedTs).toISOString() : new Date().toISOString()
      });
    }
  }
  return items;
}

async function enrichWithRealNewsRSS(matches, logs, forceFull = false) {
  const rssCache = readJsonFile(RSS_CACHE_PATH, { feeds: {} });
  const allArticles = [];
  let cachedFeeds = 0;
  let notModifiedFeeds = 0;
  let downloadedFeeds = 0;

  await Promise.all(RSS_FEEDS.map(async (feed) => {
    const prev = rssCache.feeds[feed.url];
    const ageMs = prev ? (Date.now() - Date.parse(prev.savedAt || 0)) : Infinity;

    if (!forceFull && prev && ageMs < 3 * 3600 * 1000 && Array.isArray(prev.items)) {
      cachedFeeds++;
      allArticles.push(...prev.items);
      return;
    }

    const reqHeaders = {};
    if (prev?.etag) reqHeaders['If-None-Match'] = prev.etag;
    if (prev?.lastModified) reqHeaders['If-Modified-Since'] = prev.lastModified;

    const res = await fetchTextSafe(feed.url, reqHeaders, 8500);
    if (res.ok && res.status === 304 && Array.isArray(prev?.items)) {
      notModifiedFeeds++;
      prev.savedAt = new Date().toISOString();
      allArticles.push(...prev.items);
      return;
    }
    if (!res.ok || !res.text) {
      if (Array.isArray(prev?.items)) allArticles.push(...prev.items);
      return;
    }

    const items = parseRssItems(res.text, feed.name).slice(0, 45);
    rssCache.feeds[feed.url] = {
      savedAt: new Date().toISOString(),
      etag: res.headers?.get('etag') || null,
      lastModified: res.headers?.get('last-modified') || null,
      items
    };
    downloadedFeeds++;
    allArticles.push(...items);
  }));

  writeJsonFile(RSS_CACHE_PATH, rssCache);

  const indexedArticles = allArticles.map(art => ({
    ...art,
    hay: stripAccents(`${art.title} ${art.description}`),
    cls: classifyHeadline(`${art.title} ${art.description}`)
  }));

  let attached = 0;
  for (const m of matches) {
    const hCanon = canonicalizeName(m.home);
    const aCanon = canonicalizeName(m.away);
    const hShort = hCanon.split(' ').filter(w => w.length >= 4);
    const aShort = aCanon.split(' ').filter(w => w.length >= 4);

    const found = [];
    for (const art of indexedArticles) {
      const hitH = (hCanon.length >= 4 && art.hay.includes(hCanon)) || (hShort.length > 0 && hShort.every(w => art.hay.includes(w)));
      const hitA = (aCanon.length >= 4 && art.hay.includes(aCanon)) || (aShort.length > 0 && aShort.every(w => art.hay.includes(w)));
      if (!hitH && !hitA) continue;
      found.push({
        team: hitH ? m.home : m.away,
        title: art.title, source: art.source, link: art.link, date: art.date,
        eventType: art.cls.eventType, severity: art.cls.severity,
        isReal: true, origin: 'REAL_RSS'
      });
      if (found.length >= 8) break;
    }

    if (found.length > 0) {
      m.news = found;
      attached += found.length;
    }
    m.provenance.news = 'REAL';
  }

  logs.push(`[RSS Bot 3] ${downloadedFeeds} novos · ${notModifiedFeeds} ETag-304 · ${cachedFeeds} cache 3h → ${allArticles.length} notícias (${attached} associadas).`);
  return matches;
}

// Orquestrador Principal em 2 Fases (v4.4 anti-bloqueio + merge seguro)
async function syncRealMatches(daysAhead = 14, options = {}) {
  loadEnv();
  const safeDays = Math.max(0, Math.min(30, Number(daysAhead) || 14));
  const forceFull = Boolean(options.force);
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const onPhase1 = typeof options.onPhase1 === 'function' ? options.onPhase1 : () => {};

  const skipDays = Math.max(1, Number(process.env.SMART_SKIP_DAYS || 7));
  const healthMap = readJsonFile(HEALTH_PATH, {});
  const tStart = Date.now();
  const logs = [`[${new Date().toISOString()}] ApexStats v5.4 Sync (${forceFull ? 'COMPLETO' : 'SMART SKIP'} · Hoje + ${safeDays}d · 9 APIs)...`];

  const now = new Date();
  const chunks48h = buildEspnDateChunks(now, Math.min(safeDays, 2));
  const chunksFull = buildEspnDateChunks(now, Math.min(safeDays, 14));
  const chunksWeek = buildEspnDateChunks(now, Math.min(safeDays, 7));

  const skippedLeagues = [];
  const activeToScan = [];
  for (const cfg of ESPN_LEAGUES) {
    if (shouldSmartSkip(cfg, healthMap, forceFull, skipDays)) skippedLeagues.push(cfg);
    else activeToScan.push(cfg);
  }

  const phase1Leagues = activeToScan.filter(l => (l.priority || 3) === 1);
  const phase2Leagues = activeToScan.filter(l => (l.priority || 3) > 1);

  onProgress({ phase: 1, pct: 15, text: `Fase 1 rápida: ${phase1Leagues.length} ligas principais + ClubElo + OpenLigaDB...` });

  const [p1EspnResults, apiSportsMatches, apiSportsBasketMatches, openLigaMatches, clubEloMap, espnFootStandingsMap, tennisEloMap, basketEloMap] = await Promise.all([
    mapPool(phase1Leagues, 5, (cfg) => fetchEspnLeagueMultiRange(cfg, chunks48h)),
    collectFromApiSports(safeDays, logs),
    collectFromApiSportsBasketball(safeDays, logs),
    collectFromOpenLigaDB(safeDays, logs),
    loadClubEloMap(logs).catch(e => { logs.push(`[ClubElo] Erro: ${e.message}`); return {}; }),
    loadEspnFootballStandings(logs, forceFull).catch(e => { logs.push(`[ESPN Standings] Erro: ${e.message}`); return {}; }),
    loadTennisEloRatings(logs).catch(e => { logs.push(`[Open Tennis] Erro: ${e.message}`); return {}; }),
    loadBasketballEloRatings(logs, forceFull).catch(e => { logs.push(`[BasketElo] Erro: ${e.message}`); return {}; })
  ]);

  let phase1Matches = mergeMatchLists(mergeMatchLists([...apiSportsMatches], apiSportsBasketMatches), openLigaMatches);
  for (const r of p1EspnResults) {
    if (r.matches.length) phase1Matches = mergeMatchLists(phase1Matches, r.matches);
  }
  enrichWithEspnFootballStandings(phase1Matches, espnFootStandingsMap, null);
  enrichWithClubElo(phase1Matches, clubEloMap, null);
  enrichWithTennisElo(phase1Matches, tennisEloMap, null);
  enrichWithBasketballElo(phase1Matches, basketEloMap, null);
  phase1Matches.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

  const p1Elapsed = ((Date.now() - tStart) / 1000).toFixed(1);
  logs.push(`[Fase 1] Concluída em ${p1Elapsed}s → ${phase1Matches.length} jogos rápidos.`);
  onProgress({ phase: 1, pct: 45, text: `Fase 1 pronta (${p1Elapsed}s): ${phase1Matches.length} jogos! A carregar restantes ligas, TheSportsDB, Odds e RSS...` });
  onPhase1(phase1Matches);

  const p2Tasks = [];
  if (safeDays > 2) {
    // Ligas Priority 1 (incl. Portugal, Top 7, NBA, Ténis) consultam TODOS os blocos até 14 dias (mesmo na viragem do ano!)
    for (const cfg of phase1Leagues) p2Tasks.push({ cfg, ranges: chunksFull });
  }
  for (const cfg of phase2Leagues) {
    const useFull = TOP7_COUNTRIES.includes(cfg.region);
    p2Tasks.push({ cfg, ranges: useFull ? chunksFull : chunksWeek });
  }

  onProgress({ phase: 2, pct: 60, text: `Fase 2: ${p2Tasks.length} ligas (${skippedLeagues.length} Smart Skip) + TheSportsDB (23 ligas)...` });
  const [p2EspnResults, tsdbMatches] = await Promise.all([
    mapPool(p2Tasks, 5, (t) => fetchEspnLeagueMultiRange(t.cfg, t.ranges)),
    collectFromTheSportsDB(safeDays, logs)
  ]);

  const finalByPath = new Map();
  for (const r of p1EspnResults) finalByPath.set(r.cfg.path, r);
  for (const r of p2EspnResults) {
    const prev = finalByPath.get(r.cfg.path);
    if (!prev) {
      finalByPath.set(r.cfg.path, r);
    } else if (r.status === 'ok') {
      finalByPath.set(r.cfg.path, {
        ...r,
        matches: mergeMatchLists(prev.matches || [], r.matches || [])
      });
    }
  }

  let allMatches = mergeMatchLists(mergeMatchLists(mergeMatchLists([...apiSportsMatches], apiSportsBasketMatches), openLigaMatches), tsdbMatches);
  const monitoredLeagues = [];
  const nowIso = new Date().toISOString();
  const sampleErrors = new Set();
  let espnOkCount = 0;
  let espnErrCount = 0;

  for (const cfg of ESPN_LEAGUES) {
    if (finalByPath.has(cfg.path)) {
      const r = finalByPath.get(cfg.path);
      if (r.status === 'ok') espnOkCount++;
      else if (r.status === 'error') {
        espnErrCount++;
        if (r.error && sampleErrors.size < 5) sampleErrors.add(`${cfg.path}: ${r.error}`);
      }

      allMatches = mergeMatchLists(allMatches, r.matches);
      healthMap[cfg.path] = {
        lastChecked: nowIso,
        lastActive: r.matches.length > 0 ? nowIso : (healthMap[cfg.path]?.lastActive || null),
        lastCount: r.matches.length,
        lastDaysChecked: safeDays,
        lastStatus: r.status
      };
      monitoredLeagues.push({
        category: cfg.category, region: cfg.region, league: cfg.league,
        path: cfg.path, priority: cfg.priority || 3,
        count: r.matches.length, status: r.status, error: r.error || undefined, skipped: false
      });
    } else {
      monitoredLeagues.push({
        category: cfg.category, region: cfg.region, league: cfg.league,
        path: cfg.path, priority: cfg.priority || 3,
        count: 0, status: 'smart-skipped', skipped: true
      });
    }
  }

  writeJsonFile(HEALTH_PATH, healthMap);
  logs.push(`[ESPN] ${espnOkCount} ligas OK · ${espnErrCount} erros · ${skippedLeagues.length} Smart Skip.${sampleErrors.size ? ` Exemplos erro: ${[...sampleErrors].join(' | ')}` : ''}`);

  onProgress({ phase: 2, pct: 80, text: 'A cruzar Odds reais, Tabelas ESPN/football-data, ClubElo, BasketElo, Open Tennis e RSS...' });
  // 1) Recolher Odds primeiro (pode criar jogos como Liga Portugal se a ESPN estiver em atraso)
  const oddsRes = await enrichWithTheOddsApi(allMatches, logs);
  allMatches = oddsRes.matches;
  allMatches = await enrichWithApiSportsOdds(allMatches, logs);
  // 2) Agora enriquecer TODOS os jogos (incluindo os criados pela The Odds API!) com tabelas reais e Elo real
  allMatches = await enrichWithFootballData(allMatches, safeDays, logs);
  allMatches = enrichWithEspnFootballStandings(allMatches, espnFootStandingsMap, logs);
  allMatches = enrichWithClubElo(allMatches, clubEloMap, logs);
  const olRes = await enrichWithOpenLigaDB(allMatches, logs);
  allMatches = olRes.matches;
  allMatches = enrichWithTennisElo(allMatches, tennisEloMap, logs);
  allMatches = enrichWithBasketballElo(allMatches, basketEloMap, logs);
  allMatches = await enrichWithRealNewsRSS(allMatches, logs, forceFull);

  allMatches.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

  const todayISO = fmtISODate(new Date());
  const todayCount = allMatches.filter(m => String(m.date).slice(0, 10) === todayISO).length;
  const futureCount = allMatches.length - todayCount;
  const withRealOdds = allMatches.filter(m => m.provenance?.odds === 'REAL').length;
  const withRealStats = allMatches.filter(m => m.provenance?.stats === 'REAL').length;
  const totalSec = ((Date.now() - tStart) / 1000).toFixed(1);

  logs.push(`[Concluído em ${totalSec}s] ${allMatches.length} jogos REAIS · Stats reais: ${withRealStats} · Odds reais: ${withRealOdds}.`);

  const payload = {
    schemaVersion: 5.4,
    syncedAt: new Date().toISOString(),
    durationSec: Number(totalSec),
    daysAhead: safeDays,
    smartSkippedCount: skippedLeagues.length,
    totalMonitoredLeagues: ESPN_LEAGUES.length,
    monitoredLeagues,
    summary: {
      totalReal: allMatches.length,
      todayReal: todayCount,
      futureReal: futureCount,
      withRealStats,
      withRealOdds,
      withoutRealOdds: allMatches.length - withRealOdds,
      oddsQuotaRemaining: oddsRes.quotaRemaining
    },
    apiStatus: {
      espn: espnOkCount > 0,
      clubElo: Object.keys(clubEloMap).length > 0,
      espnFootballStandings: Object.keys(espnFootStandingsMap).length > 0,
      openLigaDb: true,
      openTennis: Object.keys(tennisEloMap).length > 0,
      basketElo: Object.keys(basketEloMap).length > 0,
      theSportsDb: true,
      rss: true,
      apiSportsKeyConfigured: Boolean(process.env.API_SPORTS_KEY),
      footballDataKeyConfigured: Boolean(process.env.FOOTBALL_DATA_API_KEY),
      oddsApiKeyConfigured: Boolean(process.env.ODDS_API_KEY)
    },
    logs,
    matches: allMatches
  };

  // Backtesting Automático (v5.1): congela previsões pré-jogo reais + liquida jogos terminados!
  try {
    onProgress({ phase: 2, pct: 92, text: 'A atualizar histórico de Backtesting e verificar resultados finais...' });
    const evaluatedForHistory = evaluateMatches(allMatches, { w1: 0.50, w2: 0.30, w3: 0.20, halfLifeDays: 4 });
    recordPreMatchPredictions(evaluatedForHistory, logs);
    await settlePendingPredictions(fetchJsonSafe, mapPool, logs);
    const hist = loadPredictionHistory();
    payload.backtestSummary = computeBacktestStats(hist.records);
  } catch (btErr) {
    logs.push(`[Backtest] Aviso: ${btErr.message}`);
  }

  writeJsonFile(REAL_CACHE_PATH, payload);
  writeJsonFile(PUBLIC_REAL_CACHE_PATH, payload);
  onProgress({ phase: 2, pct: 100, text: `Sincronização concluída em ${totalSec}s!` });
  return payload;
}

function loadCachedRealMatches() {
  return readJsonFile(REAL_CACHE_PATH, null) || readJsonFile(PUBLIC_REAL_CACHE_PATH, null);
}

function loadManualMatches() {
  const parsed = readJsonFile(MANUAL_CACHE_PATH, []);
  return Array.isArray(parsed) ? parsed : [];
}

function saveManualMatches(list) {
  writeJsonFile(MANUAL_CACHE_PATH, list);
}

if (require.main === module) {
  loadEnv();
  const days = Number(process.argv[2] || process.env.DEFAULT_SYNC_DAYS || 14);
  const force = process.argv.includes('--force');
  syncRealMatches(days, { force }).then(res => {
    console.log(res.logs.join('\n'));
    console.log(`\nConcluído em ${res.durationSec}s! Total: ${res.summary.totalReal} jogos reais guardados em data/ e public/data/.`);
  }).catch(err => {
    console.error('Erro na sincronização:', err);
    process.exit(1);
  });
}

async function settleBacktestOnly() {
  loadEnv();
  const logs = [];
  const res = await settlePendingPredictions(fetchJsonSafe, mapPool, logs);
  return { ...res, logs };
}

module.exports = {
  loadEnv,
  syncRealMatches,
  settleBacktestOnly,
  loadCachedRealMatches,
  loadManualMatches,
  saveManualMatches
};
