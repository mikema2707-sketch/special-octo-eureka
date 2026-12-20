# ApexStats v4.3 — Todas as APIs Gratuitas + GitHub Pages & Actions (PC Desligado)

Aplicação estatística multi-desporto (**Futebol, Soccer, Futsal e Ténis**) com motor de **3 Bots**, **9 APIs desportivas gratuitas** (6 funcionam logo sem qualquer chave!) e publicação automática no **GitHub Pages** para abrir no telemóvel e PC mesmo com o computador desligado.

## APIs Integradas (9 ao todo)
**Ativas imediatamente SEM chave:**
1. **ESPN Public Scoreboard** — 88 ligas/taças reais (Futebol, Soccer, ATP, WTA) com Smart Skip
2. **ClubElo (`api.clubelo.com`)** — Elo real diário dos clubes europeus (cache 24h)
3. **OpenLigaDB (`api.openligadb.de`)** — Tabelas reais Bundesliga e 2. Bundesliga (cache 24h)
4. **Open Tennis Data (GitHub ATP & WTA)** — Elo real por piso (Terra Batida, Relva, Piso Rápido) e forma real (cache 7d)
5. **TheSportsDB Free API** — Eventos complementares com chave pública `3`
6. **8 Feeds RSS PT/EN** — BBC Sport, ESPN, Sky Sports, Maisfutebol, ZeroZero e A Bola (cache 3h + ETag)

**Opcionais gratuitas (basta pôr no `.env` local ou em *Settings › Secrets* no GitHub):**
7. **API-Sports / API-Football** (`API_SPORTS_KEY`, 100 pedidos/dia grátis — cobertura mundial)
8. **football-data.org v4** (`FOOTBALL_DATA_API_KEY` — classificações oficiais europeias)
9. **The Odds API v4** (`ODDS_API_KEY`, 500 pedidos/mês grátis — odds reais na janela quente de 48h)

## Usar no PC (Local)
Faz duplo clique em **`INICIAR_APEXSTATS.bat`** (ou `npm start` no VS Code) e abre `http://localhost:3000`.

## Colocar Online Grátis no GitHub Pages (Telemóvel + PC Desligado)
1. Cria um repositório **público** no GitHub (ex.: `apexstats`) e carrega todos os ficheiros desta pasta.
2. Vai a **Settings › Pages** → em *Source* escolhe **GitHub Actions**.
3. Vai a **Settings › Actions › General** → em *Workflow permissions* ativa **Read and write permissions** e grava.
4. Vai ao separador **Actions** → escolhe **ApexStats v4.3 — Sync APIs & Deploy GitHub Pages** → clica **Run workflow**.
5. Em 1–2 minutos a app fica online em `https://<teu-user>.github.io/apexstats/` (instala no Android/iPhone via *Adicionar ao ecrã inicial*) e atualiza-se sozinha a cada 6 horas!
