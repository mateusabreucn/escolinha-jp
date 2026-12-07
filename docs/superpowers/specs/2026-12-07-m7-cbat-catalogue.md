# M7 — CBAt catalogue: seed data

> **Date:** 2026-12-07 · **Used by:** `2026-12-07-m7-calendar-and-competitions-design.md` (M7-D15,
> M7-D21, M7-D25, M7-D26, M7-D30) and issue M7-8 (seed).
> **Source of the facts:** `2026-12-07-m7-cbat-research.md` (fetched 2026-12-07), which cites the primary
> documents below. Nothing here was re-fetched for this file.
> **Status:** seed data. The extra record distances and the code names are the author's calls; the
> appendix is a **draft** the client must have reviewed before use.

## 0. Sources

| Id | Document | URL |
| --- | --- | --- |
| N12 | CBAt Norma 12 – Categorias Oficiais por Faixa Etária, updated 03/05/2026 | https://sge.cbat.org.br/_uploads/orgaoAnexo/1j15zMXpBLl03_LZ1_ZpjgeCpwFr2FrPo.pdf |
| N01 | CBAt Norma 01 – Registro e Inscrição de Atletas, 15/04/2026 | https://sge.cbat.org.br/_uploads/orgaoAnexo/17-4ZvXiOpuozZ8jMJC-H8O6vILSBX7lP.pdf |
| RG | Regras de Competição e Regras Técnicas (WA, Brazilian edition, March 2026) | https://sge.cbat.org.br/_uploads/orgaoAnexo/1uHVpqKcAxbDXkmiDNX2QjD3L5Sa5vXuG.pdf |
| ECA | Lei 8.069/1990 (Estatuto da Criança e do Adolescente), art. 83, as amended by Lei 13.812/2019 | https://www.planalto.gov.br/ccivil_03/leis/l8069.htm (not fetched for this file: **unverified here**) |

## 1. Categories (N12 Art. 1º)

Age = competition year − birth year (`ageInYear()` already implements it). Codes are added to the
existing seeded rows by name (M7 schema S1).

| Code | Seeded name | Seeded range | CBAt eligibility | Programme |
| --- | --- | --- | --- | --- |
| `initiation` | Iniciação | ≤ 11 | not a CBAt category; no official competition at 9 or less (N12 Art. 2º) | none |
| `u14` | Sub-14 | 12–13 | 11–13 if the regulation allows | §4 |
| `u16` | Sub-16 | 14–15 | 13–15 if allowed | §4 |
| `u18` | Sub-18 | 16–17 | 15–17 if allowed | §4 |
| `u20` | Sub-20 | 18–19 | 16–19 | §4 |
| `u23` | Sub-23 | 20–22 | 16–22 | §4 |
| `adult` | Adulto | 23+ | 16+ | §4 |

Masters (35+, ABRAM) are not seeded. Event limits (N12 §4º–§6º): Sub-14 and Sub-16 at most 3
individual events (warning only, M7-D9).

## 2. Sex

Existing enum `sex` (`female`, `male`); labels "Feminino", "Masculino". Programme rows use it.
Mixed relays (`relay_4x400_mixed`, `relay_4x100_mixed`) appear under both sexes.

## 3. Modalities and disciplines

### 3.1 Modalities (seed by `code`; existing rows get their code from the S1 backfill)

| Code | Name | Parent | Status |
| --- | --- | --- | --- |
| `running` | Corrida | — | exists |
| `sprints` | Velocidade | Corrida | exists |
| `middle_distance` | Meio-fundo | Corrida | exists |
| `long_distance` | Fundo | Corrida | exists |
| `hurdles` | Barreiras | Corrida | exists |
| `steeplechase` | Obstáculos | Corrida | new |
| `race_walk` | Marcha atlética | Corrida | new |
| `relays` | Revezamentos | Corrida | new |
| `road` | Corrida de rua | Corrida | new |
| `field` | Campo | — | exists |
| `jumps` | Saltos | Campo | exists |
| `throws` | Arremessos | Campo | exists (shot put) |
| `launches` | Lançamentos | Campo | new (discus, javelin, hammer) |
| `combined` | Provas combinadas | — | new |

If a parent was renamed or deleted, the seed attaches the new child to the parent found by code,
or creates the parent with its code.

### 3.2 Official disciplines (N12 Art. 3º, 5º, 6º, 7º; `official = true`)

Measurement: `time` → better `lower`; `distance`, `height`, `points` → better `higher`.
`distance_m` is set only for flat runs (speed card, M7-D25). Wind per RG RT 17.12 (50, 60, 100,
200 m; 50/60/100/110 m hurdles) and RT 29.12 (long and triple jump). "?" = not listed in RT 17.12,
seeded as `false`, **unverified**.

**Flat runs** (kind `individual`, measurement `time`)

| Code | Name | Modality | distance_m | Wind |
| --- | --- | --- | --- | --- |
| `run_60` | 60 m | sprints | 60 | yes |
| `run_75` | 75 m | sprints | 75 | no ? |
| `run_100` | 100 m | sprints | 100 | yes |
| `run_150` | 150 m | sprints | 150 | no ? |
| `run_200` | 200 m | sprints | 200 | yes |
| `run_250` | 250 m | sprints | 250 | no |
| `run_400` | 400 m | sprints | 400 | no |
| `run_800` | 800 m | middle_distance | 800 | no |
| `run_1000` | 1.000 m | middle_distance | 1000 | no |
| `run_1500` | 1.500 m | middle_distance | 1500 | no |
| `run_2000` | 2.000 m | middle_distance | 2000 | no |
| `run_3000` | 3.000 m | long_distance | 3000 | no |
| `run_5000` | 5.000 m | long_distance | 5000 | no |
| `run_10000` | 10.000 m | long_distance | 10000 | no |

**Hurdles** (modality `hurdles`, `time`, no `distance_m`; spec in the name; spacing from N12 Art. 5º)

| Code | Name | Wind | Start → 1st / between / last → finish | Used by |
| --- | --- | --- | --- | --- |
| `hurdles_60_762` | 60 m c/ barreiras (76,2 cm) | yes | 12,00 / 7,50 / 10,50 m | F Sub-14 |
| `hurdles_80_762` | 80 m c/ barreiras (76,2 cm) | no ? | 12,00 / 8,00 / 12,00 m | M Sub-14, F Sub-16 |
| `hurdles_100_762` | 100 m c/ barreiras (76,2 cm) | yes | 13,00 / 8,50 / 10,50 m | F Sub-18 |
| `hurdles_100_838` | 100 m c/ barreiras (83,8 cm) | yes | M Sub-16: 13,00 / 8,50 / 10,50 m; F Sub-20+: same | M Sub-16, F Sub-20, Sub-23, Adulto |
| `hurdles_110_914` | 110 m c/ barreiras (91,4 cm) | yes | 13,72 / 9,14 / 14,02 m | M Sub-18 |
| `hurdles_110_991` | 110 m c/ barreiras (99,1 cm) | yes | 13,72 / 9,14 / 14,02 m | M Sub-20 |
| `hurdles_110_1067` | 110 m c/ barreiras (106,7 cm) | yes | 13,72 / 9,14 / 14,02 m | M Sub-23, Adulto |
| `hurdles_300_762` | 300 m c/ barreiras (76,2 cm) | no | Sub-16: 45 / 35 / 45 m; F Adulto: 50 / 35 / 40 m | M and F Sub-16, F Adulto |
| `hurdles_300_914` | 300 m c/ barreiras (91,4 cm) | no | 50 / 35 / 40 m | M Adulto |
| `hurdles_400_762` | 400 m c/ barreiras (76,2 cm) | no | 45 / 35 / 40 m | F Sub-18 to Adulto |
| `hurdles_400_838` | 400 m c/ barreiras (83,8 cm) | no | 45 / 35 / 40 m | M Sub-18 |
| `hurdles_400_914` | 400 m c/ barreiras (91,4 cm) | no | 45 / 35 / 40 m | M Sub-20, Sub-23, Adulto |

Note: the 300 m Sub-16 and the 300 m F Adulto share the 76,2 cm height but differ in spacing; marks
are close enough to share one discipline (author's call; management may split them).

**Steeplechase** (modality `steeplechase`, `time`; N12 Art. 6º)

| Code | Name | Used by |
| --- | --- | --- |
| `steeple_1500_762` | 1.500 m c/ obstáculos (76,2 cm) | M and F Sub-16 |
| `steeple_2000_762` | 2.000 m c/ obstáculos (76,2 cm) | F Sub-18 |
| `steeple_2000_838` | 2.000 m c/ obstáculos (83,8 cm) | M Sub-18 |
| `steeple_3000_762` | 3.000 m c/ obstáculos (76,2 cm) | F Sub-20, Sub-23, Adulto |
| `steeple_3000_914` | 3.000 m c/ obstáculos (91,4 cm) | M Sub-20, Sub-23, Adulto |

**Race walk** (modality `race_walk`, `time`)

| Code | Name | Used by |
| --- | --- | --- |
| `walk_2000` | Marcha atlética 2.000 m | M and F Sub-14 |
| `walk_3000` | Marcha atlética 3.000 m | F Sub-16 |
| `walk_5000` | Marcha atlética 5.000 m | M Sub-16, F Sub-18 |
| `walk_10000` | Marcha atlética 10.000 m | M Sub-18, M and F Sub-20 |
| `walk_half_marathon` | Marcha atlética – meia maratona | M and F Sub-23, Adulto |
| `walk_marathon` | Marcha atlética – maratona | M and F Sub-23, Adulto |

**Relays** (modality `relays`, kind `relay`, `time`; never in records, M7-D23)

| Code | Name | Used by |
| --- | --- | --- |
| `relay_5x60` | Revezamento 5x60 m | Sub-14 |
| `relay_4x75` | Revezamento 4x75 m | Sub-16 |
| `relay_4x100` | Revezamento 4x100 m | Sub-18 to Adulto |
| `relay_4x400` | Revezamento 4x400 m | Sub-18 to Adulto |
| `relay_4x100_mixed` | Revezamento 4x100 m misto | Sub-18 to Adulto (2 M + 2 F) |
| `relay_4x400_mixed` | Revezamento 4x400 m misto | Sub-18 to Adulto (2 M + 2 F) |

**Jumps** (modality `jumps`)

| Code | Name | Measurement | Wind |
| --- | --- | --- | --- |
| `long_jump` | Salto em distância | distance | yes |
| `triple_jump` | Salto triplo | distance | yes |
| `high_jump` | Salto em altura | height | no |
| `pole_vault` | Salto com vara | height | no |

Triple jump is not in the Sub-14 programme (N12). Sub-14 pole vault note: the standards move only
from 30 cm to 80 cm.

**Throws** (`distance`, higher; shot under `throws`, the others under `launches`)

| Code | Name | Used by |
| --- | --- | --- |
| `shot_3000` | Arremesso do peso 3 kg | M Sub-14; F Sub-14, Sub-16, Sub-18 |
| `shot_4000` | Arremesso do peso 4 kg | M Sub-16; F Sub-20, Sub-23, Adulto |
| `shot_5000` | Arremesso do peso 5 kg | M Sub-18 |
| `shot_6000` | Arremesso do peso 6 kg | M Sub-20 |
| `shot_7260` | Arremesso do peso 7,26 kg | M Sub-23, Adulto |
| `discus_0750` | Lançamento do disco 750 g | M Sub-14; F Sub-14, Sub-16 |
| `discus_1000` | Lançamento do disco 1 kg | M Sub-16; F Sub-18 to Adulto |
| `discus_1500` | Lançamento do disco 1,5 kg | M Sub-18 |
| `discus_1750` | Lançamento do disco 1,75 kg | M Sub-20 |
| `discus_2000` | Lançamento do disco 2 kg | M Sub-23, Adulto |
| `javelin_400` | Lançamento do dardo 400 g | F Sub-14 |
| `javelin_500` | Lançamento do dardo 500 g | M Sub-14; F Sub-16, Sub-18 |
| `javelin_600` | Lançamento do dardo 600 g | M Sub-16; F Sub-20, Sub-23, Adulto |
| `javelin_700` | Lançamento do dardo 700 g | M Sub-18 |
| `javelin_800` | Lançamento do dardo 800 g | M Sub-20, Sub-23, Adulto |
| `hammer_2000` | Lançamento do martelo 2 kg | F Sub-14 (cable 80 cm) |
| `hammer_3000` | Lançamento do martelo 3 kg | M Sub-14 (cable 90 cm); F Sub-16, Sub-18 |
| `hammer_4000` | Lançamento do martelo 4 kg | M Sub-16; F Sub-20, Sub-23, Adulto |
| `hammer_5000` | Lançamento do martelo 5 kg | M Sub-18 |
| `hammer_6000` | Lançamento do martelo 6 kg | M Sub-20 |
| `hammer_7260` | Lançamento do martelo 7,26 kg | M Sub-23, Adulto |

**Combined events** (modality `combined`, kind `combined`, `points`, higher; N12 Art. 7º; scored
with the WA tables, RG RT 39)

| Code | Name | Used by | Order |
| --- | --- | --- | --- |
| `tetrathlon_f` | Tetratlo feminino | F Sub-14 | 60 m c/bar, peso, distância, 800 m |
| `tetrathlon_m` | Tetratlo masculino | M Sub-14 | 80 m c/bar, peso, distância, 800 m |
| `pentathlon_f` | Pentatlo feminino | F Sub-16 | 80 m c/bar, altura, peso, distância, 800 m |
| `hexathlon_m` | Hexatlo masculino | M Sub-16 | 100 m c/bar, distância, peso, altura, dardo, 1.000 m |
| `heptathlon_f` | Heptatlo | F Sub-18 to Adulto | 100 m c/bar, altura, peso, 200 m, distância, dardo, 800 m |
| `decathlon_m` | Decatlo | M Sub-18 to Adulto | 100 m, distância, peso, altura, 400 m, 110 m c/bar, disco, vara, dardo, 1.500 m |

### 3.3 Extra record distances (`official = false`; author's call, from Mateus's examples)

Mateus named "velocidade mais rápida, 1km, 3km, 5km, 100m, 400m". 1 km, 3 km and 5 km are the
official `run_1000`, `run_3000`, `run_5000` (one discipline per distance, M7-D26); `suggestDisciplines`
matches "1km", "1 km", "1000", "1.000" to them. Common training and road distances with no
official row are added so training marks have somewhere to go:

| Code | Name | Modality | distance_m | Wind |
| --- | --- | --- | --- | --- |
| `run_30` | 30 m | sprints | 30 | no |
| `run_40` | 40 m | sprints | 40 | no |
| `run_50` | 50 m | sprints | 50 | yes |
| `run_300` | 300 m | sprints | 300 | no |
| `run_600` | 600 m | middle_distance | 600 | no |
| `road_half_marathon` | Meia maratona (21,1 km) | road | 21097 | no |
| `road_marathon` | Maratona (42,195 km) | road | 42195 | no |

All `kind = individual`, `time`, `lower`. They have no programme rows. "Velocidade mais rápida" is a
computed card, not a discipline (M7-D25).

### 3.4 Default highlights (M7-D26)

`run_100`, `run_400`, `run_1000`, `run_3000`, `run_5000`, shown after the speed card while the
athlete has chosen none.

## 4. Category programme (`category_disciplines`, N12 Art. 3º)

| Category | Masculino | Feminino |
| --- | --- | --- |
| Sub-14 | run_60, run_150, run_800, run_1500, hurdles_80_762, walk_2000, relay_5x60, long_jump, high_jump, pole_vault, shot_3000, discus_0750, javelin_500, hammer_3000, tetrathlon_m | run_60, run_150, run_800, run_1500, hurdles_60_762, walk_2000, relay_5x60, long_jump, high_jump, pole_vault, shot_3000, discus_0750, javelin_400, hammer_2000, tetrathlon_f |
| Sub-16 | run_75, run_250, run_1000, run_2000, hurdles_100_838, hurdles_300_762, steeple_1500_762, walk_5000, relay_4x75, long_jump, triple_jump, high_jump, pole_vault, shot_4000, discus_1000, javelin_600, hammer_4000, hexathlon_m | run_75, run_250, run_1000, run_2000, hurdles_80_762, hurdles_300_762, steeple_1500_762, walk_3000, relay_4x75, long_jump, triple_jump, high_jump, pole_vault, shot_3000, discus_0750, javelin_500, hammer_3000, pentathlon_f |
| Sub-18 | run_100, run_200, run_400, run_800, run_1500, run_3000, hurdles_110_914, hurdles_400_838, steeple_2000_838, walk_10000, relay_4x100, relay_4x400, relay_4x100_mixed, relay_4x400_mixed, long_jump, triple_jump, high_jump, pole_vault, shot_5000, discus_1500, javelin_700, hammer_5000, decathlon_m | run_100, run_200, run_400, run_800, run_1500, run_3000, hurdles_100_762, hurdles_400_762, steeple_2000_762, walk_5000, relays (4), jumps (4), shot_3000, discus_1000, javelin_500, hammer_3000, heptathlon_f |
| Sub-20 | run_100, run_200, run_400, run_800, run_1500, run_3000, run_5000, hurdles_110_991, hurdles_400_914, steeple_3000_914, walk_10000, relays (4), jumps (4), shot_6000, discus_1750, javelin_800, hammer_6000, decathlon_m | same runs, hurdles_100_838, hurdles_400_762, steeple_3000_762, walk_10000, relays (4), jumps (4), shot_4000, discus_1000, javelin_600, hammer_4000, heptathlon_f |
| Sub-23 | run_100, run_200, run_400, run_800, run_1500, run_5000, run_10000, hurdles_110_1067, hurdles_400_914, steeple_3000_914, walk_half_marathon, walk_marathon, relays (4), jumps (4), shot_7260, discus_2000, javelin_800, hammer_7260, decathlon_m | same runs, hurdles_100_838, hurdles_400_762, steeple_3000_762, walk_half_marathon, walk_marathon, relays (4), jumps (4), shot_4000, discus_1000, javelin_600, hammer_4000, heptathlon_f |
| Adulto | as Sub-23 + hurdles_300_914 | as Sub-23 + hurdles_300_762 |

"relays (4)" = relay_4x100, relay_4x400, relay_4x100_mixed, relay_4x400_mixed. "jumps (4)" =
long_jump, triple_jump, high_jump, pole_vault. Short-track (indoor) programmes are not seeded.

Non-CBAt meets use other specs (for example the 2026 Goiás school selective uses men's shot 5 kg,
javelin 750 g, discus 1,5 kg for its "Sub-16"; research §2.5): management adds those rows in
Configurações → Provas; the programme never blocks.

## 5. Document types added (M7-D30, N01 Art. 6º)

| Code | Name | Requirement | Minors only | Validity |
| --- | --- | --- | --- | --- |
| `cpf_copy` | CPF do atleta | competition | no | none |
| `sus_card` | Cartão SUS | competition | no | none |
| `cbat_lgpd_term` | Termo LGPD da CBAt | competition | no | none |

The identity document and the 3x4 photo already exist. N01 also requires registration at least
72 h before a competition (Art. 13), used as a checklist warning.

---

## Appendix — DRAFT travel authorization term for minors

> **DRAFT. NOT FOR USE.** Written by the development team as a starting point (Mateus, 2026-12-07:
> no template from the client yet; "draft one, replaceable later"). The client **must** have it
> reviewed (ideally by a lawyer) before management uploads it in Configurações → Competições.
> Legal points to check, **unverified here**: ECA art. 83 (as changed by Lei 13.812/2019) requires a
> judicial authorization for a child or adolescent **under 16** to travel outside the county of
> residence without the parents or guardian, unless accompanied by an adult **expressly authorized**
> by them; CNJ Resolução 295/2019 regulates that authorization (a private document normally needs
> the signature notarized, "firma reconhecida"). Adolescents of 16 and 17 are outside art. 83 for
> domestic travel. International travel follows other rules and is not covered by this draft.

---

**TERMO DE AUTORIZAÇÃO DE VIAGEM DE ATLETA MENOR DE IDADE**

**Fundação / Escolinha JP de Atletismo — Rio Verde (GO)**

Eu, ____________________________________________ (nome completo do pai, da mãe ou do responsável
legal), CPF nº ___.___.___-__, RG nº ______________, órgão emissor ______, residente em
_______________________________________________, telefone (__) _____-______, na qualidade de
( ) mãe ( ) pai ( ) responsável legal,

**AUTORIZO** o(a) atleta ____________________________________________, nascido(a) em ___/___/______,
CPF nº ___.___.___-__, RG nº ______________, a viajar para participar do seguinte evento:

- **Evento:** ____________________________________________
- **Local e cidade/UF:** ____________________________________________
- **Data de saída:** ___/___/______, às ____h____, de ____________________________
- **Data de retorno prevista:** ___/___/______, às ____h____
- **Meio de transporte:** ( ) ônibus/van da instituição ( ) veículo particular ( ) avião ( ) outro: __________

acompanhado(a) pelo(s) seguinte(s) responsável(is) da equipe, maior(es) de idade, que ficam
expressamente autorizados a acompanhá-lo(a) durante todo o deslocamento e a estadia:

1. Nome: __________________________________ CPF: ___.___.___-__ Função: __________________
2. Nome: __________________________________ CPF: ___.___.___-__ Função: __________________

**Declaro ainda que:**

1. Estou ciente da programação, do local de hospedagem informado pela equipe e das regras de
   conduta da delegação, e as expliquei ao(à) atleta.
2. Autorizo os responsáveis acima a buscar atendimento médico, hospitalar e odontológico de urgência
   para o(a) atleta, caso necessário, e me comprometo a ser avisado(a) imediatamente.
3. Informações de saúde importantes (alergias, medicamentos em uso, restrições):
   ____________________________________________________________________________
4. Contato de emergência durante a viagem: ______________________________ telefone (__) _____-______.
5. Esta autorização vale somente para o evento e as datas acima.

____________________________, ___ de ______________ de ______.

______________________________________________
Assinatura do pai, da mãe ou do responsável legal

*(Para atleta com menos de 16 anos viajando sem os pais: assinatura com firma reconhecida em
cartório, conforme orientação jurídica a confirmar.)*

---

*Campos que o sistema não preenche: o modelo é um PDF para imprimir ou preencher; o responsável
envia a foto ou o PDF do termo assinado em "Minha área → Agenda → Enviar autorização assinada".*
