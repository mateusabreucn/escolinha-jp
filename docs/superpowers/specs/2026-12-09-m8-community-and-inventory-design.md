# M8 — Community & Inventory (milestone spec)

> **Status:** approved by Mateus on 2026-12-09 · **Date:** 2026-12-09 · **Window:** from Wed 12-09 (the
> Linear target date stays as planned; Mateus, 2026-12-07: "quero entregar tudo, independente do
> prazo")
> **Parent:** `2026-11-12-escolinha-jp-system-design.md` (§3.2 roles, §3.3 tiers, §4.8 feed, §4.9
> inventory and uniforms, §4.10 public site, §4.11 settings, §4.12 out of scope, §12 D22)
> **Builds on:** M3 (audit helper, outbox not used here), M4 (files and uploads, athlete
> `image_consent`, "Minha área", catalogs framework), M5 (groups, coach scope M5-D1, comments with
> edit and delete M5-D12/D23, badges M5-D22), M7 (events and the notices badge pattern)
> **Data model:** `docs/database/schema.dbml` v0.9 → v0.10 (two schema PRs, §8)
> **Execution:** an orchestrator session runs the issues below with subagents. This spec doubles
> as the plan: §8 gives the order and the interfaces each task produces. No separate plan.

**How attribution reads in this file.** "(system spec)" marks what the approved system spec already
says. "(author's call)" marks what this spec decides on its own; the approval of the spec covers
it, and §12 lists the ones Mateus most likely wants to look at, each with its default. Nothing here
was asked of Mateus in rounds, because he asked for the whole milestone to be specified at once
(2026-12-09).

## 1. Goal

**At the end of M8** two things work end to end, on a phone, with the same quality bar as M5–M7.

**Community (the "Mural").** Management and coaches publish posts of four kinds (notice, news,
achievement, poll) to everyone, to a role, to groups or to individual athletes. Each person sees,
in one screen, only what was aimed at them; a guardian sees what was aimed at the linked athletes.
Management pins up to three posts and marks others as important, and important posts show on the
home screen. Everyone who can read a post likes it and comments on it; authors edit and delete
their own comments, management and admin moderate any. Polls collect one vote set per user until
their closing date. Text is limited Markdown, rendered without ever putting raw HTML on the page.
Posts can carry up to six images. Management can mark a post as public for the site (M9); image rights
are covered by the enrollment contract, so the system asks for no authorization per post and does
not tag people in photos (Mateus, 2026-12-09). The Mural lists posts newest first under period
headings (Fixados, Hoje, Esta semana, Este mês, Mais antigos), marks what is new since the
person's last visit, and ends with "Você já viu tudo"; a badge on "Mural" counts what is new.
No email and no push are sent.

**Inventory.** Management keeps items with size variants and their quantity. A quantity changes
only through an append-only stock movement, in a transaction, and never goes below zero, even with
two people working at once. Each variant has a minimum, and a low-stock list shows what to buy.
Uniforms are lent, never given: a delivery is an "out" movement plus a loan on an athlete, a return
is a "return" movement, and a loss is recorded without moving stock. Management sees every open
loan; the athlete and the guardians see the athlete's own loans.

**Why now:** the Mural replaces the group chat the coaches use today for notices and polls (the
foundation wants a place that is theirs and has no stranger in it), and uniforms and equipment are
the only thing the foundation lends and loses track of.

**Provisional model.** Like M5–M7, what the client has not seen stays `[PROVISIONAL]`: the Mural
and the loan flow change after the client uses them, and the changes become M10 issues.

## 2. Scope

**In M8 (the whole system-spec scope):**

- Posts: create, edit, delete, pin, important, targets, list, detail; Markdown subset; images;
  public flag (management only); likes; comments with moderation; polls; the new
  badge; highlights on the home screen.
- Inventory: categories (a catalog), items, variants, movements, low-stock list, uniform loans
  with partial returns and losses, the family view of loans.
- Permissions, audit, pt-BR labels, the system spec amendments, E2E for both halves.

**Not in M8 (written down so nobody builds it by accident):**

- The public site rendering of posts, the public bucket copy of images, the public posts route and
  the on-demand revalidation (M9). M8 delivers the flag, the Markdown parser and the
  image rules that M9 reuses.
- Per-post image authorization, tagging athletes in photos and any check of `image_consent`
  against a post (Mateus, 2026-12-09: the enrollment contract has a clause on image use, and posts
  are for the feed and general sharing).
- Email, push or WhatsApp for posts, comments, polls or low stock (system spec §4.12; the chat and
  push are a refinement after delivery).
- Read receipts and per-post views (system spec D22). The badge uses one "seen until" mark per user
  (M8-D12), which never says who read what.
- Draft posts, scheduled posts, post search, reactions other than "like", likes on comments,
  comment replies and mentions, PDF or video attachments, editing history shown to readers.
- Prices, purchase orders, suppliers, barcodes, item photos, several warehouses, a CSV export of the
  stock, loan due dates and automatic reminders (the client has not decided a return deadline;
  system spec §11).
- Opening stock data load (M10 data load).

**Anti-goals (the milestone review checks each one):**

- A person seeing a post that was not aimed at them, in any route: list, detail, image, comments,
  likes, poll, results, badge count, home highlights. A guardian seeing a post aimed at an athlete
  they are not linked to. Someone outside the audience learning that a hidden post exists (404, not
  403).
- A coach publishing to "everyone", to a role, to a group they do not coach, to an athlete outside
  their scope, pinning, or publishing publicly.
- A public poll, a public post aimed at less than everyone, or anyone but management and admin
  making a post public.
- Raw HTML, a `javascript:` link, an image or a script reaching the page through Markdown.
- A deleted comment keeping its text anywhere but the audit log, or an edit or a deletion without
  an audit row holding the previous text.
- A second vote set from one user, a vote after the poll closed, poll options changed after the
  first vote, or a family seeing who voted for what.
- A stock quantity below zero, changed without a movement, a movement edited or deleted, two
  concurrent "out" movements overselling the last unit, or a quantity that does not equal the sum
  of its movements.
- A loan without its movement, a loan on an inactive athlete, a return larger than what is out,
  or a loan of an item that is not loanable.
- A coach or a family member reading inventory data, or a family member reading another athlete's
  loans.
- An email sent by any M8 feature.

## 3. Decisions

### 3.1 Posts and audience

| # | Decision |
|---|---|
| M8-D1 | **Post fields** (system spec §4.8; author's call on the limits). Type `notice` ("Aviso"), `news` ("Notícia"), `achievement` ("Conquista") or `poll` ("Enquete"); title 1–120; body up to 5000 characters in limited Markdown (M8-D5), optional for a poll and required for the others; "Importante" flag; optional "Fixado" (M8-D4); optional "Público" (M8-D7); "Comentários abertos" (default on). The type never changes after creation. A post is published when created (`created_at` is its publication time): no draft and no scheduling. Soft-deleted posts (`deleted_at`) vanish from every read. |
| M8-D2 | **Targets** (system spec §4.8). A post has one or more targets: `everyone`; `role` (`coach`, `athlete` or `guardian`); `group` (a group id); `athlete` (an athlete id). `everyone` is the only target when present. The audience of a post is the union of its targets. |
| M8-D3 | **Who publishes and where** (author's call). Management and admin: any type, any target, pin, public. A coach: any type, only to groups they coach today (`group_coaches`, current) and to athletes they coach today (M5-D1, `coachedAthleteIds`), may mark "Importante" for their own posts, never pins or publishes publicly (403 `target_not_allowed`, `pin_not_allowed`, `public_not_allowed`). Athletes and guardians never publish. |
| M8-D4 | **Edit, delete, pin.** The author edits and deletes their own post; management and admin edit and delete any. Editing may change title, body, flags, targets and images (a coach stays inside M8-D3), sets `edited_at`, and shows "editado" on the post. Delete is soft and audited. Pinning is management and admin only, at most **3 pinned posts at once** (409 `too_many_pinned`); a pinned post sorts first, newest pin first, then the rest by publication time, newest first. |
| M8-D5 | **Limited Markdown, sanitized by construction** (system spec §4.8). One parser in `packages/shared/src/markdown` turns the text into a small tree: paragraphs, line breaks, `**bold**`, `*italic*`, links `[text](https://…)` and bare `https://` URLs, bullet lists (`- `) and numbered lists (`1. `). Everything else is plain text: HTML tags show as text, headings, images, tables and code are not syntax. Only `http:` and `https:` links are links; they open with `rel="noopener noreferrer"` in a new tab. The panel (and later the site, M9) renders the tree as React elements; no `dangerouslySetInnerHTML` anywhere. The tree, not the HTML, is what the tests pin down (XSS vectors: `<script>`, `<img onerror>`, `javascript:`, `data:`, nested brackets, 5000-character lines). |
| M8-D6 | **Images** (author's call on the limits). Up to **6 images** per post, JPEG, PNG or WebP by content, 5 MB each (the athlete-photo rule), new file kind `post_image`, stored in the private bucket like every other file, re-encoded without metadata (DEV-357). They are served only through `GET /posts/:id/images/:fileId` to someone who reaches the post (404 otherwise); a deleted post serves nothing. Each image has an optional caption (≤ 200), used as its `alt` (default "Imagem do post"). Removing an image from a post unlinks it; the file object stays like any unreferenced upload. Images are shown in the order of `position`. |
| M8-D7 | **Public posts, with no per-post image authorization** (Mateus, 2026-12-09: the enrollment contract has a clause on image use, so the system does not ask for an authorization per post, does not tag people in photos and does not check `athletes.image_consent` against a post; this replaces the confirmation and the consent guard of the first draft and of system spec §4.8). Only management and admin set `is_public`, only on `notice`, `news` or `achievement` posts whose only target is `everyone` (400 `public_requires_everyone`, `public_poll_not_allowed`; a coach gets 403 `public_not_allowed`). The panel shows a short notice when it is switched on ("Este post ficará visível para qualquer pessoa na internet"), with no stored confirmation. Turning a post private again, editing it or deleting it works as for any post. M8 builds no public route; M9 reads `is_public = true and deleted_at is null` and copies the images to the public bucket. |
| M8-D8 | **One audience rule.** `postReaches(actor, post)` in `packages/shared` and its SQL twin in the posts repository are the only audience code; every read (list, detail, images, comments, likes, votes, counts, highlights) goes through it. Rules, in order: the post is not deleted; management and admin reach every post; the author reaches their own post; otherwise a target matches: `everyone` matches any signed-in user; `role coach` matches a user with the `coach` role, `role athlete` a user who is an athlete, `role guardian` a user linked to at least one athlete; `group` matches an athlete who is a current member of the group today, a guardian linked to such an athlete, and a coach who coaches the group today; `athlete` matches that athlete, their linked guardians and a coach who coaches them today (M5-D1). Athletes whose status is `inactive` and deleted people never count as members, athletes or links. A table test pins every combination of target × actor; the SQL twin has the same table as an integration test. |
| M8-D9 | **Likes.** One like per user per post. `PUT /posts/:id/like` and `DELETE /posts/:id/like` are idempotent. The post carries `likeCount` and `liked`; nobody can list who liked. Anyone who reaches the post likes it, authors included. |
| M8-D10 | **Comments and moderation** (system spec §4.8; same family of rules as M5-D12 and M5-D23, without the "staff replied" lock). Plain text 1–2000, anyone who reaches the post and the post's comments are open. Oldest first with the author's name (`{ userId, name }`). The author edits (`edited_at`, shown as "editado") and deletes their own comment at any time; management and admin delete any comment but edit only their own (403 `comment_not_author`). A deleted comment stays in the thread with `deletedAt` and no body (blanked in the row) and cannot be edited or deleted again (409 `comment_deleted`). Every edit and every deletion writes `post_comment.update` / `post_comment.delete` in the same transaction with the previous text. Management, admin and the post's author may close the comments of a post (`commentsOpen`); a new comment then answers 409 `comments_closed`, and existing comments stay readable. Comments on a deleted post answer 404. Public readers (M9) never see comments. A comment's author is shown by the person's name, as in M5. |
| M8-D11 | **Polls.** Type `poll`: 2–10 options (label 1–100, order kept), `pollMultiple` (single or multiple choice), optional `pollClosesAt` (in the future when set). `PUT /posts/:id/vote { optionIds }` replaces the caller's vote set: one option when single, 1–10 when multiple; `DELETE` withdraws it; both only while the poll is open (409 `poll_closed`). Who votes: someone who reaches the post and is a coach, an athlete or a guardian (a user who only holds management or admin reads results and cannot vote: 403 `vote_not_allowed`). One vote set **per user**, so an athlete and their guardian each vote. The options and the single/multiple flag are locked after the first vote (409 `poll_options_locked`); the closing date can still change. The author, management and admin may close a poll now (`POST /posts/:id/close`). Results: option counts show to staff and the author always, to a voter after they voted, and to everyone who reaches the post after the poll closes; before that a non-voter sees no counts. Voter names per option show only to management, admin and the post's author; a family never sees names. A vote survives the voter leaving the audience. |
| M8-D12 | **What is "new", without read receipts** (system spec D22; Mateus, 2026-12-09: the feed in order of posting, with marks for the week and the month and an end mark). One row per user, `feed_reads.seen_at`: the last time the person opened the Mural. A post is **new** when the person reaches it, did not write it and it was created after `seen_at`; a user with no row counts the posts of the last 14 days. `GET /posts` returns `seenAt` (the value from before this visit, null if never) so the panel can mark "Novo" on those posts; the panel then calls `POST /posts/seen` (sets `seen_at` to now), so the marks stay during the visit and are gone at the next one. `GET /posts/unread-count` gives the number for the "Mural" badge (the pattern of M5-D22 and M7-D12). Nothing records which post a person opened. |
| M8-D13 | **Home highlights and the Mural layout.** `GET /posts/highlights` returns up to 3 posts the caller reaches that are pinned or marked important and were published in the last 30 days (pinned first), shown on "Início" as "Avisos em destaque". The Mural list is newest first (pinned posts on top under "Fixados") and the panel writes period headings from each post's publication time in Rio Verde: "Hoje", "Esta semana", "Este mês", "Mais antigos"; "Novo" marks the new posts (M8-D12), and when the last page is loaded the list ends with "Você já viu tudo". A family with no staff role keeps its current redirect rule (M7-D12), and the highlights show on the Mural for them. |
| M8-D14 | **No notifications beyond the badge.** No email (Resend's daily cap, M5-D22), no push. New comments do not notify the post's author in M8. |
| M8-D15 | **Audit.** `post.create`, `post.update`, `post.delete`, `post.pin`, `post.unpin`, `post.publish_public`, `post.unpublish_public`, `post.close_comments`, `post.open_comments`, `post.close_poll`, `post_comment.update`, `post_comment.delete`, with title and changed fields (never the body of a post; the previous comment text only for comments, as the system spec asks). Likes, votes, comment creation and the seen mark are not audited. |

### 3.2 Inventory and uniforms

| # | Decision |
|---|---|
| M8-D16 | **Items, variants, categories** (system spec §4.9; author's call). An item: name 1–120 (unique among active items of a category), a category from the `inventory_categories` catalog, optional description ≤ 500, `loanable` (default false; true for uniforms: it leaves only through a loan), active. Each item has at least one variant: `label` 1–40 (unique within the item; "P", "M", "10 anos", "Único"), `quantity` ≥ 0, `min_quantity` ≥ 0 (default 0), active. **The minimum lives on the variant**, not on the item (author's call, amends system spec §4.9: a total minimum would hide an empty size). Creating a variant with an opening quantity writes an `in` movement with reason `initial_count`. Items and variants in use are deactivated, never deleted; one with no movement can be deleted (409 `has_movements`). Deactivated variants take no new movement or loan (409 `variant_inactive`), except returning an existing loan (`POST /loans/:id/return`), because the uniform comes back physically. |
| M8-D17 | **Stock movements** (system spec §4.9). Table `stock_movements`, append-only by a database trigger (as `audit_logs`): `variant_id`, `kind` (`in`, `out`, `return`, `adjustment`), `reason`, signed `delta` (≠ 0; positive for `in` and `return`, negative for `out`, either for `adjustment`), `quantity_after`, `note` ≤ 200, `loan_id` (null unless the movement came from a loan), `created_by`, `created_at`. Reasons by kind: `in`: `purchase`, `donation`, `initial_count`, `other`; `out`: `used` (non-loanable items only), `damaged`, `lost`, `other`, and `delivery` (only from a loan); `return`: `loan_return` (only from a loan); `adjustment`: `correction`, with a note. A manual `delivery` or `loan_return` answers 409 `loan_route_only`; `used` on a loanable item 409 `reason_not_allowed`. **How a quantity changes:** one statement `update inventory_variants set quantity = quantity + :delta where id = :id and quantity + :delta >= 0 returning quantity`; zero rows means 409 `insufficient_stock` and nothing is written; the movement is inserted in the same transaction with the returned `quantity_after`. A database `CHECK (quantity >= 0)` is the last guard. Nothing edits or deletes a movement: a mistake is corrected with an opposite `adjustment`. For every variant, the sum of its `delta` equals its `quantity` (a test asserts it after every flow). Movements are their own ledger and are not duplicated in `audit_logs`; item and variant changes are audited (M8-D21). |
| M8-D18 | **Uniform loans** (system spec §4.9; author's call on partial returns). Table `uniform_loans`: `athlete_id`, `variant_id` (of a loanable item), `quantity` 1–20, `returned_quantity`, `lost_quantity` (CHECK `returned + lost ≤ quantity`), `note` ≤ 200, `lent_by`, `lent_at` (now; staff may backdate to a past day), `closed_at` (set when `returned + lost = quantity`). **Deliver:** `POST /loans` in one transaction writes the `out` / `delivery` movement (M8-D17 rules, 409 `insufficient_stock`) and the loan; the athlete must be `active` or `on_leave` (409 `athlete_inactive`) and the variant active. **Return:** `POST /loans/:id/return { quantity }` writes an `in` … `return` / `loan_return` movement and raises `returned_quantity`; more than what is still out answers 409 `loan_over_return`. **Lost:** `POST /loans/:id/lost { quantity, note }` raises `lost_quantity`, moves no stock (the unit already left) and audits `loan.lost`. A closed loan accepts nothing (409 `loan_closed`). No due date, no automatic reminder (the client has not decided; system spec §11). An athlete who becomes inactive or whose person is deleted keeps their loans visible to staff, with a "atleta inativo" flag. |
| M8-D19 | **Low stock** (system spec §4.9). A variant is low when it is active, `min_quantity > 0` and `quantity < min_quantity`. `GET /inventory/low-stock` lists them with the deficit, largest deficit first. The count shows as a badge on "Estoque" for management and admin and as a card on "Início" for them. |
| M8-D20 | **Who sees inventory** (system spec §4.9). Management and admin only, for items, variants, movements, loans and low stock. Coaches get 403 on every inventory route and see no "Estoque" entry. The athlete and the linked guardians read the athlete's own loans (`GET /athletes/:id/loans`) and nothing else about inventory. |
| M8-D21 | **Audit.** `inventory_item.create`, `.update`, `.deactivate`, `.reactivate`, `.delete`; `inventory_variant.create`, `.update`, `.deactivate`, `.reactivate`, `.delete`; `loan.create`, `loan.return`, `loan.lost` (with the movement id); `inventory_category.*` as the other catalogs. A movement itself is the ledger row (M8-D17). |
| M8-D22 | **Inventory categories** (system spec §4.11). A catalog like the others of M4 (list, create, rename, deactivate, reactivate; management and admin), reached from Configurações → "Categorias de estoque". Seeded: Uniformes, Material de treino, Material de prova, Outros. An item cannot use an inactive category; a category in use is deactivated, never deleted. |

### 3.3 Other

| # | Decision |
|---|---|
| M8-D23 | **Amendments to earlier specs** are listed in §7; the system spec gets the same edits in M8-0. |
| M8-D24 | **Pagination.** The Mural list uses a cursor (page size 20); comments load 50 at a time, oldest first, with a "carregar mais" cursor; inventory lists have a page size of 50 with the filters of §4.2. |
| M8-D25 | **Rate of writing.** Comment, like and vote routes are plain authenticated routes; abuse handling beyond the 2000-character cap and moderation is not built (a family-sized audience, about 150 athletes). |

## 4. Users, screens and permissions

### 4.1 Permission matrix (policies in `packages/shared/src/permissions/policies/`)

"Staff" = management and admin. "Reaches" = `postReaches` (M8-D8). "Family" = the athlete (self) and
linked guardians. Admin holds every action.

| Action | Management / admin | Coach | Athlete / guardian |
| --- | --- | --- | --- |
| `posts.list`, `posts.read`, `posts.highlights`, `posts.unreadCount`, `posts.markSeen` | every post | posts it reaches | posts it reaches |
| `posts.create` | any type, any target | any type; own groups and own athletes only (M8-D3) | no |
| `posts.update`, `posts.delete` | any post | own posts, inside M8-D3 | no |
| `posts.pin` | yes (max 3) | no | no |
| `posts.makePublic` | yes | no | no |
| `posts.closeComments`, `posts.closePoll` | any post | own posts | no |
| `postImages.upload`, `.remove` | any post | own posts | no |
| `postImages.read` | every post | posts it reaches | posts it reaches |
| `postLikes.set` | yes (reaches all) | reaches | reaches |
| `postComments.read` | every post | reaches | reaches |
| `postComments.create` | yes | reaches, comments open | reaches, comments open |
| `postComments.update` | own comment | own comment | own comment |
| `postComments.delete` | any comment | own comment | own comment |
| `pollVotes.cast` | no (reads results) unless also coach, athlete or guardian | reaches, poll open | reaches, poll open |
| `pollVotes.readResults` | always | when it authored the post, or voted, or the poll closed | when it voted or the poll closed |
| `pollVotes.readVoters` (names per option) | yes | its own posts only | **never** |
| `inventoryCategories.*`, `inventoryItems.*`, `inventoryVariants.*` | yes | **never** | **never** |
| `stockMovements.record`, `.list` | yes | **never** | **never** |
| `loans.create`, `.return`, `.markLost`, `.list` | yes | **never** | **never** |
| `athleteLoans.read` | yes | **never** | own / linked athlete |
| `inventory.lowStock` | yes | **never** | **never** |

Denied-access tests (every protected route): a coach on every inventory route and on the staff-only
post actions; a family member on every write; a user outside the audience on every post route
(404, database unchanged); a guardian of athlete A on a post aimed at athlete B; a family member on
`pollVotes.readVoters`; another family's athlete on `athleteLoans.read`.

### 4.2 Screens (pt-BR, 360 px first, 44 px targets, cards on mobile and tables from `sm`)

- **`/mural`** (everyone; nav "Mural", icon `Megaphone`, badge of new posts): type filter, pinned
  posts first under "Fixados", then period headings (M8-D13), a "Novo" mark on new posts, the end
  line "Você já viu tudo", "Importante" mark, cards with type badge, title, author name
  and time, the first lines of the text, the first image as a thumbnail, "N curtidas · N
  comentários", an open-poll mark. "Novo post" for management and coaches. Opening the screen calls
  `POST /posts/seen`. Empty state: "Nenhum aviso por enquanto."
- **`/mural/novo`** and **`/mural/:id/editar`** (management, coaches within M8-D3): type picker;
  title; Markdown text with a short help ("Use **negrito**, *itálico*, listas com - e links com
  https://") and a live preview built from the same tree; images (up to 6, captions); targets
  ("Todos", "Treinadores", "Atletas", "Responsáveis", groups, athletes; a coach sees only their
  groups and athletes); "Importante"; for management "Fixar no topo" and "Publicar no site"
  (with the notice of M8-D7); for a poll
  the options editor, "Permitir mais de uma resposta" and "Encerrar em" (date and time).
- **`/mural/:id`**: the post (Markdown rendered from the tree, images with captions), likes,
  comments (oldest first, "editado", "Comentário removido", edit and delete on own, "Remover" for
  management), "Fechar comentários" and "Excluir post" where allowed, the poll block (options with
  radio or checkbox, "Votar", "Alterar voto", results as counts and bars with the text values, who
  voted for staff and the author, "Encerrar enquete").
- **Início**: a card "Avisos em destaque" with up to 3 highlights; for management and admin a card
  "Estoque baixo: N" linking to `/estoque?aba=baixo`.
- **`/estoque`** (staff; nav "Estoque", icon `Package`, badge of low-stock variants), tabs
  (`?aba=`): **Itens** (cards grouped by category, each with its variants and quantities; "Novo
  item", filter by category and "Só ativos"), **Estoque baixo**, **Empréstimos** (open loans first,
  oldest first; filters by athlete, item, "Em aberto / Todos"), **Movimentações** (the ledger,
  newest first, filters by item and kind).
- **`/estoque/itens/:id`** (staff): item data, variants (add, edit minimum, deactivate), "Registrar
  movimentação" (kind, reason, quantity, note), "Emprestar" for loanable items, the item's ledger.
- **Empréstimo** dialog (from the item, the loans tab or the athlete's profile): athlete picker,
  variant, quantity, optional date and note; open loans offer "Devolver" (quantity) and "Perdido".
- **Perfil do atleta** (staff and family): "Uniformes emprestados" with open and closed loans. For
  the family it is the new "Uniformes" tab of Minha área (shown only when the athlete has any
  loan), read only.
- **Configurações → Categorias de estoque** (staff): the catalog screen of the other catalogs.

## 5. API surface

All under `/api`, the shared error shape, every status declared with Zod, 401 without a session.
The client is regenerated (`pnpm api:spec && pnpm api:client`). A post the caller does not reach
answers 404 on every `/posts/:id…` route.

**Posts** (`posts` module)

| Route | Purpose |
| --- | --- |
| `GET /posts?cursor=&type=` | The caller's Mural, pinned first (M8-D4, D8, D24) → 200 `{ items, nextCursor, seenAt }` (M8-D12) |
| `POST /posts` | Create (type, title, body, flags, targets, poll, `isPublic`) → 201; 400 `public_requires_everyone`, `public_poll_not_allowed`, `invalid_poll_options`, `poll_closes_in_past`; 403 `target_not_allowed`, `pin_not_allowed`, `public_not_allowed`; 409 `too_many_pinned` |
| `GET /posts/:id` | Detail with targets (staff and author), tree-ready body, images, like state, poll block → 200; 404 |
| `PATCH /posts/:id` | Edit (not the type) → 200; 409 `poll_options_locked`, as create |
| `DELETE /posts/:id` | Soft delete → 204 |
| `POST /posts/:id/pin`, `DELETE /posts/:id/pin` | → 200; 409 `too_many_pinned`; 403 |
| `POST /posts/:id/comments-open`, `DELETE …` | Open or close the comments → 200 |
| `GET /posts/highlights` | M8-D13 → 200 |
| `GET /posts/unread-count`, `POST /posts/seen` | M8-D12 → 200 / 204 |
| `PUT /posts/:id/images`, `DELETE /posts/:id/images/:fileId`, `GET /posts/:id/images/:fileId` | Upload (multipart, kind `post_image`; 409 `too_many_images`; 413 / 415 as files) / unlink / stream (404 outside the audience) |
| `PUT /posts/:id/like`, `DELETE /posts/:id/like` | M8-D9 → 204 |
| `GET /posts/:id/comments?cursor=` | Oldest first → 200 |
| `POST /posts/:id/comments` | `{ body }` → 201; 409 `comments_closed` |
| `PATCH /posts/:id/comments/:commentId`, `DELETE …` | Edit / delete → 200; 403 `comment_not_author`; 409 `comment_deleted` |
| `PUT /posts/:id/vote`, `DELETE /posts/:id/vote` | M8-D11 → 200 results; 403 `vote_not_allowed`; 409 `poll_closed`; 400 `invalid_vote` |
| `POST /posts/:id/close` | Close the poll now → 200 |
| `GET /posts/targets` | The groups and athletes the caller may aim a post at (M8-D3) → 200 |

**Inventory** (`inventory` module)

| Route | Purpose |
| --- | --- |
| `GET/POST/PATCH /catalogs/inventory-categories` (+ deactivate, reactivate) | The M4 catalog routes (M8-D22) |
| `GET /inventory/items?categoryId=&active=` | Items with their variants and quantities → 200 |
| `POST /inventory/items` | Item with its variants (each with an optional opening quantity) → 201; 409 `inactive_category` |
| `GET /inventory/items/:id`, `PATCH /inventory/items/:id`, `DELETE /inventory/items/:id` | Read / edit / delete (409 `has_movements`) |
| `POST /inventory/items/:id/deactivate`, `…/reactivate` | → 200 |
| `POST /inventory/items/:id/variants`, `PATCH /inventory/variants/:id`, `DELETE /inventory/variants/:id`, `POST …/deactivate`, `…/reactivate` | Variants (the minimum, the label) → 200 / 201; 409 `has_movements`, `last_variant` |
| `POST /inventory/variants/:id/movements` | `{ kind, reason, quantity, note? }` → 201; 409 `insufficient_stock`, `variant_inactive`, `loan_route_only`, `reason_not_allowed`; 400 note missing on `correction` |
| `GET /inventory/movements?variantId=&itemId=&kind=&cursor=` | The ledger → 200 |
| `GET /inventory/low-stock` | M8-D19 → 200 with the count |
| `POST /loans` | `{ athleteId, variantId, quantity, lentOn?, note? }` → 201; 409 `insufficient_stock`, `athlete_inactive`, `variant_inactive`, `not_loanable` |
| `GET /loans?status=open\|all&athleteId=&itemId=&cursor=` | → 200 |
| `POST /loans/:id/return`, `POST /loans/:id/lost` | `{ quantity }` (+ `note` for lost) → 200; 409 `loan_over_return`, `loan_closed` |
| `GET /athletes/:id/loans` | The athlete's loans → 200 (staff, the athlete, linked guardians; 404 otherwise) |

## 6. Schema (DBML v0.10, two migrations, one PR each, S1 then S2)

**S1 · Feed** (M8-1): enums `post_type` (`notice`, `news`, `achievement`, `poll`),
`post_target_kind` (`everyone`, `role`, `group`, `athlete`), `post_target_role` (`coach`,
`athlete`, `guardian`); `file_kind` += `post_image`. Tables:

- `posts`: `id`, `type`, `title` (varchar 120), `body` (text, CHECK ≤ 5000; null only for a poll),
  `author_user_id`, `important` (default false), `pinned_at`, `pinned_by` (CHECK pair),
  `is_public` (default false), `comments_open` (default true), `poll_multiple` (bool), `poll_closes_at`,
  `poll_closed_at` (CHECKs: the three poll columns are null unless `type = 'poll'`, and
  `poll_multiple` is not null when it is; `is_public` ⇒ `type <> 'poll'`), `edited_at`,
  `deleted_at`, `deleted_by` (CHECK pair), `created_at`, `updated_at`. Indexes: (`pinned_at`
  desc nulls last, `created_at` desc) where `deleted_at is null`; `author_user_id`.
- `post_targets`: `id`, `post_id`, `kind`, `role`, `group_id`, `athlete_id`. CHECKs: exactly the
  column that matches `kind` is set (`role` for `role`, `group_id` for `group`, `athlete_id` for
  `athlete`, none for `everyone`). Unique per post on the target value (partial unique indexes
  per kind). Indexes on `group_id` and `athlete_id`.
- `post_images`: `id`, `post_id`, `file_id` (FK files, unique), `position` (smallint ≥ 0),
  `caption` (varchar 200). Unique (`post_id`, `position`).
- `poll_options`: `id`, `post_id`, `position`, `label` (varchar 100). Unique (`post_id`,
  `position`).
- `poll_votes (option_id, user_id)` PK, `post_id` (denormalised for the per-user count), `voted_at`.
  Index (`post_id`, `user_id`). One vote set per user is enforced in the service under a row
  lock on the post, and pinned by a concurrency test.
- `post_likes (post_id, user_id)` PK, `created_at`.
- `post_comments`: `id`, `post_id`, `author_user_id`, `body` (text, CHECK ≤ 2000), `created_at`,
  `edited_at`, `deleted_at`, `deleted_by` (CHECK pair). Index (`post_id`, `created_at`).
- `feed_reads`: `user_id` PK, `seen_at`.

**S2 · Inventory** (M8-2): enums `stock_movement_kind` (`in`, `out`, `return`, `adjustment`),
`stock_movement_reason` (`purchase`, `donation`, `initial_count`, `used`, `damaged`, `lost`,
`delivery`, `loan_return`, `correction`, `other`). Tables:

- `inventory_categories`: `id`, `name` (unique, varchar 80), `active`, `sort_order`; seeded with
  the four defaults of M8-D22 by the migration (so a new database and an upgraded one end alike).
- `inventory_items`: `id`, `category_id`, `name` (varchar 120), `description` (varchar 500),
  `loanable` (default false), `active`, `created_at`, `updated_at`. Unique (`category_id`,
  `name`) where `active`.
- `inventory_variants`: `id`, `item_id`, `label` (varchar 40), `quantity` (int, **CHECK ≥ 0**,
  default 0), `min_quantity` (int, CHECK ≥ 0, default 0), `active`, `created_at`, `updated_at`.
  Unique (`item_id`, `label`).
- `stock_movements`: `id`, `variant_id`, `kind`, `reason`, `delta` (int, CHECK ≠ 0 and the sign
  matches `kind`: `in` and `return` > 0, `out` < 0), `quantity_after` (int, CHECK ≥ 0), `note`
  (varchar 200; CHECK: set when `reason = 'correction'`), `loan_id` (FK, nullable), `created_by`,
  `created_at`. CHECK on the allowed (`kind`, `reason`) pairs of M8-D17. **Append-only:** a trigger
  raises on `UPDATE`, `DELETE` and `TRUNCATE`, as for `audit_logs`. Indexes (`variant_id`,
  `created_at`), (`created_at`).
- `uniform_loans`: `id`, `athlete_id`, `variant_id`, `quantity` (CHECK 1–20), `returned_quantity`,
  `lost_quantity` (CHECKs ≥ 0 and `returned_quantity + lost_quantity <= quantity`), `note`
  (varchar 200), `lent_by`, `lent_at`, `closed_at` (CHECK: set exactly when the two counters add
  up to `quantity`), `created_at`. Indexes on `athlete_id`, and (`closed_at`) where `closed_at is
  null`.

Not created: per-post views (D22), item prices, due dates, an `athletes` change (nothing reads
`image_consent`, M8-D7).

## 7. Amendments to earlier specs

### 7.1 System spec (`2026-11-12-escolinha-jp-system-design.md`)

- **§3.2 Roles:** Coach "feed posts" reads "feed posts to their own groups and athletes"; Athlete
  and Guardian "feed (like, comment, vote)" stay.
- **§4.8 Feed:** pin is management and admin only, up to three at once; a coach publishes only to
  groups and athletes they coach and never publicly; the Markdown subset and its tree (M8-D5);
  comments as M8-D10 (no staff-reply lock); polls as M8-D11; the badge as M8-D12; the public flag
  as M8-D7, with no per-post image authorization (image use is covered by the enrollment contract;
  the public bucket copy and the site are M9).
- **§4.9 Inventory:** the minimum is per variant; movement kinds and reasons (M8-D17); loans may be
  returned in part and a loss is recorded without moving stock (M8-D18); the family reads its own
  loans (M8-D20).
- **§4.11 Settings:** "inventory categories" is the catalog of M8-D22.
- **§12:** D26 "Posts reach people through one audience function, never through role checks in
  routes"; D27 "Stock quantity changes only through a movement, in one statement that cannot go
  below zero".

### 7.2 M5

M5-D22 (badges) gains a pointer: the Mural badge uses `feed_reads` (M8-D12), not `training_views`.
M5-D12 and D23 (comments) are not changed; M8-D10 is a separate, simpler rule set for posts.

### 7.3 M4

The catalogs framework gains one catalog, `inventory-categories` (M8-D22).

## 8. Tasks, order and interfaces

Each task is one Linear issue, one branch (the issue ID), one small PR into `dev`. Schema PRs go
first, alone, one at a time (S1 → S2), each merged before the next starts. No other task changes
the schema. "Proves" lists what the tests must show (failing first, pasted in the PR). Two lanes,
**Feed** and **Inventory**, touch disjoint modules (`posts` and `inventory`), so after the shared
steps (M8-6) the orchestrator may run one backend agent on each; the panel lane follows each
backend lane. Everything is Sonnet by the low-consumption rule of 2026-12-08, Haiku for docs.

### Phase A — spec, schema, shared rules

| Task | Title | Lane | Blocked by | Model | Labels | Proves |
| --- | --- | --- | --- | --- | --- | --- |
| M8-0 | Land the M8 spec; amend system spec §3.2, §4.8, §4.9, §4.11, §12 and add the M5 and M4 notes; DBML v0.10 header | docs | — | Haiku | agents, Chore | `pnpm agents:check` and prettier clean; links resolve |
| M8-1 | Schema S1: posts, targets, images, poll options and votes, likes, comments, feed reads, `post_image` kind | backend | M8-0 | Sonnet | db | Every CHECK, unique and trigger-free rule of §6 S1 rejects its bad row (table test); DBML updated; existing suites green |
| M8-2 | Schema S2: inventory categories (seeded), items, variants, movements with the append-only trigger, loans | backend | M8-1 | Sonnet | db | Every CHECK of §6 S2 rejects its bad row; the trigger rejects update, delete and truncate of a movement; seed applied once on an upgraded database |
| M8-3 | Shared limited Markdown: parser to a tree, plain-text helpers (preview, excerpt) | backend | M8-0 | Sonnet | contracts | Table tests for every construct; XSS vectors stay text; only `http(s)` links; 5000-character and unclosed-markup edge cases; no HTML output anywhere |
| M8-4 | Shared feed rules: `postReaches` and its table, target and poll validation, public rules, pinned order, pt-BR labels and audit labels | backend | M8-0 | Sonnet | contracts | Table test of every target × actor; coach scope; public needs everyone; poll option counts and the closing rule; labels complete |
| M8-5 | Shared inventory rules: movement sign and reason pairs, loan arithmetic, low-stock rule, Zod for inventory and loans, pt-BR labels and audit labels | backend | M8-0 | Sonnet | contracts | Table tests: every allowed and refused (kind, reason); partial return and loss arithmetic; low-stock edges (equal to the minimum is not low) |
| M8-6 | Permissions: `posts`, `postImages`, `postLikes`, `postComments`, `pollVotes`, `inventory*`, `stockMovements`, `loans`, `athleteLoans`; `permissions-rbac` skill updated | backend | M8-4, M8-5 | Sonnet | api, security | Matrix unit tests for every cell of §4.1 with the denied cases, including the guardian of another athlete |

### Phase B — backend API (Feed lane and Inventory lane may run side by side)

| Task | Title | Blocked by | Model | Labels | Proves |
| --- | --- | --- | --- | --- | --- |
| M8-7 | Posts API: create, edit, delete, pin, comments open, list with the SQL audience rule and cursor, detail, targets route | M8-1, M8-6 | Sonnet | api, security | SQL audience parity table (M8-D8); 404 outside the audience; coach scope refused; at most 3 pinned; order; every write audited |
| M8-8 | Post images: upload, unlink, stream; file rule for `post_image` | M8-7 | Sonnet | api, security | Type by content; size cap; 7th image 409; 404 outside the audience and for a deleted post; unlinking keeps the other positions |
| M8-9 | Public flag for posts (management only, everyone-only, no poll) | M8-8 | Sonnet | api, security | Coach 403; a target other than everyone 400; a poll 400; publish and unpublish audited; no public route exists |
| M8-10 | Likes and comments with moderation | M8-7 | Sonnet | api | One like per user; edit and delete rules of M8-D10 with the previous text in the audit row; closed comments 409; deleted comment blanked; comments of an unreachable post 404 |
| M8-11 | Polls: vote, withdraw, close, results and voter names | M8-7 | Sonnet | api, security | One vote set per user under concurrency; single and multiple rules; locked options after the first vote; results visibility per role; a family never gets voter names (schema-level) |
| M8-12 | Feed seen mark, unread count and highlights | M8-7 | Sonnet | api | Count excludes own, deleted and unreachable posts; no-row rule (14 days); highlights only reachable, pinned or important, last 30 days |
| M8-13 | Inventory catalog API: categories (catalog routes and seed check), items and variants | M8-2, M8-6 | Sonnet | api | Item needs a variant; opening quantity writes an `initial_count` movement; deactivate and delete rules; inactive category 409; coach 403 on all |
| M8-14 | Stock movements API with the single-statement quantity rule | M8-13 | Sonnet | api, security | Two concurrent `out` of the last unit: one 201, one 409 `insufficient_stock`; sum of deltas equals the quantity after every flow; manual `delivery` 409; ledger cannot be edited |
| M8-15 | Loans API and the family read | M8-14 | Sonnet | api, security | Deliver writes loan and movement in one transaction (rolled back together on failure); partial return, over-return 409, lost moves no stock; inactive athlete 409; another family 404 |
| M8-16 | Low-stock list and the counts for the panel (low-stock count, open loans count) | M8-14 | Sonnet | api | Equal to the minimum is not low; deactivated variant excluded; order by deficit; coach 403 |

### Phase C — panel (one frontend agent at a time; the Feed and Inventory halves are independent)

| Task | Title | Blocked by | Model | Labels | Proves |
| --- | --- | --- | --- | --- | --- |
| M8-17 | Panel Mural: `/mural` list with period headings, "Novo" marks and the end line, post card, the Markdown renderer component, nav item with the badge | M8-3, M8-7, M8-12 | Sonnet | web | Renderer shows the XSS vectors as text; pinned under "Fixados"; headings by period; "Novo" only after `seenAt`; "Você já viu tudo" on the last page; badge count and reset on open; empty state; 360 px |
| M8-18 | Panel post page: images, likes, comments (edit, delete, moderate, close), poll block with results | M8-10, M8-11, M8-17 | Sonnet | web | Edit and delete only on own; "Remover" for management only; "Comentário removido" mark; results hidden before voting; no voter names for a family |
| M8-19 | Panel post composer: type, text with preview, targets picker, flags, images | M8-8, M8-17 | Sonnet | web | Coach sees only own groups and athletes and no pin or public control; preview equals the rendered post; 6-image cap; errors in pt-BR |
| M8-20 | Panel composer: poll builder and the "Publicar no site" switch | M8-9, M8-11, M8-19 | Sonnet | web | Poll needs 2–10 options; options locked after votes shown as read only; the switch hidden for coaches and disabled for a targeted or poll post, with the notice when on |
| M8-21 | Panel Início: "Avisos em destaque" and the "Estoque baixo" card | M8-12, M8-16, M8-17 | Sonnet | web | Card only with highlights; stock card only for staff; family redirect rule of M7-D12 untouched |
| M8-22 | Panel `/estoque`: items, item page with variants, movement dialog, low-stock tab, ledger tab, nav item and badge, Configurações → Categorias de estoque | M8-13, M8-14, M8-16 | Sonnet | web | Coach sees no entry; `insufficient_stock` message on the field; `correction` needs a note; low-stock badge; 360 px |
| M8-23 | Panel loans: deliver, return, lost, open loans tab, athlete profile section for staff | M8-15, M8-22 | Sonnet | web | Return larger than what is out blocked in the form and the API message shown; inactive athlete flagged; partial return keeps the loan open |
| M8-24 | Panel family loans: Minha área → "Uniformes" tab (read only) | M8-15 | Sonnet | web | Tab only when the athlete has loans; no inventory data beyond the athlete's loans; another family's athlete 404 |

### Phase D — proof

| Task | Title | Blocked by | Model | Labels | Proves |
| --- | --- | --- | --- | --- | --- |
| M8-25 | E2E Mural: management posts to a group with an image, a coach cannot post to everyone, a family of that group sees it and comments, another family gets 404, a poll is voted and closed, a coach cannot make a post public and management can | M8-18, M8-20, M8-21 | Sonnet | web | Passes on mobile and desktop; the other family never sees the post in list, badge or highlights |
| M8-26 | E2E Inventory: management creates a loanable item with sizes, stocks it, lends a uniform, the family sees the loan, a partial return, a loss, low stock appears; a coach has no Estoque | M8-23, M8-24 | Sonnet | web | Passes on mobile and desktop; ledger sum equals the quantity |

### Dependency map (summary)

Shared lane: M8-0 → (M8-3 ‖ M8-4 ‖ M8-5) → M8-6. Schema lane (one at a time): M8-1 → M8-2.
Feed backend: M8-7 → (M8-8 → M8-9) ‖ M8-10 ‖ M8-11 ‖ M8-12. Inventory backend: M8-13 → M8-14 →
(M8-15 ‖ M8-16). Panel Feed: M8-17 → M8-18, M8-19 → M8-20, M8-21. Panel Inventory: M8-22 → M8-23,
M8-24. Then M8-25, M8-26, the milestone review (reviewer subagent over the M8 range with the
anti-goals of §2) and its fixes.

**Size:** 27 issues (1 docs, 2 schema, 3 shared, 1 permissions, 10 API, 8 panel, 2 E2E), plus about
6–8 follow-up PRs from reviews: ≈ 33–35 PRs. At the M7 pace of 5–6 PRs a day, **6 to 7 working
days**; the critical path is M8-0 → M8-1 → M8-6 → M8-7 → … → M8-25.

### Linear issues (created 2026-12-09)

Created 2026-12-09 in milestone M8, same format as M7.

| Task | Issue | Task | Issue |
| --- | --- | --- | --- |
| M8-0 | DEV-257 | M8-14 | DEV-271 |
| M8-1 | DEV-258 | M8-15 | DEV-272 |
| M8-2 | DEV-259 | M8-16 | DEV-273 |
| M8-3 | DEV-260 | M8-17 | DEV-274 |
| M8-4 | DEV-261 | M8-18 | DEV-275 |
| M8-5 | DEV-262 | M8-19 | DEV-276 |
| M8-6 | DEV-263 | M8-20 | DEV-281 |
| M8-7 | DEV-264 | M8-21 | DEV-282 |
| M8-8 | DEV-265 | M8-22 | DEV-283 |
| M8-9 | DEV-266 | M8-23 | DEV-285 |
| M8-10 | DEV-267 | M8-24 | DEV-284 |
| M8-11 | DEV-268 | M8-25 | DEV-286 |
| M8-12 | DEV-269 | M8-26 | DEV-287 |
| M8-13 | DEV-270 | | |

Added the same day, outside the task list: **DEV-288** (M8, urgent: the same rules, skills and
subagents on Cursor and Antigravity, and the model equivalents table) and, in M9, **DEV-289** and
**DEV-290** (the enrollment form's last step becomes one agreement checkbox, replacing the image
consent checkbox).

## 9. Execution and agents

As in M7 §9: `task-intake` first; failing tests first, pasted in the PR; branch = issue ID; PR into
`dev`; no AI attribution; never merge; no waiting on CI (one PR query after the push); generated
client never merged by hand. Security-labelled issues run `security-checklist` and
`securitymaxxing:diff`. The Tech Lead's mutation checks: the audience rule (each target kind in
the SQL twin and in the list, detail, images, comments, votes, unread count and highlights); the
coach scope in create; the public flag (management only, everyone only, no poll); the Markdown link
scheme filter; one vote set per user; the comment edit and delete rules; the single-statement
quantity rule and the sum invariant; the loan arithmetic (over-return, lost); the staff-only
inventory policy.

## 10. Definition of done

- Every route in §5 has integration tests including 401, 403/404 and "database unchanged" denied
  cases; every policy has matrix tests (§4.1); shared rules have the table tests listed in §8.
- No anti-goal of §2 is violated (the milestone review checks each one).
- CI green; `pnpm api:check` clean; M8-25 and M8-26 pass on mobile and desktop.
- The M5 and M7 suites pass unchanged (M8 adds a badge and a home card, nothing else touches them).
- System spec, DBML v0.10 and the `ui-language-ptbr` glossary (Mural, Aviso, Notícia, Conquista,
  Enquete, Fixado, Importante, Público, Curtir, Comentar, Votar, Estoque, Item, Variação, Tamanho,
  Entrada, Saída, Devolução, Ajuste, Empréstimo, Devolver, Perdido, Estoque baixo, Quantidade
  mínima) updated.
- Hands-on checks go to DEV-209 (no per-milestone staging check).

## 11. Left to the builder

Card and form layout within `brand-guidelines` and `web-feature-structure`; exact pt-BR copy within
`ui-language-ptbr`; the Markdown help text; how results bars are drawn (no heavy dependency, text
values always present); page sizes within M8-D24; index names; whether the Mural and the highlights
share one query hook; the order of fields in the composer.

## 12. Defaults approved with the spec (pt-BR)

Para o Mateus olhar. O que estiver certo, não precisa responder. Se quiser mudar algo, diga o
número. Cada item mostra o padrão que a especificação já usa.

1. **Treinador publica só para os próprios grupos e atletas** (não para "todos" nem para um
   papel), pode marcar "Importante" mas não fixa nem publica no site. *Padrão: como descrito.*
2. **Fixar: no máximo 3 posts fixados ao mesmo tempo**, só gestão. *Padrão: 3.*
3. **Sem rascunho e sem agendamento:** o post vale desde que é criado. *Padrão: sem.*
4. **Enquete:** cada pessoa tem o próprio voto (atleta e responsável votam separados); quem só é
   gestão ou administrador vê o resultado mas não vota; quem votou pode trocar o voto até o
   encerramento; os nomes de quem votou em cada opção só aparecem para a gestão e para quem criou
   a enquete, nunca para as famílias. *Padrão: como descrito.*
5. **Comentários:** autor edita e apaga o próprio comentário a qualquer momento (sem a trava de
   "depois que o treinador responde" dos treinos); gestão e administrador apagam qualquer um; o
   texto apagado some do painel e fica só no registro de auditoria; gestão e autor do post podem
   fechar os comentários. *Padrão: como descrito.*
6. **Post público (decidido pelo Mateus em 2026-12-09):** só gestão, só para "todos", sem
   enquete. Não há autorização de imagem por post, nem marcação de pessoas nas fotos: o contrato
   de matrícula já tem a cláusula de uso de imagem. O painel só avisa que o post ficará visível
   na internet. A caixa "autorização de imagem" do formulário de inscrição também sai: a última etapa
   passa a ter uma só caixa, "Li e concordo com os Termos de Uso e a Política de Privacidade e aceito
   receber e-mails" (DEV-289 e DEV-290, na M9). *Padrão: como descrito.*
7. **O que é "novo" no Mural (ideia do Mateus, 2026-12-09):** a lista fica em ordem de postagem
   com títulos "Fixados", "Hoje", "Esta semana", "Este mês" e "Mais antigos"; "Novo" marca o que foi
   postado desde a última vez que a pessoa abriu o Mural (quem nunca abriu vê os posts dos últimos
   14 dias); no fim da lista aparece "Você já viu tudo". O selo do menu mostra quantos são novos.
   Não guarda quem leu cada post. *Padrão: como descrito.*
8. **Estoque mínimo por tamanho** (e não por item): a lista de estoque baixo mostra "camiseta M".
   *Padrão: por tamanho.*
9. **Empréstimo de uniforme:** sem prazo de devolução, devolução parcial permitida, "perdido"
   registra a perda sem mexer no estoque (a peça já saiu). Atleta inativo não recebe empréstimo
   novo, mas os empréstimos antigos continuam visíveis para a gestão. *Padrão: como descrito.*
10. **As famílias veem os próprios empréstimos** numa aba "Uniformes" da Minha área; treinadores
    não veem nada de estoque. *Padrão: como descrito.*
11. **Imagens do post:** até 6 por post, JPEG, PNG ou WebP, 5 MB cada, com legenda opcional.
    *Padrão: 6.*

## 13. Not M8 — noted for M10 and M9

- **M9** builds the public posts route, the public bucket copy of the images of public posts and
  the on-demand revalidation; it reuses the Markdown tree and the `is_public` guard of M8.
- **M10 candidates** (add only if the client asks after using it): scheduled and draft posts,
  notifying a post's author of new comments, PDF attachments, a CSV export of the stock, loan due
  dates with reminders, an item photo, linking uniform loans to the `uniform_delivery` event type.
- The opening stock goes in with the M10 data load.
