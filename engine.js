/**
 * engine.js (v4.8)
 * Motor estatístico ApexStats v4.8:
 * - Bot 1 (Força Base, sem odds):
 *     * Futebol/Soccer: Poisson Dixon-Coles 0..10 (suporta xG/golos reais e/ou ClubElo real)
 *     * Futsal: Poisson ritmo & eficácia
 *     * Ténis: Elo por piso + conversão exata Bo3 -> Bo5
 * - Bot 2 (Contexto Imediato, sem odds): forma ponderada, ausências, descanso
 * - Bot 3 (Extra-campo & Notícias): deduplicação 48h, decaimento temporal blindado, resiliência
 * - Módulo de Odds separado: remoção de vig método Power (Pinnacle preferencial) + +EV% + 1/4 Kelly
 * - Motor Principal: combinação em espaço log-odds (softmax) garantindo soma = 100.0%
 */

const { canonicalizeName } = require('./canonical');

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function factorial(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function poissonPmf(lambda, k) {
  const l = Math.max(0.05, lambda);
  return (Math.pow(l, k) * Math.exp(-l)) / factorial(k);
}

// Matriz Poisson 0..10 com correção Dixon-Coles (rho = -0.10) e renormalização exata
function dixonColes1X2(lambdaH, lambdaA, rho = -0.10) {
  const maxGoals = 10;
  let sum = 0;
  const grid = [];
  for (let i = 0; i <= maxGoals; i++) {
    grid[i] = [];
    for (let j = 0; j <= maxGoals; j++) {
      let p = poissonPmf(lambdaH, i) * poissonPmf(lambdaA, j);
      let tau = 1;
      if (i === 0 && j === 0) tau = 1 - lambdaH * lambdaA * rho;
      else if (i === 0 && j === 1) tau = 1 + lambdaH * rho;
      else if (i === 1 && j === 0) tau = 1 + lambdaA * rho;
      else if (i === 1 && j === 1) tau = 1 - rho;
      p = Math.max(0, p * tau);
      grid[i][j] = p;
      sum += p;
    }
  }
  let pH = 0, pD = 0, pA = 0;
  for (let i = 0; i <= maxGoals; i++) {
    for (let j = 0; j <= maxGoals; j++) {
      const norm = sum > 0 ? grid[i][j] / sum : 0;
      if (i > j) pH += norm;
      else if (i === j) pD += norm;
      else pA += norm;
    }
  }
  return [pH, pD, pA];
}

// Conversão Ténis Bo3 -> Bo5 via probabilidade por set
function bo3ToBo5(pBo3) {
  const p = clamp(pBo3, 0.01, 0.99);
  let lo = 0, hi = 1;
  for (let i = 0; i < 32; i++) {
    const s = (lo + hi) / 2;
    if (s * s * (3 - 2 * s) < p) lo = s; else hi = s;
  }
  const s = (lo + hi) / 2;
  return Math.pow(s, 3) * (10 - 15 * s + 6 * s * s);
}

// Ajuste seguro em espaço log-odds (softmax)
function applyContextSoftmax(probs, deltas) {
  const eps = 1e-4;
  const logits = probs.map((p, i) => Math.log(clamp(p, eps, 1 - eps)) + (deltas[i] || 0));
  const maxL = Math.max(...logits);
  const exps = logits.map(l => Math.exp(l - maxL));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map(e => e / total);
}

// Remoção de margem (vig) pelo método Power
function removeVigPower(oddsArr) {
  if (!Array.isArray(oddsArr) || oddsArr.some(o => !Number.isFinite(o) || o <= 1.01)) {
    return null;
  }
  const inv = oddsArr.map(o => 1 / o);
  const overround = inv.reduce((a, b) => a + b, 0);
  if (overround <= 1) {
    return inv.map(p => p / overround);
  }
  let lo = 0.5, hi = 6.0;
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) / 2;
    const s = inv.reduce((acc, p) => acc + Math.pow(p, mid), 0);
    if (s > 1) lo = mid; else hi = mid;
  }
  const k = (lo + hi) / 2;
  const raw = inv.map(p => Math.pow(p, k));
  const total = raw.reduce((a, b) => a + b, 0);
  return raw.map(p => p / total);
}

// Decaimento temporal blindado contra datas futuras
function timeDecayWeight(isoDate, nowMs = Date.now(), halfLifeDays = 4) {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 0;
  const days = Math.max(0, (nowMs - ts) / 86400000);
  return Math.pow(0.5, days / Math.max(0.5, halfLifeDays));
}

// Bot 1: Força Base (ZERO odds)
function runBot1(match) {
  const isTennis = match.category === 'Ténis';
  const isBasket = match.category === 'Basquetebol';
  const s = match.stats || {};

  if (isBasket) {
    const eloH = Number.isFinite(s.eloHome) ? s.eloHome : 1560;
    const eloA = Number.isFinite(s.eloAway) ? s.eloAway : 1550;
    // Fator casa em Basquetebol (~+65 Elo ≈ +2.5 a +3 pontos médios)
    const homeAdv = match.neutralVenue ? 0 : 65;
    const diff = (eloH - eloA) + homeAdv;
    const pH = clamp(1 / (1 + Math.pow(10, -diff / 400)), 0.05, 0.95);
    return {
      isTwoWay: true,
      probs: [pH, 1 - pH],
      modelLabel: 'Elo Basquetebol (2-Way · c/ Prolong.)',
      summary: `Elo ${Math.round(eloH)}${homeAdv ? ' (+65 casa)' : ''} vs ${Math.round(eloA)}`
    };
  }

  if (isTennis) {
    const eloH = Number.isFinite(s.eloHome) ? s.eloHome : 1600;
    const eloA = Number.isFinite(s.eloAway) ? s.eloAway : 1600;
    const surfDelta = (Number(s.surfaceBonusHome) || 0) - (Number(s.surfaceBonusAway) || 0);
    const diff = (eloH - eloA) + surfDelta;
    let pH = 1 / (1 + Math.pow(10, -diff / 400));
    if (match.format === 'Bo5') {
      pH = bo3ToBo5(pH);
    }
    pH = clamp(pH, 0.05, 0.95);
    return {
      isTwoWay: true,
      probs: [pH, 1 - pH],
      modelLabel: `Elo Piso (${match.surface || 'Hard'} · ${match.format || 'Bo3'})`,
      summary: `Elo ${Math.round(eloH)} vs ${Math.round(eloA)}`
    };
  }

  if (match.category === 'Futsal') {
    const attH = Number.isFinite(s.xgHome) ? s.xgHome : 3.2;
    const attA = Number.isFinite(s.xgAway) ? s.xgAway : 2.8;
    const defH = Number.isFinite(s.xgaHome) ? s.xgaHome : 2.7;
    const defA = Number.isFinite(s.xgaAway) ? s.xgaAway : 2.9;
    const lH = clamp((attH + defA) / 2 * 1.07, 1.2, 6.2);
    const lA = clamp((attA + defH) / 2 * 0.95, 1.0, 5.8);
    const probs = dixonColes1X2(lH, lA, -0.04);
    return {
      isTwoWay: false,
      probs,
      lambdaH: +lH.toFixed(2),
      lambdaA: +lA.toFixed(2),
      modelLabel: 'Futsal Poisson (Ritmo & Eficácia)',
      summary: `Golos esp. ${lH.toFixed(2)} – ${lA.toFixed(2)}`
    };
  }

  // Futebol & Soccer -> Dixon-Coles 0..10 (integra ClubElo real quando disponível!)
  const hasGoals = Number.isFinite(s.xgHome) && Number.isFinite(s.xgAway) && (Number(s.playedHome) > 0 || match.provenance?.stats === 'REAL');
  const hasClubElo = Number.isFinite(s.clubEloHome) && Number.isFinite(s.clubEloAway);

  const homeAdv = match.neutralVenue ? 1.0 : 1.09;
  let lH, lA, modelLabel, summary;

  if (hasClubElo) {
    // Diferença Elo -> fator multiplicativo calibrado (cada +100 Elo ~ +22% força ofensiva relativa)
    const eloDiff = clamp(s.clubEloHome - s.clubEloAway, -500, 500);
    const eloLH = clamp(1.36 * Math.exp(eloDiff / 520) * (match.neutralVenue ? 1.0 : 1.08), 0.35, 3.8);
    const eloLA = clamp(1.22 * Math.exp(-eloDiff / 520) * (match.neutralVenue ? 1.0 : 0.94), 0.30, 3.4);

    if (hasGoals && Number(s.playedHome) >= 4 && Number(s.playedAway) >= 4) {
      // Mistura 55% ClubElo (força estrutural) + 45% Golos reais da época
      const gLH = clamp(((s.xgHome + (s.xgaAway || 1.3)) / 2) * homeAdv, 0.35, 3.8);
      const gLA = clamp(((s.xgAway + (s.xgaHome || 1.3)) / 2) * (match.neutralVenue ? 1.0 : 0.94), 0.30, 3.4);
      lH = 0.55 * eloLH + 0.45 * gLH;
      lA = 0.55 * eloLA + 0.45 * gLA;
      modelLabel = 'Dixon-Coles + ClubElo Híbrido';
      summary = `Elo ${Math.round(s.clubEloHome)} vs ${Math.round(s.clubEloAway)} · λ ${lH.toFixed(2)}–${lA.toFixed(2)}`;
    } else {
      lH = eloLH;
      lA = eloLA;
      modelLabel = 'Dixon-Coles via ClubElo Real';
      summary = `ClubElo ${Math.round(s.clubEloHome)} vs ${Math.round(s.clubEloAway)} · λ ${lH.toFixed(2)}–${lA.toFixed(2)}`;
    }
  } else {
    const xgH = Number.isFinite(s.xgHome) ? s.xgHome : 1.45;
    const xgaH = Number.isFinite(s.xgaHome) ? s.xgaHome : 1.25;
    const xgA = Number.isFinite(s.xgAway) ? s.xgAway : 1.25;
    const xgaA = Number.isFinite(s.xgaAway) ? s.xgaAway : 1.35;
    lH = clamp(((xgH + xgaA) / 2) * homeAdv, 0.35, 3.8);
    lA = clamp(((xgA + xgaH) / 2) * (match.neutralVenue ? 1.0 : 0.94), 0.30, 3.4);
    modelLabel = 'Poisson Dixon-Coles (0..10)';
    summary = `λ ${lH.toFixed(2)} – ${lA.toFixed(2)}`;
  }

  const probs = dixonColes1X2(lH, lA, -0.10);
  return {
    isTwoWay: false,
    probs,
    lambdaH: +lH.toFixed(2),
    lambdaA: +lA.toFixed(2),
    modelLabel,
    summary
  };
}

// Bot 2: Contexto Imediato (ZERO odds)
function runBot2(match) {
  const c = match.context || {};
  const formScore = (str) => {
    const clean = String(str || '').toUpperCase().replace(/[^WDL]/g, '').slice(-5);
    if (!clean) return 0.5;
    let pts = 0, max = 0;
    for (let i = 0; i < clean.length; i++) {
      const w = 0.6 + i * 0.2;
      max += 3 * w;
      if (clean[i] === 'W') pts += 3 * w;
      else if (clean[i] === 'D') pts += 1 * w;
    }
    return max > 0 ? pts / max : 0.5;
  };

  const fH = formScore(c.formHome);
  const fA = formScore(c.formAway);
  const absH = Number(c.absencesHome) || 0;
  const absA = Number(c.absencesAway) || 0;
  const restH = Number.isFinite(c.restDaysHome) ? c.restDaysHome : 4;
  const restA = Number.isFinite(c.restDaysAway) ? c.restDaysAway : 4;

  const rawMoraleH = 3 + (fH - 0.5) * 3.0 - absH * 0.28 + clamp(restH - 3, -2, 2) * 0.12;
  const rawMoraleA = 3 + (fA - 0.5) * 3.0 - absA * 0.28 + clamp(restA - 3, -2, 2) * 0.12;
  const moraleHome = +clamp(rawMoraleH, 1, 5).toFixed(1);
  const moraleAway = +clamp(rawMoraleA, 1, 5).toFixed(1);

  const edge = clamp((moraleHome - moraleAway) * 0.14, -0.55, 0.55);

  return {
    moraleHome,
    moraleAway,
    absencesTotal: absH + absA,
    deltaHome: edge,
    deltaAway: -edge,
    alertAbsences: absH >= 2 || absA >= 2
  };
}

// Bot 3: Notícias & Instabilidade (deduplicação 48h + decaimento temporal)
function runBot3(match, halfLifeDays = 4, nowMs = Date.now()) {
  const rawNews = Array.isArray(match.news) ? match.news : [];
  const homeKey = canonicalizeName(match.home);
  const awayKey = canonicalizeName(match.away);

  const sorted = [...rawNews].sort((a, b) => Date.parse(b.date || 0) - Date.parse(a.date || 0));
  const kept = [];
  let duplicatesRemoved = 0;

  for (const item of sorted) {
    const teamK = canonicalizeName(item.team || '');
    const evType = item.eventType || 'geral';
    const ts = Date.parse(item.date || nowMs);
    const isDup = kept.some(k => {
      const kTeam = canonicalizeName(k.team || '');
      const kTs = Date.parse(k.date || nowMs);
      return kTeam === teamK && (k.eventType || 'geral') === evType && Math.abs(ts - kTs) <= 48 * 3600 * 1000;
    });
    if (isDup) {
      duplicatesRemoved++;
      continue;
    }
    const decay = timeDecayWeight(item.date, nowMs, halfLifeDays);
    kept.push({ ...item, decay: +decay.toFixed(3) });
  }

  let instH = 1.0;
  let instA = 1.0;
  let severeAlert = false;

  for (const n of kept) {
    const sev = clamp(Number(n.severity) || 2, 1, 5);
    const impact = Math.max(0, (sev - 1.5)) * n.decay * 0.85;
    if (sev >= 4 && n.decay >= 0.45) severeAlert = true;
    const tKey = canonicalizeName(n.team || '');
    if (tKey && tKey === homeKey) instH += impact;
    else if (tKey && tKey === awayKey) instA += impact;
  }

  const resilienceH = clamp(Number(match.resilienceHome) || 3, 1, 5);
  const resilienceA = clamp(Number(match.resilienceAway) || 3, 1, 5);

  const instabilityHome = +clamp(instH, 1, 5).toFixed(1);
  const instabilityAway = +clamp(instA, 1, 5).toFixed(1);

  const penaltyH = (instabilityHome - 1) * (1.25 - resilienceH * 0.15) * 0.11;
  const penaltyA = (instabilityAway - 1) * (1.25 - resilienceA * 0.15) * 0.11;
  const netDelta = clamp(penaltyA - penaltyH, -0.45, 0.45);

  return {
    instabilityHome,
    instabilityAway,
    resilienceHome: resilienceH,
    resilienceAway: resilienceA,
    dedupedNews: kept,
    duplicatesRemoved,
    severeAlert,
    deltaHome: netDelta,
    deltaAway: -netDelta
  };
}

// Módulo de Odds separado (Pinnacle preferencial -> Power no-vig -> +EV%)
function evaluateOdds(match, finalProbs, bestIdx) {
  const oddsMap = match.odds || {};
  const bookmakers = Object.keys(oddsMap).filter(bk => {
    const o = oddsMap[bk];
    if (!o) return false;
    return (match.category === 'Ténis' || match.category === 'Basquetebol')
      ? (o.home > 1.01 && o.away > 1.01)
      : (o.home > 1.01 && o.draw > 1.01 && o.away > 1.01);
  });

  if (bookmakers.length === 0) {
    const pModel = clamp(finalProbs[bestIdx], 0.02, 0.98);
    const fairOdd = +(1 / pModel).toFixed(2);
    // Odd de mercado estimada com margem típica de corretora (~5%) — SEMPRE sinalizada como estimada/TESTE
    const estimatedMarketOdd = +Math.max(1.03, (1 / (pModel * 1.05))).toFixed(2);
    return {
      hasRealOdds: false,
      refBookmaker: null,
      bestBookmaker: null,
      bestOdd: null,
      fairOdd,
      estimatedMarketOdd,
      marketProb: null,
      evPct: null,
      kellyQuarterPct: null,
      vigPct: null
    };
  }

  const refBk = bookmakers.find(b => b.toLowerCase().includes('pinnacle')) || bookmakers[0];
  const refObj = oddsMap[refBk];
  const refArr = (match.category === 'Ténis' || match.category === 'Basquetebol')
    ? [refObj.home, refObj.away]
    : [refObj.home, refObj.draw, refObj.away];

  const vigPct = +((refArr.reduce((s, o) => s + 1 / o, 0) - 1) * 100).toFixed(2);
  const noVigProbs = removeVigPower(refArr);

  const keyName = (match.category === 'Ténis' || match.category === 'Basquetebol')
    ? (bestIdx === 0 ? 'home' : 'away')
    : (bestIdx === 0 ? 'home' : bestIdx === 1 ? 'draw' : 'away');

  let bestOdd = 0;
  let bestBookmaker = refBk;
  for (const bk of bookmakers) {
    const val = Number(oddsMap[bk][keyName]);
    if (val > bestOdd) {
      bestOdd = val;
      bestBookmaker = bk;
    }
  }

  const pModel = clamp(finalProbs[bestIdx], 0.01, 0.99);
  const fairOdd = +(1 / pModel).toFixed(2);
  const evPct = +(((pModel * bestOdd) - 1) * 100).toFixed(2);
  const rawKelly = bestOdd > 1 ? ((pModel * (bestOdd - 1) - (1 - pModel)) / (bestOdd - 1)) : 0;
  const kellyQuarterPct = +clamp(rawKelly * 0.25 * 100, 0, 3.0).toFixed(2);

  const estimatedMarketOdd = +Math.max(1.03, (1 / (pModel * 1.05))).toFixed(2);
  return {
    hasRealOdds: match.provenance?.odds === 'REAL',
    refBookmaker: refBk,
    bestBookmaker,
    bestOdd: +bestOdd.toFixed(2),
    fairOdd,
    estimatedMarketOdd,
    marketProb: noVigProbs ? +(noVigProbs[bestIdx] * 100).toFixed(1) : null,
    evPct,
    kellyQuarterPct,
    vigPct
  };
}

function evaluateMatches(matches, config = {}) {
  const w1 = Number.isFinite(config.w1) ? config.w1 : 0.50;
  const w2 = Number.isFinite(config.w2) ? config.w2 : 0.30;
  const w3 = Number.isFinite(config.w3) ? config.w3 : 0.20;
  const halfLifeDays = Number.isFinite(config.halfLifeDays) ? config.halfLifeDays : 4;
  const nowMs = Date.now();

  const normSum = Math.max(0.01, w1 + w2 + w3);
  const nw2 = w2 / normSum;
  const nw3 = w3 / normSum;

  return matches.map(m => {
    const b1 = runBot1(m);
    const b2 = runBot2(m);
    const b3 = runBot3(m, halfLifeDays, nowMs);

    const isTwoWay = b1.isTwoWay;
    const dH = (b2.deltaHome * (nw2 / 0.30)) + (b3.deltaHome * (nw3 / 0.20));
    const dA = (b2.deltaAway * (nw2 / 0.30)) + (b3.deltaAway * (nw3 / 0.20));
    const deltas = isTwoWay ? [dH, dA] : [dH, 0, dA];

    const finalProbs = applyContextSoftmax(b1.probs, deltas);
    let bestIdx = 0;
    for (let i = 1; i < finalProbs.length; i++) {
      if (finalProbs[i] > finalProbs[bestIdx]) bestIdx = i;
    }

    const pickLabel = isTwoWay
      ? (bestIdx === 0 ? `Vitória ${m.home}` : `Vitória ${m.away}`)
      : (bestIdx === 0 ? `Vitória ${m.home} (1)` : bestIdx === 1 ? 'Empate (X)' : `Vitória ${m.away} (2)`);

    const successRate = +(finalProbs[bestIdx] * 100).toFixed(1);
    const oddsEval = evaluateOdds(m, finalProbs, bestIdx);

    const prov = m.provenance || {};
    let realSignals = 0;
    if (prov.fixture === 'REAL') realSignals++;
    if (prov.stats === 'REAL') realSignals++;
    if (prov.odds === 'REAL') realSignals++;
    if (prov.news === 'REAL') realSignals++;

    const confidence = realSignals >= 3 ? 'Alta' : realSignals >= 2 ? 'Média' : 'Baixa (Parcial Teste)';

    let stars = 1;
    if (successRate >= 72) stars = 5;
    else if (successRate >= 62) stars = 4;
    else if (successRate >= 52) stars = 3;
    else if (successRate >= 44) stars = 2;

    const alertReasons = [];
    if (b2.alertAbsences) alertReasons.push(`${b2.absencesTotal} ausência(s) relevantes`);
    if (b3.severeAlert) alertReasons.push('notícia grave recente (≥ 4/5)');

    return {
      ...m,
      analysis: {
        bot1: b1,
        bot2: b2,
        bot3: b3,
        finalProbs: finalProbs.map(p => +(p * 100).toFixed(1)),
        bestIdx,
        pickLabel,
        successRate,
        stars,
        confidence,
        oddsEval,
        hasAlert: alertReasons.length > 0,
        alertReasons
      }
    };
  });
}

module.exports = {
  dixonColes1X2,
  bo3ToBo5,
  applyContextSoftmax,
  removeVigPower,
  timeDecayWeight,
  evaluateMatches
};
