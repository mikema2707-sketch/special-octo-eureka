/**
 * canonical.js (v4.1)
 * Normalização de nomes de equipas/jogadores (IDs canónicos),
 * catálogo alargado de ~80 ligas e taças reais na ESPN + football-data.org + The Odds API,
 * presets rápidos de Futsal e dicionário de eventos RSS (Bot 3).
 */

const TEAM_ALIASES = {
  // Portugal — 1.ª e 2.ª Liga + Futsal
  'sporting cp': ['sporting', 'sporting lisbon', 'sporting clube de portugal', 'scp', 'leoes'],
  'sl benfica': ['benfica', 'sport lisboa e benfica', 'slb', 'aguias'],
  'fc porto': ['porto', 'futebol clube do porto', 'fcp', 'dragoes'],
  'sc braga': ['braga', 'sporting braga', 'sporting clube de braga'],
  'vitoria sc': ['vitoria guimaraes', 'vitoria de guimaraes', 'guimaraes'],
  'fc famalicao': ['famalicao'],
  'casa pia ac': ['casa pia'],
  'gil vicente fc': ['gil vicente'],
  'rio ave fc': ['rio ave'],
  'moreirense fc': ['moreirense'],
  'santa clara': ['cd santa clara'],
  'estoril praia': ['estoril', 'gd estoril praia'],
  'boavista fc': ['boavista'],
  'fc arouca': ['arouca'],
  'cf estrela amadora': ['estrela amadora', 'estrela da amadora'],
  'cd nacional': ['nacional', 'nacional madeira'],
  'sc farense': ['farense'],
  'avs futebol sad': ['avs', 'avs sad'],
  'cd tondela': ['tondela'],
  'fc vizela': ['vizela'],
  'gd chaves': ['chaves'],
  'fc alverca': ['alverca'],
  'scu torreense': ['torreense'],
  'ud leiria': ['uniao de leiria', 'leiria'],
  'academico viseu': ['academico de viseu'],
  'fc penafiel': ['penafiel'],
  'fc pacos ferreira': ['pacos de ferreira', 'pacos ferreira'],
  'maritimo': ['cs maritimo'],
  'leixoes sc': ['leixoes'],
  'cd feirense': ['feirense'],
  'portimonense': ['portimonense sc'],
  'cd mafra': ['mafra'],
  'ud oliveirense': ['oliveirense'],
  'fc felgueiras': ['felgueiras'],

  // Inglaterra — Premier League & Championship
  'manchester city': ['man city', 'manchester city fc', 'mcfc'],
  'manchester united': ['man united', 'man utd', 'manchester united fc', 'mufc'],
  'arsenal': ['arsenal fc', 'gunners'],
  'liverpool': ['liverpool fc', 'lfc'],
  'chelsea': ['chelsea fc'],
  'tottenham hotspur': ['tottenham', 'spurs'],
  'newcastle united': ['newcastle', 'newcastle utd'],
  'aston villa': ['aston villa fc'],
  'brighton hove albion': ['brighton', 'brighton and hove albion'],
  'west ham united': ['west ham', 'west ham utd'],
  'nottingham forest': ['nottm forest', 'nott forest'],
  'wolverhampton wanderers': ['wolves', 'wolverhampton'],
  'crystal palace': ['crystal palace fc'],
  'afc bournemouth': ['bournemouth'],
  'brentford': ['brentford fc'],
  'fulham': ['fulham fc'],
  'everton': ['everton fc'],
  'leicester city': ['leicester'],
  'ipswich town': ['ipswich'],
  'southampton': ['southampton fc'],
  'leeds united': ['leeds'],
  'burnley': ['burnley fc'],
  'sheffield united': ['sheffield utd'],
  'sunderland': ['sunderland afc'],
  'middlesbrough': ['boro'],
  'west bromwich albion': ['west brom', 'wba'],
  'norwich city': ['norwich'],
  'coventry city': ['coventry'],
  'watford': ['watford fc'],
  'blackburn rovers': ['blackburn'],
  'bristol city': ['bristol'],
  'luton town': ['luton'],
  'millwall': ['millwall fc'],
  'stoke city': ['stoke'],
  'swansea city': ['swansea'],
  'queens park rangers': ['qpr'],
  'cardiff city': ['cardiff'],
  'hull city': ['hull'],
  'wrexham': ['wrexham afc'],

  // Espanha — LaLiga & LaLiga 2
  'real madrid': ['real madrid cf'],
  'fc barcelona': ['barcelona', 'barca'],
  'atletico madrid': ['atletico de madrid', 'club atletico de madrid', 'atleti'],
  'athletic bilbao': ['athletic club', 'athletic club bilbao'],
  'real sociedad': ['real sociedad de futbol'],
  'villarreal': ['villarreal cf'],
  'real betis': ['betis', 'real betis balompie'],
  'sevilla': ['sevilla fc'],
  'valencia': ['valencia cf'],
  'girona': ['girona fc'],
  'celta vigo': ['rc celta', 'celta de vigo'],
  'osasuna': ['ca osasuna'],
  'mallorca': ['rcd mallorca'],
  'getafe': ['getafe cf'],
  'rayo vallecano': ['rayo'],
  'espanyol': ['rcd espanyol'],
  'deportivo alaves': ['alaves'],
  'ud las palmas': ['las palmas'],
  'real valladolid': ['valladolid'],
  'cd leganes': ['leganes'],
  'levante ud': ['levante'],
  'real oviedo': ['oviedo'],
  'racing santander': ['racing de santander'],
  'sporting gijon': ['sporting de gijon'],
  'real zaragoza': ['zaragoza'],
  'granada cf': ['granada'],
  'almeria': ['ud almeria'],
  'elche cf': ['elche'],
  'cadiz cf': ['cadiz'],

  // Itália — Serie A & Serie B
  'inter milan': ['inter', 'internazionale', 'fc internazionale milano'],
  'ac milan': ['milan'],
  'juventus': ['juventus fc', 'juve'],
  'ssc napoli': ['napoli'],
  'atalanta': ['atalanta bc'],
  'as roma': ['roma'],
  'ss lazio': ['lazio'],
  'acf fiorentina': ['fiorentina'],
  'bologna': ['bologna fc'],
  'torino': ['torino fc'],
  'udinese': ['udinese calcio'],
  'genoa': ['genoa cfc'],
  'cagliari': ['cagliari calcio'],
  'empoli': ['empoli fc'],
  'hellas verona': ['verona'],
  'lecce': ['us lecce'],
  'parma': ['parma calcio'],
  'como': ['como 1907'],
  'sassuolo': ['us sassuolo'],
  'palermo': ['palermo fc'],
  'sampdoria': ['uc sampdoria'],

  // Alemanha — Bundesliga & 2. Bundesliga
  'bayern munich': ['fc bayern munchen', 'bayern munchen', 'bayern'],
  'bayer leverkusen': ['bayer 04 leverkusen', 'leverkusen'],
  'borussia dortmund': ['dortmund', 'bvb'],
  'rb leipzig': ['leipzig'],
  'eintracht frankfurt': ['frankfurt'],
  'vfb stuttgart': ['stuttgart'],
  'sc freiburg': ['freiburg'],
  'borussia monchengladbach': ['gladbach', 'monchengladbach'],
  'vfl wolfsburg': ['wolfsburg'],
  'werder bremen': ['bremen'],
  'tsg hoffenheim': ['hoffenheim'],
  'union berlin': ['1 fc union berlin'],
  'fsv mainz 05': ['mainz', 'mainz 05'],
  'fc augsburg': ['augsburg'],
  'hamburger sv': ['hamburg', 'hsv'],
  'fc koln': ['koln', 'cologne', '1 fc koln'],
  'schalke 04': ['fc schalke 04', 'schalke'],
  'hertha bsc': ['hertha berlin', 'hertha'],
  'hannover 96': ['hannover'],

  // França — Ligue 1 & Ligue 2
  'paris saint germain': ['psg', 'paris sg', 'paris saint-germain'],
  'olympique marseille': ['marseille', 'om', 'olympique de marseille'],
  'as monaco': ['monaco'],
  'lille osc': ['lille', 'losc'],
  'olympique lyon': ['lyon', 'ol', 'olympique lyonnais'],
  'ogc nice': ['nice'],
  'rc lens': ['lens'],
  'stade rennais': ['rennes'],
  'stade brestois': ['brest'],
  'rc strasbourg': ['strasbourg'],
  'fc nantes': ['nantes'],
  'toulouse fc': ['toulouse'],
  'as saint etienne': ['saint etienne', 'st etienne'],
  'paris fc': ['pfc'],
  'fc lorient': ['lorient'],
  'fc metz': ['metz'],

  // Resto da Europa (Holanda, Bélgica, Escócia, Turquia, Grécia, Áustria, Suíça, Nórdicos, Leste)
  'psv eindhoven': ['psv'],
  'ajax': ['afc ajax', 'ajax amsterdam'],
  'feyenoord': ['feyenoord rotterdam'],
  'az alkmaar': ['az'],
  'fc twente': ['twente'],
  'club brugge': ['club brugge kv', 'bruges'],
  'rsc anderlecht': ['anderlecht'],
  'union saint gilloise': ['union sg', 'royale union saint-gilloise'],
  'krc genk': ['genk'],
  'kaa gent': ['gent'],
  'royal antwerp': ['antwerp'],
  'celtic': ['celtic fc', 'celtic glasgow'],
  'rangers': ['rangers fc', 'glasgow rangers'],
  'aberdeen': ['aberdeen fc'],
  'heart of midlothian': ['hearts'],
  'galatasaray': ['galatasaray sk'],
  'fenerbahce': ['fenerbahce sk'],
  'besiktas': ['besiktas jk'],
  'trabzonspor': ['trabzonspor'],
  'olympiacos': ['olympiacos piraeus', 'olympiakos'],
  'panathinaikos': ['panathinaikos fc'],
  'aek athens': ['aek'],
  'paok': ['paok salonika', 'paok thessaloniki'],
  'red bull salzburg': ['rb salzburg', 'salzburg', 'fc salzburg'],
  'sturm graz': ['sk sturm graz'],
  'rapid vienna': ['rapid wien', 'sk rapid'],
  'young boys': ['bsc young boys'],
  'fc basel': ['basel'],
  'fc zurich': ['zurich'],
  'fc copenhagen': ['copenhagen', 'fc kobenhavn'],
  'fc midtjylland': ['midtjylland'],
  'brondby if': ['brondby'],
  'bodo glimt': ['fk bodo glimt', 'bodo/glimt'],
  'molde fk': ['molde'],
  'rosenborg': ['rosenborg bk'],
  'malmo ff': ['malmo'],
  'djurgardens if': ['djurgarden'],
  'legia warsaw': ['legia warszawa', 'legia'],
  'lech poznan': ['lech'],
  'slavia prague': ['slavia praha', 'sk slavia prague'],
  'sparta prague': ['sparta praha', 'ac sparta prague'],
  'fcsb': ['steaua bucharest'],

  // Arábia Saudita & Ásia
  'al hilal': ['al-hilal', 'al hilal sfc'],
  'al nassr': ['al-nassr', 'al nassr fc'],
  'al ittihad': ['al-ittihad'],
  'al ahli': ['al-ahli', 'al ahli saudi'],
  'vissel kobe': ['kobe'],
  'yokohama f marinos': ['yokohama marinos'],
  'kawasaki frontale': ['kawasaki'],
  'urawa red diamonds': ['urawa reds'],
  'ulsan hd': ['ulsan hyundai'],

  // Américas / Soccer
  'inter miami': ['inter miami cf'],
  'la galaxy': ['los angeles galaxy'],
  'lafc': ['los angeles fc'],
  'columbus crew': ['columbus'],
  'fc cincinnati': ['cincinnati'],
  'seattle sounders': ['seattle sounders fc'],
  'new york red bulls': ['ny red bulls'],
  'new york city fc': ['nycfc'],
  'club america': ['america'],
  'cruz azul': ['cd cruz azul'],
  'tigres uanl': ['tigres'],
  'cf monterrey': ['monterrey', 'rayados'],
  'chivas guadalajara': ['guadalajara', 'chivas'],
  'flamengo': ['cr flamengo'],
  'palmeiras': ['se palmeiras'],
  'botafogo': ['botafogo fr'],
  'sao paulo': ['sao paulo fc'],
  'corinthians': ['sc corinthians'],
  'atletico mineiro': ['atletico-mg', 'galo'],
  'internacional': ['sc internacional'],
  'gremio': ['gremio fbpa'],
  'fluminense': ['fluminense fc'],
  'cruzeiro': ['cruzeiro ec'],
  'vasco da gama': ['vasco'],
  'santos': ['santos fc'],
  'river plate': ['ca river plate'],
  'boca juniors': ['ca boca juniors'],
  'racing club': ['racing avellaneda'],
  'independiente': ['ca independiente'],
  'san lorenzo': ['ca san lorenzo'],
  'velez sarsfield': ['velez'],
  'penarol': ['ca penarol'],
  'nacional uruguay': ['club nacional de football'],
  'colo colo': ['csd colo-colo'],
  'atletico nacional': ['nacional medellin'],

  // Futsal (Portugal, Espanha, Brasil, UEFA)
  'elpozo murcia': ['elpozo murcia costa calida'],
  'movistar inter': ['inter movistar', 'inter fs'],
  'palma futsal': ['illes balears palma futsal'],
  'jimbee cartagena': ['cartagena futsal'],
  'jaen paraiso interior': ['jaen futsal'],
  'leoes porto salvo': ['cr leoes de porto salvo'],
  'ferreira do zezere': ['sc ferreira do zezere'],
  'quinta dos lombos': ['crc quinta dos lombos'],
  'adcr caxinas': ['caxinas'],
  'electrico fc': ['electrico futsal'],
  'ad fundao': ['fundao futsal'],
  'magnus futsal': ['sorocaba', 'magnus'],
  'joinville futsal': ['jec krona', 'joinville']
};

function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ALIAS_INDEX = new Map();
for (const [canon, aliases] of Object.entries(TEAM_ALIASES)) {
  ALIAS_INDEX.set(stripAccents(canon), canon);
  for (const a of aliases) {
    ALIAS_INDEX.set(stripAccents(a), canon);
  }
}

function canonicalizeName(rawName) {
  const norm = stripAccents(rawName);
  if (!norm) return '';
  if (ALIAS_INDEX.has(norm)) return ALIAS_INDEX.get(norm);
  const stripped = norm
    .replace(/\b(fc|cf|sc|ac|cd|ud|afc|gd|ad|cr|ca|se|ec|rcd|rc|ss|as|us|fk|sk|bk|kv|jk|sv|if)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (ALIAS_INDEX.has(stripped)) return ALIAS_INDEX.get(stripped);
  return stripped || norm;
}

function makeMatchKey(category, homeName, awayName, isoDate) {
  const day = String(isoDate || '').slice(0, 10);
  const h = canonicalizeName(homeName);
  const a = canonicalizeName(awayName);
  return `${category}|${day}|${h}|${a}`;
}

function teamsMatch(nameA, nameB) {
  const ca = canonicalizeName(nameA);
  const cb = canonicalizeName(nameB);
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  if (ca.length >= 4 && cb.length >= 4 && (ca.includes(cb) || cb.includes(ca))) return true;
  return false;
}

/**
 * Catálogo completo de competições reais na ESPN (grátis, sem chave)
 * priority: 1 = topo (prioridade máxima para The Odds API gratuita), 2 = secundária/internacional, 3 = restante
 */
const ESPN_LEAGUES = [
  // ===================== FUTEBOL — PORTUGAL =====================
  { path: 'soccer/por.1', category: 'Futebol', region: 'Portugal', league: 'Liga Portugal Betclic', oddsKey: 'soccer_portugal_primeira_liga', fdCode: 'PPL', priority: 1 },
  { path: 'soccer/por.2', category: 'Futebol', region: 'Portugal', league: 'Liga Portugal 2 Meu Super', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/por.taca.portugal', category: 'Futebol', region: 'Portugal', league: 'Taça de Portugal', oddsKey: null, fdCode: null, priority: 1 },
  { path: 'soccer/por.league_cup', category: 'Futebol', region: 'Portugal', league: 'Taça da Liga (Allianz Cup)', oddsKey: null, fdCode: null, priority: 2 },

  // ===================== FUTEBOL — INGLATERRA =====================
  { path: 'soccer/eng.1', category: 'Futebol', region: 'Inglaterra', league: 'Premier League', oddsKey: 'soccer_epl', fdCode: 'PL', priority: 1 },
  { path: 'soccer/eng.2', category: 'Futebol', region: 'Inglaterra', league: 'EFL Championship', oddsKey: 'soccer_efl_champ', fdCode: 'ELC', priority: 1 },
  { path: 'soccer/eng.3', category: 'Futebol', region: 'Inglaterra', league: 'EFL League One', oddsKey: 'soccer_england_league1', fdCode: null, priority: 3 },
  { path: 'soccer/eng.4', category: 'Futebol', region: 'Inglaterra', league: 'EFL League Two', oddsKey: 'soccer_england_league2', fdCode: null, priority: 3 },
  { path: 'soccer/eng.fa', category: 'Futebol', region: 'Inglaterra', league: 'FA Cup', oddsKey: 'soccer_fa_cup', fdCode: null, priority: 2 },
  { path: 'soccer/eng.league_cup', category: 'Futebol', region: 'Inglaterra', league: 'EFL Cup (Carabao Cup)', oddsKey: 'soccer_england_efl_cup', fdCode: null, priority: 2 },
  { path: 'soccer/eng.w.1', category: 'Futebol', region: 'Inglaterra', league: "Women's Super League", oddsKey: null, fdCode: null, priority: 3 },

  // ===================== FUTEBOL — ESPANHA =====================
  { path: 'soccer/esp.1', category: 'Futebol', region: 'Espanha', league: 'LaLiga', oddsKey: 'soccer_spain_la_liga', fdCode: 'PD', priority: 1 },
  { path: 'soccer/esp.2', category: 'Futebol', region: 'Espanha', league: 'LaLiga 2 (Hypermotion)', oddsKey: 'soccer_spain_segunda_division', fdCode: null, priority: 2 },
  { path: 'soccer/esp.copa_del_rey', category: 'Futebol', region: 'Espanha', league: 'Copa del Rey', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/esp.super_cup', category: 'Futebol', region: 'Espanha', league: 'Supertaça de Espanha', oddsKey: null, fdCode: null, priority: 2 },

  // ===================== FUTEBOL — ITÁLIA =====================
  { path: 'soccer/ita.1', category: 'Futebol', region: 'Itália', league: 'Serie A', oddsKey: 'soccer_italy_serie_a', fdCode: 'SA', priority: 1 },
  { path: 'soccer/ita.2', category: 'Futebol', region: 'Itália', league: 'Serie B', oddsKey: 'soccer_italy_serie_b', fdCode: null, priority: 2 },
  { path: 'soccer/ita.coppa_italia', category: 'Futebol', region: 'Itália', league: 'Coppa Italia', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/ita.super_cup', category: 'Futebol', region: 'Itália', league: 'Supercoppa Italiana', oddsKey: null, fdCode: null, priority: 2 },

  // ===================== FUTEBOL — ALEMANHA =====================
  { path: 'soccer/ger.1', category: 'Futebol', region: 'Alemanha', league: 'Bundesliga', oddsKey: 'soccer_germany_bundesliga', fdCode: 'BL1', priority: 1 },
  { path: 'soccer/ger.2', category: 'Futebol', region: 'Alemanha', league: '2. Bundesliga', oddsKey: 'soccer_germany_bundesliga2', fdCode: null, priority: 2 },
  { path: 'soccer/ger.dfb_pokal', category: 'Futebol', region: 'Alemanha', league: 'DFB-Pokal', oddsKey: null, fdCode: null, priority: 2 },

  // ===================== FUTEBOL — FRANÇA =====================
  { path: 'soccer/fra.1', category: 'Futebol', region: 'França', league: 'Ligue 1', oddsKey: 'soccer_france_ligue_1', fdCode: 'FL1', priority: 1 },
  { path: 'soccer/fra.2', category: 'Futebol', region: 'França', league: 'Ligue 2', oddsKey: 'soccer_france_ligue_two', fdCode: null, priority: 2 },
  { path: 'soccer/fra.coupe_de_france', category: 'Futebol', region: 'França', league: 'Coupe de France', oddsKey: null, fdCode: null, priority: 2 },

  // ===================== FUTEBOL — RESTO DA EUROPA =====================
  { path: 'soccer/ned.1', category: 'Futebol', region: 'Países Baixos', league: 'Eredivisie', oddsKey: 'soccer_netherlands_eredivisie', fdCode: 'DED', priority: 1 },
  { path: 'soccer/ned.2', category: 'Futebol', region: 'Países Baixos', league: 'Eerste Divisie', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/ned.cup', category: 'Futebol', region: 'Países Baixos', league: 'KNVB Beker', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/bel.1', category: 'Futebol', region: 'Bélgica', league: 'Jupiler Pro League', oddsKey: 'soccer_belgium_first_div', fdCode: null, priority: 2 },
  { path: 'soccer/sco.1', category: 'Futebol', region: 'Escócia', league: 'Scottish Premiership', oddsKey: 'soccer_spl', fdCode: null, priority: 2 },
  { path: 'soccer/sco.tennents', category: 'Futebol', region: 'Escócia', league: 'Scottish Cup', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/tur.1', category: 'Futebol', region: 'Turquia', league: 'Süper Lig', oddsKey: 'soccer_turkey_super_league', fdCode: null, priority: 2 },
  { path: 'soccer/gre.1', category: 'Futebol', region: 'Grécia', league: 'Super League Grécia', oddsKey: 'soccer_greece_super_league', fdCode: null, priority: 2 },
  { path: 'soccer/aut.1', category: 'Futebol', region: 'Áustria', league: 'Admiral Bundesliga', oddsKey: 'soccer_austria_bundesliga', fdCode: null, priority: 3 },
  { path: 'soccer/sui.1', category: 'Futebol', region: 'Suíça', league: 'Super League Suíça', oddsKey: 'soccer_switzerland_superleague', fdCode: null, priority: 3 },
  { path: 'soccer/den.1', category: 'Futebol', region: 'Dinamarca', league: 'Superliga Dinamarca', oddsKey: 'soccer_denmark_superliga', fdCode: null, priority: 3 },
  { path: 'soccer/nor.1', category: 'Futebol', region: 'Noruega', league: 'Eliteserien', oddsKey: 'soccer_norway_eliteserien', fdCode: null, priority: 3 },
  { path: 'soccer/swe.1', category: 'Futebol', region: 'Suécia', league: 'Allsvenskan', oddsKey: 'soccer_sweden_allsvenskan', fdCode: null, priority: 3 },
  { path: 'soccer/irl.1', category: 'Futebol', region: 'Irlanda', league: 'League of Ireland', oddsKey: 'soccer_league_of_ireland', fdCode: null, priority: 3 },
  { path: 'soccer/pol.1', category: 'Futebol', region: 'Polónia', league: 'Ekstraklasa', oddsKey: 'soccer_poland_ekstraklasa', fdCode: null, priority: 3 },
  { path: 'soccer/cze.1', category: 'Futebol', region: 'Chéquia', league: 'Chance Liga (Chéquia)', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/rou.1', category: 'Futebol', region: 'Roménia', league: 'SuperLiga Roménia', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/rus.1', category: 'Futebol', region: 'Rússia', league: 'Premier League Rússia', oddsKey: null, fdCode: null, priority: 3 },

  // ===================== FUTEBOL — UEFA & SELEÇÕES / MUNDIAL =====================
  { path: 'soccer/uefa.champions', category: 'Futebol', region: 'Europa (UEFA)', league: 'UEFA Champions League', oddsKey: 'soccer_uefa_champs_league', fdCode: 'CL', priority: 1 },
  { path: 'soccer/uefa.europa', category: 'Futebol', region: 'Europa (UEFA)', league: 'UEFA Europa League', oddsKey: 'soccer_uefa_europa_league', fdCode: null, priority: 1 },
  { path: 'soccer/uefa.europa.conf', category: 'Futebol', region: 'Europa (UEFA)', league: 'UEFA Conference League', oddsKey: 'soccer_uefa_europa_conference_league', fdCode: null, priority: 1 },
  { path: 'soccer/uefa.wchampions', category: 'Futebol', region: 'Europa (UEFA)', league: "UEFA Women's Champions League", oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/uefa.nations', category: 'Futebol', region: 'Europa (UEFA)', league: 'UEFA Nations League', oddsKey: 'soccer_uefa_nations_league', fdCode: null, priority: 1 },
  { path: 'soccer/uefa.euro', category: 'Futebol', region: 'Europa (UEFA)', league: 'Campeonato da Europa (UEFA Euro)', oddsKey: 'soccer_uefa_european_championship', fdCode: 'EC', priority: 1 },
  { path: 'soccer/uefa.euroq', category: 'Futebol', region: 'Europa (UEFA)', league: 'Qualificação UEFA Euro', oddsKey: null, fdCode: null, priority: 2 },

  { path: 'soccer/fifa.world', category: 'Futebol', region: 'Mundial (FIFA)', league: 'Campeonato do Mundo FIFA', oddsKey: 'soccer_fifa_world_cup', fdCode: 'WC', priority: 1 },
  { path: 'soccer/fifa.cwc', category: 'Futebol', region: 'Mundial (FIFA)', league: 'Mundial de Clubes FIFA', oddsKey: null, fdCode: null, priority: 1 },
  { path: 'soccer/fifa.worldq.uefa', category: 'Futebol', region: 'Mundial (FIFA)', league: 'Qualificação Mundial — Europa', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/fifa.worldq.conmebol', category: 'Futebol', region: 'Mundial (FIFA)', league: 'Qualificação Mundial — América do Sul', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/fifa.worldq.concacaf', category: 'Futebol', region: 'Mundial (FIFA)', league: 'Qualificação Mundial — CONCACAF', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/fifa.worldq.afc', category: 'Futebol', region: 'Mundial (FIFA)', league: 'Qualificação Mundial — Ásia', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/fifa.worldq.caf', category: 'Futebol', region: 'Mundial (FIFA)', league: 'Qualificação Mundial — África', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/fifa.friendly', category: 'Futebol', region: 'Mundial (Seleções)', league: 'Jogos Particulares (Seleções)', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/caf.nations', category: 'Futebol', region: 'África (CAF)', league: 'Taça das Nações Africanas (CAN)', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/afc.asian.cup', category: 'Futebol', region: 'Ásia (AFC)', league: 'Taça Asiática (AFC)', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/conmebol.america', category: 'Futebol', region: 'América do Sul (CONMEBOL)', league: 'Copa América', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/concacaf.gold', category: 'Futebol', region: 'América do Norte (CONCACAF)', league: 'Gold Cup', oddsKey: null, fdCode: null, priority: 3 },

  // ===================== FUTEBOL — ÁSIA & OCEÂNIA =====================
  { path: 'soccer/ksa.1', category: 'Futebol', region: 'Arábia Saudita', league: 'Saudi Pro League', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/jpn.1', category: 'Futebol', region: 'Japão', league: 'J1 League', oddsKey: 'soccer_japan_j_league', fdCode: null, priority: 3 },
  { path: 'soccer/kor.1', category: 'Futebol', region: 'Coreia do Sul', league: 'K League 1', oddsKey: 'soccer_korea_kleague1', fdCode: null, priority: 3 },
  { path: 'soccer/aus.1', category: 'Futebol', region: 'Austrália', league: 'A-League', oddsKey: 'soccer_australia_aleague', fdCode: null, priority: 3 },
  { path: 'soccer/chn.1', category: 'Futebol', region: 'China', league: 'Chinese Super League', oddsKey: 'soccer_china_superleague', fdCode: null, priority: 3 },

  // ===================== SOCCER — AMÉRICAS =====================
  { path: 'soccer/usa.1', category: 'Soccer', region: 'EUA / Canadá', league: 'MLS', oddsKey: 'soccer_usa_mls', fdCode: null, priority: 1 },
  { path: 'soccer/usa.nwsl', category: 'Soccer', region: 'EUA', league: 'NWSL (Feminino)', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/usa.open', category: 'Soccer', region: 'EUA', league: 'US Open Cup', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/mex.1', category: 'Soccer', region: 'México', league: 'Liga MX', oddsKey: 'soccer_mexico_ligamx', fdCode: null, priority: 2 },
  { path: 'soccer/bra.1', category: 'Soccer', region: 'Brasil', league: 'Brasileirão Série A', oddsKey: 'soccer_brazil_campeonato', fdCode: 'BSA', priority: 1 },
  { path: 'soccer/bra.2', category: 'Soccer', region: 'Brasil', league: 'Brasileirão Série B', oddsKey: 'soccer_brazil_serie_b', fdCode: null, priority: 3 },
  { path: 'soccer/bra.copa_do_brasil', category: 'Soccer', region: 'Brasil', league: 'Copa do Brasil', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/arg.1', category: 'Soccer', region: 'Argentina', league: 'Liga Profesional Argentina', oddsKey: 'soccer_argentina_primera_division', fdCode: null, priority: 2 },
  { path: 'soccer/arg.copa', category: 'Soccer', region: 'Argentina', league: 'Copa Argentina', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/col.1', category: 'Soccer', region: 'Colômbia', league: 'Liga BetPlay (Colômbia)', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/chi.1', category: 'Soccer', region: 'Chile', league: 'Primera División Chile', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/uru.1', category: 'Soccer', region: 'Uruguai', league: 'Primera División Uruguai', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/ecu.1', category: 'Soccer', region: 'Equador', league: 'LigaPro Equador', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/per.1', category: 'Soccer', region: 'Peru', league: 'Liga 1 Peru', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/par.1', category: 'Soccer', region: 'Paraguai', league: 'Primera División Paraguai', oddsKey: null, fdCode: null, priority: 3 },
  { path: 'soccer/conmebol.libertadores', category: 'Soccer', region: 'América do Sul (CONMEBOL)', league: 'Copa Libertadores', oddsKey: 'soccer_conmebol_copa_libertadores', fdCode: null, priority: 1 },
  { path: 'soccer/conmebol.sudamericana', category: 'Soccer', region: 'América do Sul (CONMEBOL)', league: 'Copa Sul-Americana', oddsKey: 'soccer_conmebol_copa_sudamericana', fdCode: null, priority: 2 },
  { path: 'soccer/concacaf.champions', category: 'Soccer', region: 'América do Norte (CONCACAF)', league: 'CONCACAF Champions Cup', oddsKey: null, fdCode: null, priority: 2 },
  { path: 'soccer/concacaf.leagues.cup', category: 'Soccer', region: 'América do Norte (CONCACAF)', league: 'Leagues Cup', oddsKey: null, fdCode: null, priority: 3 },

  // ===================== TÉNIS — MUNDIAL (TODOS OS TORNEIOS ATP & WTA) =====================
  { path: 'tennis/atp', category: 'Ténis', region: 'Mundial (ATP)', league: 'ATP Tour (Grand Slams, Masters 1000, 500 & 250)', oddsKey: null, fdCode: null, priority: 1 },
  { path: 'tennis/wta', category: 'Ténis', region: 'Mundial (WTA)', league: 'WTA Tour (Grand Slams, WTA 1000, 500 & 250)', oddsKey: null, fdCode: null, priority: 1 }
];

// Presets rápidos para "+ Jogo Real" (Futsal e ligas sem API gratuita aberta)
const MANUAL_LEAGUE_PRESETS = [
  { label: 'Futsal · Portugal — Liga Placard', category: 'Futsal', region: 'Portugal', league: 'Liga Placard' },
  { label: 'Futsal · Portugal — Taça de Portugal', category: 'Futsal', region: 'Portugal', league: 'Taça de Portugal Futsal' },
  { label: 'Futsal · Espanha — 1.ª Divisão (LNFS)', category: 'Futsal', region: 'Espanha', league: '1.ª Divisão LNFS' },
  { label: 'Futsal · Itália — Serie A Futsal', category: 'Futsal', region: 'Itália', league: 'Serie A Futsal' },
  { label: 'Futsal · Brasil — LNF', category: 'Futsal', region: 'Brasil', league: 'Liga Nacional de Futsal (LNF)' },
  { label: 'Futsal · Europa — UEFA Futsal Champions', category: 'Futsal', region: 'Europa (UEFA)', league: 'UEFA Futsal Champions League' },
  { label: 'Futsal · Seleções — Europeu / Mundial', category: 'Futsal', region: 'Mundial / Europa', league: 'Campeonato Internacional Futsal' },
  { label: 'Futebol · Portugal — Liga Portugal 2', category: 'Futebol', region: 'Portugal', league: 'Liga Portugal 2 Meu Super' },
  { label: 'Futebol · Portugal — Liga 3', category: 'Futebol', region: 'Portugal', league: 'Liga 3 Portugal' },
  { label: 'Futebol · Portugal — Taça de Portugal', category: 'Futebol', region: 'Portugal', league: 'Taça de Portugal' }
];

// Feeds RSS reais (grátis, sem chave) para o Bot 3
const RSS_FEEDS = [
  { name: 'BBC Sport Football', url: 'https://feeds.bbci.co.uk/sport/football/rss.xml', lang: 'en', category: 'Futebol' },
  { name: 'BBC Sport Tennis', url: 'https://feeds.bbci.co.uk/sport/tennis/rss.xml', lang: 'en', category: 'Ténis' },
  { name: 'ESPN Soccer', url: 'https://www.espn.com/espn/rss/soccer/news', lang: 'en', category: 'Futebol' },
  { name: 'ESPN Tennis', url: 'https://www.espn.com/espn/rss/tennis/news', lang: 'en', category: 'Ténis' },
  { name: 'Sky Sports Football', url: 'https://www.skysports.com/rss/12040', lang: 'en', category: 'Futebol' },
  { name: 'Maisfutebol (PT)', url: 'https://maisfutebol.iol.pt/rss', lang: 'pt', category: 'Futebol' },
  { name: 'ZeroZero (PT)', url: 'https://www.zerozero.pt/rss/noticias.php', lang: 'pt', category: 'Futebol' },
  { name: 'A Bola (PT)', url: 'https://www.abola.pt/rss/noticias', lang: 'pt', category: 'Futebol' }
];

// Regras de classificação de notícias reais (Bot 3)
const NEWS_RULES = [
  { type: 'direcao', severity: 5, keywords: ['sacked', 'fired', 'demitido', 'despedido', 'crisis', 'crise', 'resigns', 'demissao', 'bankrupt', 'insolvencia', 'salarios em atraso', 'unpaid wages', 'points deduction', 'deducao de pontos', 'protest', 'protesto', 'rescisao'] },
  { type: 'lesao', severity: 4, keywords: ['injured', 'injury', 'lesao', 'lesionado', 'ruled out', 'surgery', 'cirurgia', 'torn acl', 'rotura', 'hamstring', 'sidelined', 'fora de combate', 'baixa confirmada', 'withdraws', 'desiste', 'entorse', 'fratura'] },
  { type: 'castigo', severity: 4, keywords: ['suspended', 'suspension', 'castigado', 'castigo', 'red card', 'banned', 'ban', 'expulso', 'processo disciplinar', 'interditado'] },
  { type: 'duvida', severity: 3, keywords: ['doubt', 'doubtful', 'em duvida', 'fitness test', 'fatigue', 'fadiga', 'rotation', 'rotacao', 'poupar', 'condicionado'] },
  { type: 'positivo', severity: 1, keywords: ['returns', 'regresso', 'recuperado', 'back in training', 'extends contract', 'renova', 'boost', 'reforco', 'disponivel'] }
];

function classifyHeadline(text) {
  const norm = stripAccents(text);
  for (const rule of NEWS_RULES) {
    for (const kw of rule.keywords) {
      if (norm.includes(stripAccents(kw))) {
        return { eventType: rule.type, severity: rule.severity, matchedKeyword: kw };
      }
    }
  }
  return { eventType: 'geral', severity: 2, matchedKeyword: null };
}

module.exports = {
  stripAccents,
  canonicalizeName,
  makeMatchKey,
  teamsMatch,
  ESPN_LEAGUES,
  MANUAL_LEAGUE_PRESETS,
  RSS_FEEDS,
  classifyHeadline
};
