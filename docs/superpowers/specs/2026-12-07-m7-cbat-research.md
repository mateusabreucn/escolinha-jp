# M7 — CBAt rules research: what the product must model

> Written 2026-12-07 for the Tech Lead. Read-only research. Code read from `origin/dev` at `9c0b993`.
> Authority order: the Tech Lead's decision log (Mateus's answers, not in the repo) > this file > the earlier proposal (not in the repo).
> Every claim cites its source. **"Unverified"** marks anything I could not confirm in a primary source.

## 0. Sources used (all fetched 2026-12-07)

| Id | Document | Version / date | URL |
| --- | --- | --- | --- |
| S-N | CBAt "Normas Oficiais" index page (lists every norm with its date) | page as of 2026-12-07 | https://cbat.org.br/atletismo/91/normas-oficiais |
| N12 | **Norma 12** – Categorias Oficiais do Atletismo Brasileiro por Faixa Etária | "Atualizada em 03/05/2026 pelo Conselho de Administração" (index date 07/08/2026) | https://sge.cbat.org.br/_uploads/orgaoAnexo/1j15zMXpBLl03_LZ1_ZpjgeCpwFr2FrPo.pdf |
| N12-old | Norma 12, previous version (superseded; still the top web-search hit) | 07/02/2023 | https://competicoes.cbat.org.br/repositorio/cbat/documentos_oficiais/normas_oficiais/norma12categoriasoficiaisdoatletismobrasileiroporfaixaetaria.pdf |
| N01 | **Norma 01** – Registro e Inscrição de Atletas, Treinadores, Árbitros e Funções de Apoio | 15/04/2026 | https://sge.cbat.org.br/_uploads/orgaoAnexo/17-4ZvXiOpuozZ8jMJC-H8O6vILSBX7lP.pdf |
| N02 | **Norma 02** – Transferências de Atletas | 15/04/2026 | https://sge.cbat.org.br/_uploads/orgaoAnexo/1Z_KY5nD5cMnEPDJkV3pMXKueDcFt7bg1.pdf |
| N06 | **Norma 06** – Homologação de Competições | 29/06/2024 | https://sge.cbat.org.br/_uploads/orgaoAnexo/1i2Z0bH3RERt3HLmB9kgA0GV2suo5n77j.pdf |
| N08 | **Norma 08** – Homologação de Recordes Brasileiros | 15/04/2026 | https://sge.cbat.org.br/_uploads/orgaoAnexo/1KPYRxD_zn5XnbOe4kCGEACLKzbCQTN6T.pdf |
| N14 | **Norma 14** – Cadastro de Entidades de Prática (Clubes) | 03/05/2026 | https://sge.cbat.org.br/_uploads/orgaoAnexo/1u_qnXbG8yKtr9OFRB46SU6thCuYWkccn.pdf |
| RG | **Regras de Competição e Regras Técnicas** (WA rules, official Brazilian version). Cover: "Edição março 2026", running header "Edição 2025". RC = Regras de Competição, RT = Regras Técnicas | March 2026 | index https://cbat.org.br/atletismo/67/regras-oficiais → https://sge.cbat.org.br/_uploads/orgaoAnexo/1uHVpqKcAxbDXkmiDNX2QjD3L5Sa5vXuG.pdf |
| RS | A real CBAt "Resultado Oficial" sheet: Campeonatos Brasileiros Interclubes Sub-18, Aracaju-SE, 11/08/2023 (file name says 2022) | 2023 | https://competicoes.cbat.org.br/repositorio/resultados/2022/resultfinalbrasileirosub18.pdf |
| SGE | CBAt SGE login page (club, athlete and staff accounts) | page as of 2026-12-07 | https://sge.cbat.org.br/site/login |
| ROB | robots.txt of the CBAt site and of SGE | as of 2026-12-07 | https://cbat.org.br/robots.txt , https://sge.cbat.org.br/robots.txt |
| FGDE | Regulamento da Seletiva Goiana Escolar de Atletismo 2026 (school sport federation, not CBAt) | Jan 2026 | https://fgde.cbde.org.br/wp-content/uploads/2026/01/REGULAMENTO-DA-SELETIVA-GOIANA-ESCOLAR-DE-ATLETISMO-2026.pdf |

**Goiás athletics federation (FGAt):** I found no official website, norms or calendar. News items name a
"Federação Goiana de Atletismo", but nothing primary. Everything below about the federation is
CBAt's rule for federations ("federations without their own norms follow CBAt's": N01 Art. 51 §
único, N02 Art. 20 § único, N14 Art. 6 § único). **Whether FGAt has its own norms: unverified.**

---

## 1. Age categories

**Rule (N12 Art. 1º):** the age is the age "no ano da competição" = competition year − birth year,
whatever the birthday. This is exactly `ageInYear()` in `packages/shared/src/athletes/age.ts`.

| Category | Official ages (N12 Art. 1º) | Who may enter such a competition if the regulation allows (N12 §2º) |
| --- | --- | --- |
| Sub-14 | 12 and 13 | 11 to 13 |
| Sub-16 | 14 and 15 | 13 to 15 |
| Sub-18 | 16 and 17 | 15 to 17 |
| Sub-20 | 16, 17, 18 and 19 | — |
| Sub-23 | 16 to 22 | — |
| Adultos | 16 and over | — |
| Masters | 35+, age **on the day** of competition, bands M35/F35 … M100/F100 (run by ABRAM) | — |

Other age rules (N12 2026):
- **Art. 2º:** no official competition for athletes aged **9 or less**; participative events only,
  no individual placing prizes; Kids Athletics recommended. (The 2023 version said "11 or less"; the
  2026 version lowered it to 9.)
- **N01 Art. 3º §2º:** minimum age to register with CBAt is **11 in the registration year**.
- **N12 §4º–§6º (event limits):** Sub-14 and Sub-16: at most **3 individual events**, at least one
  from a different event group (velocidade/barreiras; fundo e marcha; saltos; lançamentos/arremesso),
  or only the combined event; relay allowed (Sub-16 combined + 1 more, relay included). Sub-18:
  combined + 1 more, relay included.
- **N12 §7º–§8º:** 16–17-year-olds in Sub-23/Adult meets cannot do men's shot, hammer, discus,
  decathlon, or runs/walks over 10 km; 18–19 cannot do over 21.1 km.
- **N08 Art. 6º:** Brazilian records exist only for Sub-16 (13–15), Sub-18, Sub-20, Sub-23,
  Adultos. **No Sub-14 records.**

**Compared with the seeded categories** (`apps/api/src/modules/catalogs/catalogs.seed.ts`, tested in
`apps/api/src/db/seed.int.test.ts`):

| Seeded | Range | Matches CBAt? |
| --- | --- | --- |
| Iniciação | ≤ 11 | Not a CBAt category. Fine as the school's own label (10–11: Kids Athletics / Mini-atletismo; 11 may enter Sub-14 competitions if allowed). |
| Sub-14 | 12–13 | Yes |
| Sub-16 | 14–15 | Yes |
| Sub-18 | 16–17 | Yes |
| Sub-20 | 18–19 | Same as the "natural" band; CBAt eligibility is 16–19 |
| Sub-23 | 20–22 | Same as the natural band; CBAt eligibility is 16–22 |
| Adulto | 23+ | Natural band; CBAt eligibility is 16+ |

So the seed is correct as the **athlete's own (natural) category**. The difference that matters for
M7: an athlete can **compete in another category** than their natural one (a 13-year-old Sub-14 in
a Sub-16 meet, a 17-year-old in a Sub-20 meet). Implements and hurdle heights follow the
**competition's category**, not the athlete's. The result must therefore store the category
competed in.

---

## 2. Official events per category and sex (N12 2026, Art. 3º, 5º, 6º, 7º)

Read from the 2026 PDF (multi-column layout; extracted with `pdftotext -layout` and cross-checked
against the hurdle and combined-event tables). Weights: Peso = shot put, Disco = discus, Dardo =
javelin, Martelo = hammer.

### 2.1 Masculino

| Group | Sub-14 | Sub-16 | Sub-18 | Sub-20 | Sub-23 | Adulto |
| --- | --- | --- | --- | --- | --- | --- |
| Corridas rasas | 60, 150, 800, 1.500 m | 75, 250, 1.000, 2.000 m | 100, 200, 400, 800, 1.500, 3.000 m | 100, 200, 400, 800, 1.500, 3.000, 5.000 m | 100, 200, 400, 800, 1.500, 5.000, 10.000 m | same as Sub-23 |
| Barreiras | 80 m | 100 m, 300 m | 110 m, 400 m | 110 m, 400 m | 110 m, 400 m | 110 m, 400 m (Art. 5º also specs a 300 m Adulto) |
| Obstáculos | — ("Não há") | 1.500 m | 2.000 m | 3.000 m | 3.000 m | 3.000 m |
| Marcha atlética | 2.000 m | 5.000 m | 10.000 m | 10.000 m | Meia maratona, Maratona | Meia maratona, Maratona |
| Revezamentos | 5x60 m | 4x75 m | 4x100, 4x400, 4x400 misto, 4x100 misto | same | same | same |
| Saltos | Distância, Altura, Vara | Distância, Altura, Triplo, Vara | Distância, Altura, Triplo, Vara | same | same | same |
| Peso | 3 kg | 4 kg | 5 kg | 6 kg | 7,26 kg | 7,26 kg |
| Disco | 750 g | 1 kg | 1,5 kg | 1,75 kg | 2 kg | 2 kg |
| Dardo | 500 g | 600 g | 700 g | 800 g | 800 g | 800 g |
| Martelo | 3 kg (cable 90 cm) | 4 kg | 5 kg | 6 kg | 7,26 kg | 7,26 kg |
| Combinada | Tetratlo | Hexatlo | Decatlo | Decatlo | Decatlo | Decatlo |

### 2.2 Feminino

| Group | Sub-14 | Sub-16 | Sub-18 | Sub-20 | Sub-23 | Adulto |
| --- | --- | --- | --- | --- | --- | --- |
| Corridas rasas | 60, 150, 800, 1.500 m | 75, 250, 1.000, 2.000 m | 100, 200, 400, 800, 1.500, 3.000 m | 100 … 1.500, 3.000, 5.000 m | 100 … 1.500, 5.000, 10.000 m | same as Sub-23 |
| Barreiras | 60 m | 80 m, 300 m | 100 m, 400 m | 100 m, 400 m | 100 m, 400 m | 100 m, 300 m, 400 m |
| Obstáculos | — | 1.500 m | 2.000 m | 3.000 m | 3.000 m | 3.000 m |
| Marcha atlética | 2.000 m | 3.000 m | 5.000 m | 10.000 m | Meia maratona, Maratona | Meia maratona, Maratona |
| Revezamentos | 5x60 m | 4x75 m | 4x100, 4x400, 4x400 misto, 4x100 misto | same | same | same |
| Saltos | Distância, Altura, Vara | Distância, Triplo, Altura, Vara | Distância, Altura, Triplo, Vara | same | same | same |
| Peso | 3 kg | 3 kg | 3 kg | 4 kg | 4 kg | 4 kg |
| Disco | 750 g | 750 g | 1 kg | 1 kg | 1 kg | 1 kg |
| Dardo | 400 g | 500 g | 500 g | 600 g | 600 g | 600 g |
| Martelo | 2 kg (cable 80 cm) | 3 kg | 3 kg | 4 kg | 4 kg | 4 kg |
| Combinada | Tetratlo | Pentatlo | Heptatlo | Heptatlo | Heptatlo | Heptatlo |

Mixed relays: "dois atletas do naipe masculino e dois do feminino" (N12 footnote *). Sub-14 vaulting
pole note: "O poste do salto com vara pode ser movimentado apenas de 30cm a 80cm."

Short track (pista curta, N12 Art. 3º c): 60, 400, 800, 1.500, 3.000 m; 60 m c/ barreiras; 4x400,
4x400 misto; Distância, Triplo, Altura, Vara; Peso; Heptatlo (M) / Pentatlo (F). Not relevant for
Rio Verde unless they travel to indoor meets.

### 2.3 Hurdles and steeplechase specs (N12 Art. 5º, 6º)

| Sex | Event | Category | Height | Start → 1st | Between | Last → finish |
| --- | --- | --- | --- | --- | --- | --- |
| M | 80 m | Sub-14 | 76,2 cm | 12,00 m | 8,00 m | 12,00 m |
| M | 100 m | Sub-16 | 83,8 cm | 13,00 m | 8,50 m | 10,50 m |
| M | 110 m | Sub-18 | 91,4 cm | 13,72 m | 9,14 m | 14,02 m |
| M | 110 m | Sub-20 | 99,1 cm | 13,72 m | 9,14 m | 14,02 m |
| M | 110 m | Sub-23 / Adulto | 1,067 m | 13,72 m | 9,14 m | 14,02 m |
| M | 300 m | Sub-16 | 76,2 cm | 45,00 m | 35,00 m | 45,00 m |
| M | 300 m | Adulto | 91,4 cm | 50,00 m | 35,00 m | 40,00 m |
| M | 400 m | Sub-18 | 83,8 cm | 45,00 m | 35,00 m | 40,00 m |
| M | 400 m | Sub-20 / Sub-23 / Adulto | 91,4 cm | 45,00 m | 35,00 m | 40,00 m |
| F | 60 m | Sub-14 | 76,2 cm | 12,00 m | 7,50 m | 10,50 m |
| F | 80 m | Sub-16 | 76,2 cm | 12,00 m | 8,00 m | 12,00 m |
| F | 100 m | Sub-18 | 76,2 cm | 13,00 m | 8,50 m | 10,50 m |
| F | 100 m | Sub-20 / Sub-23 / Adulto | 83,8 cm | 13,00 m | 8,50 m | 10,50 m |
| F | 300 m | Sub-16 | 76,2 cm | 45,00 m | 35,00 m | 45,00 m |
| F | 300 m | Adulto | 76,2 cm | 50,00 m | 35,00 m | 40,00 m |
| F | 400 m | Sub-18 … Adulto | 76,2 cm | 45,00 m | 35,00 m | 40,00 m |

Steeplechase barrier (Obstáculos): M Sub-16 1.500 m 76,2 cm; Sub-18 2.000 m 83,8 cm; Sub-20/23/Adulto
3.000 m 91,4 cm. F: 76,2 cm in every category (Sub-16 1.500 m, Sub-18 2.000 m, others 3.000 m).

### 2.4 Combined events, in order (N12 Art. 7º)

| Event | Category / sex | Order |
| --- | --- | --- |
| Tetratlo | Sub-14 F | 60 m c/bar, Peso, Distância, 800 m |
| Tetratlo | Sub-14 M | 80 m c/bar, Peso, Distância, 800 m |
| Pentatlo | Sub-16 F | 80 m c/bar, Altura, Peso, Distância, 800 m |
| Hexatlo | Sub-16 M | 100 m c/bar, Distância, Peso, Altura, Dardo, 1.000 m |
| Heptatlo | Sub-18+ F | 100 m c/bar, Altura, Peso, 200 m, Distância, Dardo, 800 m |
| Decatlo | Sub-18+ M | 100 m, Distância, Peso, Altura, 400 m, 110 m c/bar, Disco, Vara, Dardo, 1.500 m |

Points come from the WA combined-events scoring tables; the same tables apply even when the youth
implements differ (RG, RT 39.11 and its note). CBAt links the tables at
https://cbat.org.br/atletismo/110/tabelas-de-pontuacao (page seen in the site menu; tables not read).

### 2.5 Seed shape (proposal)

One row per **event + spec**, because marks with different implements or hurdle heights are not
comparable and personal records must stay apart. Columns that a seed needs:

```
code            name (pt-BR)                     modality     measurement better  wind  relay combined  sexes  categories (natural use)
run_60          60 m                             Velocidade   time        lower   yes   no    no        M,F    Sub-14
run_75          75 m                             Velocidade   time        lower   ?     no    no        M,F    Sub-16
run_100         100 m                            Velocidade   time        lower   yes   no    no        M,F    Sub-18..Adulto
run_150         150 m                            Velocidade   time        lower   ?     no    no        M,F    Sub-14
run_200         200 m                            Velocidade   time        lower   yes   no    no        M,F    Sub-18..Adulto
run_250 / 400 / 800 / 1000 / 1500 / 2000 / 3000 / 5000 / 10000   (Meio-fundo / Fundo, no wind)
hurdles_60_762  60 m c/ barreiras (76,2 cm)      Barreiras    time        lower   yes   …     F Sub-14
hurdles_80_762  80 m c/ barreiras (76,2 cm)      Barreiras    time        lower   yes   …     M Sub-14, F Sub-16
hurdles_100_838 100 m c/ barreiras (83,8 cm)     Barreiras    …                   yes         M Sub-16, F Sub-20..Adulto
hurdles_100_762 100 m c/ barreiras (76,2 cm)     …                                yes         F Sub-18
hurdles_110_914 / _991 / _1067                    …                                yes         M Sub-18 / Sub-20 / Sub-23+Adulto
hurdles_300_762, hurdles_400_838, hurdles_400_914, hurdles_400_762 (no wind)
steeple_1500_762, steeple_2000_838, steeple_2000_762, steeple_3000_914, steeple_3000_762
walk_2000, walk_3000, walk_5000, walk_10000, walk_half_marathon, walk_marathon (time, Marcha)
relay_5x60, relay_4x75, relay_4x100, relay_4x400, relay_4x400_mixed, relay_4x100_mixed (time, relay)
long_jump, triple_jump (distance, wind) ; high_jump, pole_vault (height, no wind)
shot_3, shot_4, shot_5, shot_6, shot_726 ; discus_075, discus_1, discus_15, discus_175, discus_2
javelin_400, javelin_500, javelin_600, javelin_700, javelin_800 ; hammer_2, hammer_3, hammer_4, hammer_5, hammer_6, hammer_726
tetrathlon_m, tetrathlon_f, pentathlon_f, hexathlon_m, heptathlon_f, decathlon_m (points, higher)
```

`?` = **unverified** whether wind is measured. RT 17.12 lists wind periods only for 50, 60, 100,
200 m and 50/60/100/110 m hurdles; 75 m and 150 m are not listed (and 80 m hurdles is not listed
either, though it is a straight sprint). RT 29.12: wind is measured in Distância and Triplo. A
second table, `category_disciplines (category_id, sex, discipline_id)`, would hold which rows belong
to which category and sex (§2.1–2.2), so the panel can suggest the right list for a competition.

**Non-CBAt competitions use other specs.** The 2026 Goiás school selective "Sub-16" (FGDE, Art. 6º:
born 2009–2011, i.e. ages 15–17 in 2026) uses men's shot 5 kg, javelin 750 g, discus 1,5 kg and
women's shot 3 kg, javelin 500 g, discus 1 kg (FGDE, Regulamento Específico Art. 4º), not the CBAt
Sub-16 specs. The catalogue must let management add variants (it already can: Configurações →
Provas).

---

## 3. What an official result sheet records

### 3.1 The rule (N06 Art. 3º, 2)

Results must be split by sex; each event names its **phase**: "eliminatória ou qualificação,
semifinal ou final" and the date. Per athlete, in this order: **colocação, número de registro na
CBAt, nome, ano de nascimento, equipe, marca**. After the ranked list, mark athletes who did not
confirm, did not finish, were disqualified, had no valid mark, and who qualified, with:

| Code | Meaning (N06) | Also in RG, RC 25.4 |
| --- | --- | --- |
| DNS | "não iniciou" – confirmed and did not compete | "Não iniciou" |
| DNF | "abandonou" | "Não terminou" (runs, walks, combined) |
| DQ | "desclassificado", followed by the WA rule number | "Desqualificado (seguido do número da Regra aplicada)" |
| NM | "não marcou" | "Nenhuma tentativa válida" |
| Q | qualified by place (track) / by standard (field) | same |
| q | qualified by time (track) / by result (field) | same |
| qD | qualified by draw | same; RC 25.4 also has **qR** (by the Referee) and **qJ** (by the Jury of Appeal) |

RC 25.4 adds the attempt symbols: **O** valid vertical-jump attempt, **X** failed, **–** passed,
**r** retired from a field event; walk symbols **>** (bent knee), **~** (loss of contact), **YC**,
**YRC**, **RC** (cards, with the rule number); **L** lane infringement. There is no separate
Portuguese code set: CBAt uses the English abbreviations with Portuguese labels.

### 3.2 What a real CBAt sheet shows (RS, Sub-18 Interclubes 2023)

- Header: competition name, venue ("Pista de atletismo da Vila Olímpica …"), city-UF, date, time,
  "Resultado Oficial – 1ª Etapa", "Categoria: Sub-18".
- Event title: `100 metros - Masculino - Eliminatória` / `Semifinal` / `Semifinal por Tempo` /
  `Final` / `Qualificação` / `- Decatlo` (a combined sub-event). Records block (CR, NR, AR: mark,
  name, club, place, date).
- Per **série** (heat): `1ª Série`, start time, humidity, temperature, **Vento: -1.8m/s**.
- Columns (track): **Col.** (place), **No.** (bib), **CBAt** (registration number), Atleta,
  **Nasc.** (full birth date), **UF**, Clube, **Reac** (reaction time, often empty), **Marca**,
  **Ptos** (combined-event points in a combined sub-event; team points in a final).
- Columns (field): same, Marca with the jump's wind in brackets `5.47 (2.7)`, then Q/q.
  "**Anotações das Tentativas**": per athlete attempts 1–6, each mark or `x` or `-`, and in
  horizontal jumps a second line with the wind of each attempt.
- High jump/pole vault: shared places (three athletes "1" at 1.83).
- Status shown in the Marca column: `NM`, `DNS`, `DNF`, `DQ 16.8` (rule number).
- Mark format on CBAt sheets: dot decimals, `11.46`, `2.21.43` (min.sec.hundredths), `5.47`,
  `18.42`. **No lane column on the result sheet** (lanes are on start lists; start-list format
  not seen: **unverified**).

### 3.3 Mark precision and timing (RG)

- **Fully automatic timing (FAT)**, RT 19.23: track up to 10.000 m read to the next 0,01 s
  (26:17,533 → 26:17,54); over 10.000 m to the next 0,1 s; outside the stadium to the next whole
  second.
- **Manual timing (HT)**, RT 19.10: track to the next 0,1 s (10,11 → 10,2); outside the stadium to
  the next whole second. Three timekeepers, majority or middle time (RT 19.11).
- RT 19.1: three official methods: manual, FAT (photo finish), transponder (only outside the stadium).
- RC 31.14.2 (WA records): races up to 800 m only with FAT. In combined events one timing system per
  event, and manual times use a separate scoring table (RT 39.9). A manual 12,3 and a FAT 12,34 are
  therefore different kinds of marks.
- Horizontal jumps and throws are recorded to the whole **centimetre below** (RT 29.8, RT 32.19);
  vertical jumps in centimetres (RT 26.5).

### 3.4 Wind (RG)

- Read in m/s, rounded **up** to the next 0,1 in the positive direction (+2,03 → +2,1;
  −2,03 → −2,0), RT 17.13.
- Measured for: 50, 60, 100, 200 m and 50/60/100/110 m hurdles (RT 17.12: 5 s for 50/60 m, 10 s for
  100 m and 200 m, 13 s for the 100/110 m hurdles); Distância and Triplo, 5 s per attempt (RT 29.12).
- Record rule: a favouring wind **above 2 m/s** blocks the record (RC 31.14.3 for races, RC 31.17.2
  for jumps); in combined events the **average** of the wind-measured events must not exceed 2 m/s
  (RC 31.18). These are the WA world-record rules; N08 (Brazilian records) requires the federations'
  documents including "papeleta do anemometrista" but does not restate the 2 m/s limit — applying
  it to Brazilian records follows the WA rules CBAt adopts (**not stated in N08 itself**).

### 3.5 Field attempts (RG, RT 25.6)

More than 8 athletes: 3 attempts each, the best 8 get 3 more (6 total). Vertical jumps: up to 3
attempts per height, the series continues until elimination. Sub-14/Sub-16 meets may use
qualification groups and a final when more than 17 athletes enter, at least 12 to the final
(N12 Art. 8º d).

### 3.6 Phases in youth meets (N12 Art. 8º)

Sub-14 and Sub-16: track events over 300 m are "final por tempo"; up to 100 m may have eliminatórias,
semifinal or semifinal por tempo; 100–300 m semifinal or semifinal por tempo; Sub-14 allows two
collective false starts per heat. So **phases the model must name**: Eliminatória, Qualificação
(field), Semifinal, Semifinal por tempo, Final, Final por tempo.

---

## 4. Athlete registration with CBAt (N01, N02, N14, SGE)

| Topic | What the norm says | Source |
| --- | --- | --- |
| Two acts | **Registro** (once in life; permanent CBAt number, whatever the club) and **Inscrição** (the club's link to the athlete, for a fixed term up to **3 years**) | N01 Art. 3º, 7º |
| Who files | The **club**, on the CBAt **SGE** (https://sge.cbat.org.br/site/login) "com o Login e Senha do Clube". Federations attach renewal terms to the athlete's profile | N01 Art. 6º a, Art. 19 § único |
| Minimum age | 11 in the registration year | N01 Art. 3º §2º |
| Eligibility | Brazilian, child of Brazilian, naturalised, or foreigner with permanent visa | N01 Art. 3º §3º |
| Required documents | (a) electronic form on SGE, (b) copy of RG or equivalent, (c) copy of CPF, (d) **proof of SUS registration (Cartão SUS)**, (e) **Termo LGPD**, (f) recent **3x4 photo**, front, no glasses/cap, white background. PDFs named "<documento> <nome do atleta>"; photo as JPEG | N01 Art. 6º |
| Deadline before a meet | Registered and inscribed at least **72 h before** the competition | N01 Art. 13 |
| Inscription granted | Within 72 h of the request | N01 Art. 9º |
| Renewal | New term up to 3 years, signed term attached; accepted from 15 days before expiry; no automatic renewal | N01 Art. 16–19, 17 |
| Transfer | Through the SGE "BID" with a signed transfer term, destination entity, 3x4 photo, fee; **a minor's guardian signs with the athlete**; 30-day stage from the last official competition; no transfer while an inscription is valid | N02 Art. 2º–4º, 6º § único, 16 |
| Clubs | The club (or city-hall team) is registered by the state federation; gets a permanent code and a **sigla** (≤ 15 letters) that appears on CBAt documents; registration valid 3 years; inactive after 3 calendar years without state/national championships | N14 Art. 3º–5º, 7º |
| Athlete login | SGE offers "Criar meu usuário de atleta (1º ACESSO) – para já cadastrados na plataforma"; the lookup field is **CPF**. What an athlete can edit there is behind login: **unverified** | SGE |
| Digital card | "As carteiras … são emitidas automaticamente pelo Sistema da CBAt em forma digital" and downloaded from the profile | N01 Art. 52 |

**Compared with the current profile** (`apps/api/src/db/schema/people.ts`, `athletes.ts`,
document types in `apps/api/src/modules/catalogs/catalogs.seed.ts`):

| CBAt needs | Already stored | Gap |
| --- | --- | --- |
| Full name, birth date, sex | `people.full_name`, `birth_date`, `sex` | — |
| CPF | `people.cpf` (unique, locked after registration) | — |
| RG | `people.rg` (number only) | Issuing body/UF not stored (not required by N01) |
| Photo 3x4 | `people.photo_file_id` | No rule that it is 3x4/white background; fine |
| Address, UF | `people.address_*` | — |
| Cartão SUS | — | **missing**: number (CNS, 15 digits) and/or a document type |
| Termo LGPD (CBAt's) | — | **missing** document type |
| Nationality / eligibility | — | **missing** (N01 Art. 3º §3º); low priority |
| CBAt registration number | `athletes.registration_number` is the **school's internal** number (#001) — not CBAt's | **missing** `cbat_number` |
| Inscription validity (club link) | — | **missing** `cbat_inscription_valid_until` (date) |
| Club | implicit (the foundation) | the foundation's CBAt club **code/sigla** belongs in `foundation_settings`, not per athlete |
| Federation | — | implicit (Goiás); an athlete transferred in keeps an origin, not needed |

---

## 5. Competition identity, levels and machine-readable data

**What identifies a competition (N06 Art. 3º, 1 and 2 a):** name, date(s), **venue (pista)**,
**city/UF**, **category**, list of events by sex, and in results the **organising entity**. N06
Art. 4º–5º give the homologation levels by organiser:

1. Competitions run directly by CBAt (national championships) — results accepted.
2. State championships run by the federation (FGAt) with its own clubs and athletes — accepted.
3. Others (third parties, possibly with federation technical support, interstate ones need CBAt
   authorisation) — homologated only with a CBAt Technical Delegate's report, CBAt-registered
   officials and the Art. 3º format.

N06 Art. 10 and 12: qualifying standards ("índices") only count in competitions listed in the
federations' official calendars, on certified synthetic tracks with electronic timing and wind
gauges. Road races have a separate "permit" (Norma 07; page https://cbat.org.br/corridas-de-rua/permit-cbat
seen in the sitemap, not read). There is **no "permit number" for track meets** in the norms read.

Levels the client named ("regional, Goiás state and national", decisions file) are not formal CBAt
classes; "regional" (e.g. Centro-Oeste) is **unverified** as a CBAt level. School competitions
(CBDE/FGDE, JEB, Jogos da Juventude) are a separate system with their own categories (FGDE).

**Machine-readable data / API — none public.**
- The CBAt site (Next.js) loads its data from a backend called with an `X-API-Key` header
  (`CBAT_API_KEY`, `REST_BASE_URL` in the site's JS bundle): private, not documented.
- Results are published as **PDF** ("RESULTADO PDF" links to `https://sge.cbat.org.br/_uploads/relatorioEvento/<file>`).
- robots.txt: `cbat.org.br` disallows `/api/` (and others); `sge.cbat.org.br` disallows everything
  except `/site/login` and `/` (ROB).
- The privacy/terms page (https://cbat.org.br/termo-privacidade) renders client-side; I could not
  read any clause about automated access. **Terms: unverified.**
- World Athletics publishes results pages for Brazilian championships (e.g.
  https://worldathletics.org/competition/calendar-results/results/7221533, "Brazilian U16
  Championships", seen in search only). WA public API or terms: **unverified**.

**Conclusion:** no scraping (robots.txt forbids the data paths, terms unknown). Results are typed in
by staff/coaches/athletes; the event can link to the official PDF.

---

## 6. Two smaller facts

**(a) Resend free plan** — "daily email quota of 100 emails/day and 3,000 emails/month", resets at
midnight UTC; "All accounts start with a rate limit of 10 requests per second"
(https://resend.com/docs/knowledge-base/account-quotas-and-limits). Pricing page: Free = 3,000
emails/month, "limited to 100 emails per day", 3 domains, 30-day data retention
(https://resend.com/pricing). Pages carry no date. **Impact:** a convocation of all active groups
(athletes + guardians) plus the same-day reminder can exceed 100 in one day. The outbox
(`apps/api/src/modules/email/email.worker.ts`, `email.policy.ts`: 5 attempts, 30 s → 4 min backoff)
has no daily-quota handling: a 429 after the cap would burn the 5 attempts in ~8 minutes and fail.

**(b) Google Calendar**
- "Add event" link: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=…&dates=YYYYMMDDTHHMMSSZ/YYYYMMDDTHHMMSSZ&details=…&location=…&ctz=America/Sao_Paulo`.
  It pre-fills the event form; the user confirms. **Google publishes no official page for these
  parameters**; source is a community spec
  (https://github.com/InteractionDesignFoundation/add-event-to-calendar-docs/blob/master/services/google.md).
  Unverified but widely used. No credentials needed. Attaching an `.ics` file to the email is the
  standard, documented alternative that also works for Apple/Outlook (RFC 5545).
- Subscribed calendar (ICS URL): added "From URL" on a **computer** only — "You can't subscribe to a
  calendar in the Google Calendar app for Android, iPhone, or iPad"; once added it shows in the app
  (https://support.google.com/calendar/answer/37100). The URL must be public (no login): a secret
  token in the URL is the usual protection. **Refresh delay:** not stated on the fetched page;
  third-party pages quote Google as "up to 12 hours" (**unverified**). No credentials needed.
- Sync through the Google Calendar API: OAuth 2.0 with a scope such as
  `calendar.app.created` ("Make secondary Google calendars, and see, create, change, and delete
  events on them") or `calendar.events`
  (https://developers.google.com/workspace/calendar/api/auth). Needs a Google Cloud project, an
  OAuth client (or a service account with the calendar shared to it — **unverified** here), token
  storage, and app verification for a public app. Changes appear immediately, but it is a
  per-user integration (each family authorises) or one foundation-owned calendar shared publicly.

---

## What changes in the M7 design

### A. Disciplines (catalogue)

Exists: `disciplines` (`apps/api/src/db/schema/catalogs.ts`: modality, name, measurement, better,
active), screen `apps/web/src/features/settings/disciplines-screen.tsx`, no disciplines seeded; the
seed (`catalogs.seed.ts`) only fills **empty** catalogs and never edits rows.

1. Seed the N12 list from §2.5 (≈ 70 rows), one row per event + spec, names with the spec in
   pt-BR ("Arremesso do peso 4 kg", "110 m c/ barreiras (99,1 cm)"). Add a stable `code` (like
   `document_types.code`) so the seed is idempotent when management renames.
2. New discipline columns: `code` (unique, nullable for custom rows), `wind_measured` boolean,
   `kind` enum (`individual`, `relay`, `combined`).
3. New table `category_disciplines (category_id, sex, discipline_id)` seeded from §2.1–2.2: "the
   CBAt program of this category". Used to suggest disciplines on convocation/results, never to
   block (school meets use other specs).
4. Modalities: the seeded tree (Corrida → Velocidade, Meio-fundo, Fundo, Barreiras; Campo →
   Saltos, Arremessos) lacks **Marcha atlética, Obstáculos, Revezamentos, Lançamentos, Provas
   combinadas**. Because the seed skips non-empty catalogs, adding them needs an explicit
   insert-by-name step (or put walks under Fundo, steeple under Barreiras, throws under Arremessos
   renamed "Arremessos e lançamentos", relays and combined at the top level).
5. `parseMark` (`packages/shared/src/marks/mark.ts`): accept CBAt's dotted form `2.21.43`
   (m.ss.cc) and `m:ss` without decimals and `h:mm:ss`; `points` as an integer for combined
   events (already in the proposal, M7-D10).

### B. Results

DBML `competition_results` (`docs/database/schema.dbml` v0.8; not created) and proposal M7-D11
("one result per participation and discipline", "heats … wind, DNF codes" out of scope) **must
change**: Mateus wants "os mesmos dados da cbat" (decision 10).

`competition_results` (one row per athlete × discipline × **phase**):

| Column | Type | Note |
| --- | --- | --- |
| participation_id, discipline_id | FK | as before |
| category_id | FK categories, nullable | category **competed in** (§1) |
| phase | enum `heat` (Eliminatória), `qualification` (Qualificação), `semifinal`, `semifinal_by_time`, `final`, `final_by_time`, `single` (prova única / combined sub-event) | N06, N12 Art. 8º |
| heat_number | smallint null | "1ª Série" |
| lane | smallint null | not on CBAt result sheets; optional |
| bib | varchar(10) null | "No." |
| position | smallint null | "Col." (overall or in the heat; ties allowed) |
| mark_text, mark_value | as before | normalized ms / mm / points |
| status | enum `ok`, `dns`, `dnf`, `dq`, `nm` | RC 25.4; labels "Não iniciou", "Não terminou", "Desqualificado", "Sem marca válida" |
| dq_rule | varchar(20) null | "DQ 16.8" |
| qualification | enum `Q`, `q`, `qR`, `qJ`, `qD` null | |
| wind_mps | numeric(3,1) null | required only when `wind_measured`; per heat on track, per best attempt in jumps |
| timing | enum `fat`, `manual` null | "Eletrônica" / "Manual" |
| reaction_ms | int null | optional, "Reac" |
| attempts | jsonb null | `[{ mark, wind, result: valid/fail/pass }]` for field events |
| points | int null | combined total, or the sub-event points |
| recorded_by, created_at, updated_at | | |

Unique (participation, discipline, phase, heat_number). CHECKs: status `ok` ⇒ mark present;
status ≠ `ok` ⇒ mark null; `dq_rule` only with `dq`.

- **Medal:** derive (final/final por tempo/single, status ok, position 1–3) instead of a stored
  `medal` column; keep an override only if Mateus wants medals for non-final placings.
- **Relays:** one row per runner with the team's mark and position (the team = convoked athletes
  of the same participation discipline). Add `relay_leg` smallint null if needed.
- **Combined events:** store the total points on the combined discipline row; sub-event marks are
  optional rows with `phase = single` and `points`.
- **Personal records (M7-D12):** best `mark_value` with `status = ok`, excluding marks whose wind
  is above +2,0 m/s in wind events (shown as "vento acima do permitido"), and keeping manual times
  apart from FAT (or excluding manual for sprints). Wind-missing marks in wind events count but are
  flagged "sem medição de vento".
- **Athlete-entered results** (decision 9): same table, a `source` column (`staff`, `athlete`)
  and a flag "conferido" set by staff, so a self-reported mark never silently becomes a record
  — see question 2.
- Optional: warn (not block) when a convocation breaks N12 §4º–§6º (more than 3 individual
  events in Sub-14/Sub-16).

### C. Events (competition identity)

DBML `events` has title, type, dates, `location_text`. Add for `external_competition`:
`organizer_kind` enum (`cbat`, `state_federation`, `school_sport`, `other`), `organizer_name`,
`level` enum (`municipal`, `regional`, `state`, `national`, `international`) — see question 3 —,
`venue_name` (pista), `city`, `state` (UF), the competition's categories (`event_categories`
join), `regulation_url` and `results_url` (official PDF). No permit field (none exists for track).
No import or scraping (§5).

### D. Athlete CBAt fields (decision "dados que ele mesmo pode preencher na cbat")

Add to `athletes` (`apps/api/src/db/schema/athletes.ts`):
- `cbat_number` int null unique — "Nº de registro CBAt" (shown on result sheets, column "CBAt").
- `cbat_inscription_valid_until` date null — "Inscrição válida até"; the convocation checklist can
  warn when it ends before the event or within 72 h of it (N01 Art. 13).
- `sus_card_number` varchar(15) null — "Cartão SUS (CNS)"; health/sensitive tier like `blood_type`.
- `nationality` enum null (optional, N01 Art. 3º §3º).

Add to `foundation_settings`: `cbat_club_code`, `cbat_club_acronym` (≤ 15).
Add document types (seed by `code`, requirement `competition`): `sus_card` ("Cartão SUS"),
`cbat_lgpd_term` ("Termo LGPD da CBAt"). The 3x4 photo already exists (`people.photo_file_id`).
Never store SGE logins or passwords. Who edits: athlete (adult) / guardian (minor) and staff;
`cbat_number` locked after staff confirm it (like `cpf`).

### E. Email and calendar

- Count Resend quota: a convocation fan-out + day reminder must fit 100/day. The outbox should
  treat a 429 "daily quota" as "retry after midnight UTC" instead of failing after 5 tries, and
  the panel should show how many emails a convocation will send.
- "Adicionar ao Google Agenda": the template link in the email, plus an `.ics` attachment for other
  calendars. A subscribable foundation calendar (ICS feed with a secret token per user, refreshed by
  Google in up to ~12 h, unverified) is cheap and needs no Google credentials; API sync is not
  worth it for M7.

---

## Questions for the product owner

1. **A escolinha (ou a fundação) já é um clube cadastrado na CBAt pela Federação Goiana, com
   código e sigla no SGE?**
   - (a) Sim: guardamos o código e a sigla nas Configurações e o número CBAt de cada atleta.
     **(recomendado)**
   - (b) Não, os atletas competem por outro clube: guardamos no perfil "Clube na CBAt" por atleta.
   - (c) Ainda não sabemos: deixamos só o número CBAt do atleta, sem dados do clube.

2. **Quando o próprio atleta lança um resultado no perfil, ele vale como recorde pessoal na hora?**
   - (a) Aparece no perfil como "informado pelo atleta" e só entra nos recordes depois que a gestão
     ou um treinador confere. **(recomendado)**
   - (b) Vale na hora, igual ao lançado pela equipe.
   - (c) O atleta só pode lançar resultados de competições que a escolinha não cadastrou.

3. **Quais níveis de competição vocês querem ver no evento?**
   - (a) Municipal, regional, estadual, nacional, internacional, e à parte "escolar" (jogos
     escolares, FGDE/CBDE). **(recomendado)**
   - (b) Só estadual, regional e nacional, como você citou.
   - (c) Sem nível: só o organizador (CBAt, Federação Goiana, escolar, outro).

4. **Por "dados que ele mesmo pode preencher na CBAt", você quer dizer quais?** As normas pedem
   ao clube: RG, CPF, Cartão SUS, Termo LGPD e foto 3x4; e o atleta tem um número CBAt e uma
   inscrição com validade.
   - (a) Número CBAt, validade da inscrição e número do Cartão SUS no perfil; Cartão SUS e Termo
     LGPD como documentos. **(recomendado)**
   - (b) Só o número CBAt.
   - (c) Outros dados que ele vê no SGE (diga quais).

5. **Recordes pessoais com vento acima de +2,0 m/s ou com cronometragem manual contam?**
   - (a) Aparecem nos resultados, mas o recorde pessoal usa só marcas válidas pela regra (vento até
     +2,0 m/s; tempos manuais em lista separada). **(recomendado: é a regra da CBAt/WA)**
   - (b) Contam todas as marcas.

---

## Not verified

- Goiás federation norms, calendar, site and registration process.
- Whether wind is measured in 75 m, 150 m and 80 m hurdles (not in RT 17.12).
- What the athlete can edit in their own SGE account (behind login).
- CBAt site terms of use on automated access; World Athletics API or terms.
- Google Calendar URL-subscription refresh delay ("up to 12 h" only from third parties); official
  documentation of the `action=TEMPLATE` parameters; service-account access to Calendar.
- That the 2 m/s wind limit is restated for Brazilian (not world) records.
- Start-list format (lane column).
