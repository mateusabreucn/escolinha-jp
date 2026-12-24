---
name: ui-language-ptbr
description: Use when writing any text a user sees (panel, site, emails): Brazilian Portuguese copy, tone, glossary, and date, number, CPF and phone formats.
---

# UI language: Brazilian Portuguese

Code is English. **Everything a person using the system reads is Brazilian Portuguese.**

## What counts as user-facing

Labels, buttons, headings, placeholders, helper text, validation and error messages, empty and
loading states, toasts, confirmation dialogs, `aria-label`, `alt`, `title`, page titles and meta
descriptions, the PWA manifest, email subjects and bodies, exported file names and CSV headers.

Not user-facing, so English: identifiers, enum values, route handler names, logs, API `summary`
text, comments, tests' descriptions, commits and docs.

## Enums: English values, Portuguese labels

The API and database use English values (`pending`, `in_review`, `approved`). The UI maps each to a
label in one place per enum, typed so a new value can't be forgotten:

```ts
export const enrollmentStatusLabels: Record<EnrollmentStatus, string> = {
  pending: 'Pendente',
  in_review: 'Em análise',
  approved: 'Aprovada',
  rejected: 'Recusada',
};
```

Never show a raw enum value, and never put Portuguese in an enum value or identifier. URL paths in
the panel and site are the exception: they are pt-BR (`/atletas`, `/entrar`).

## Tone

- Address the user as **"você"**. Short, direct, friendly. The users are parents, teenagers and
  coaches, many on a phone; write for someone with little time.
- Plain words over technical ones: "Não foi possível salvar. Tente novamente.", not "Erro 500".
- Buttons are verbs in the infinitive: "Salvar", "Enviar", "Cancelar", "Tentar novamente".
- Sentence case everywhere: "Dados do atleta", not "Dados Do Atleta". No final period on labels,
  buttons and headings; full sentences end with one.
- Errors say what happened and what to do next. Never blame the user, never show codes or stack
  traces.
- Destructive confirmations name the thing: "Remover Maria do grupo Sub-14?"
- Gender: prefer neutral wording ("Responsável", "Atleta", "Boas-vindas") over "o/a" pairs. Where a
  role noun needs gender, use "Treinador(a)".
- Use real accents and punctuation (ç, ã, é, "…"). Never ASCII substitutes.

## Formats

| Thing             | Format                                 | Example          |
| ----------------- | -------------------------------------- | ---------------- |
| Date              | `dd/MM/yyyy`                           | 16/11/2026       |
| Date with weekday | `Intl.DateTimeFormat('pt-BR', …)`      | seg., 16 de nov. |
| Race day (site)   | `formatDayMonth` in `apps/site`        | 5 de abril       |
| Time              | 24 h, `HH:mm`                          | 19:30            |
| Timezone          | Always `America/Sao_Paulo` for display |                  |
| Number            | `Intl.NumberFormat('pt-BR')`           | 1.234,5          |
| Percentage        | Space-free, comma decimal              | 87,5%            |
| CPF               | `000.000.000-00` (store digits only)   | 123.456.789-09   |
| Phone             | `(00) 00000-0000` (store digits only)  | (64) 99999-0000  |
| CEP               | `00000-000`                            | 75901-000        |
| Race time         | `m:ss,cc` or `ss,cc`                   | 1:02,35 · 12,48  |
| Distance / height | metres, comma decimal                  | 5,42 m           |

Format with `Intl` and the `pt-BR` locale; don't hand-build date or number strings. Format on
display only: the API sends ISO dates and plain numbers.

## Glossary

Use one term per concept, everywhere.

| Concept (code)             | UI term                               | Notes                                      |
| -------------------------- | ------------------------------------- | ------------------------------------------ |
| athlete                    | Atleta                                |                                            |
| guardian                   | Responsável                           | Never "pai/mãe" as the generic term        |
| coach                      | Treinador(a)                          |                                            |
| management                 | Gestão                                | Role label                                 |
| admin                      | Administrador(a)                      |                                            |
| enrollment                 | Inscrição                             | The public form and its queue              |
| group                      | Grupo                                 | Never "Turma"                              |
| training                   | Treino                                |                                            |
| training assignment        | Treino agendado                       | _(provisional)_                            |
| attendance / roll call     | Presença / Chamada                    | "Fazer chamada" for the action             |
| present / absent / excused | Presente / Falta / Falta justificada  |                                            |
| justification              | Justificativa                         |                                            |
| feedback                   | Feedback                              | Common in pt-BR sport use _(provisional)_  |
| event                      | Evento                                |                                            |
| competition                | Competição                            |                                            |
| convocation                | Convocação                            |                                            |
| travel authorization       | Autorização de viagem                 |                                            |
| personal record            | Recorde pessoal                       |                                            |
| category                   | Categoria                             | CBAt age categories (Sub-14, Sub-16…)      |
| technical level            | Nível técnico                         |                                            |
| modality / discipline      | Modalidade / Prova                    |                                            |
| document                   | Documento                             | "Pasta digital" for the athlete's folder   |
| document type              | Tipo de documento                     | Catalog of documents the foundation asks   |
| location                   | Local                                 | Where a training or event happens          |
| protocol                   | Protocolo                             | `INS-2026-0043`, shown after an enrollment |
| guardian relationship      | Parentesco                            | Mãe, Pai, Responsável legal…               |
| emergency contact          | Contato de emergência                 |                                            |
| consent                    | Consentimento                         | "Uso de imagem" and "Tratamento dos dados" |
| review (last form step)    | Revisão                               | With "Alterar" back to each step           |
| socioeconomic data         | Dados socioeconômicos                 |                                            |
| feed / post                | Mural / Publicação                    | _(provisional)_                            |
| post types                 | Aviso / Notícia / Conquista / Enquete | _(provisional)_                            |
| post flags                 | Fixado / Importante / Público         | _(provisional)_                            |
| post actions               | Curtir / Comentar / Votar             | _(provisional)_                            |
| poll                       | Enquete                               |                                            |
| theme                      | Tema                                  | "Usar tema claro" / "Usar tema escuro"     |
| text size                  | Tamanho do texto                      | Never "zoom"                               |
| full screen                | Tela cheia                            |                                            |
| inventory / uniform loan   | Estoque / Empréstimo de uniforme      |                                            |
| inventory item / variant   | Item / Variação / Tamanho             | _(provisional)_                            |
| stock movement kinds       | Entrada / Saída / Devolução / Ajuste  | _(provisional)_                            |
| loan actions               | Empréstimo / Devolver / Perdido       | _(provisional)_                            |
| low stock / min quantity   | Estoque baixo / Quantidade mínima     | _(provisional)_                            |
| settings                   | Configurações                         |                                            |
| status (of a record)       | Situação                              | Users, enrollments, athletes: "Situação"   |
| audit report               | Relatório de auditoria                |                                            |
| log in / log out           | Entrar / Sair                         | "Sair do sistema" in the account menu      |
| password                   | Senha                                 | "Esqueci minha senha"                      |
| home                       | Início                                |                                            |
| family week with events    | Agenda                                | Replaces the "Treinos" tab _(provisional)_ |
| event access               | Evento aberto / Evento exclusivo      | Badges drop "Evento" _(provisional)_       |
| RSVP yes / no / pending    | Vou / Não vou / Sem resposta          | _(provisional)_                            |
| join an open event         | Participar                            | _(provisional)_                            |
| social (event type)        | Confraternização                      | _(provisional)_                            |
| counts for attendance      | Conta na frequência                   | _(provisional)_                            |
| checklist ready / late     | Pronto / Atrasada                     | Competition checklist _(provisional)_      |
| personal mark              | Marca pessoal                         | _(provisional)_                            |
| fastest speed              | Velocidade mais rápida                | _(provisional)_                            |
| competition result         | Resultado                             | Of one phase of a discipline               |
| phase / heat / lane        | Fase / Série / Raia                   | Result sheet _(provisional)_               |
| position / bib             | Colocação / Número de peito           | Result sheet _(provisional)_               |
| attempt                    | Tentativa                             | Field events                               |
| chat of one athlete        | Conversa                              | "Conversas" for the list _(provisional)_   |

Terms marked _(provisional)_ are not confirmed by the client. Keep each in a single label map or
constant so it can change in one place. When you need a term that isn't here, pick the plainest
word, add it to this table in the same PR, and mark it provisional.

## Checklist

- [ ] No English or raw enum value visible anywhere, including errors, empty states and `aria-label`s
- [ ] Glossary terms used consistently
- [ ] Dates, numbers, CPF and phone in the formats above
- [ ] `<html lang="pt-BR">` kept; tests query by the pt-BR text
