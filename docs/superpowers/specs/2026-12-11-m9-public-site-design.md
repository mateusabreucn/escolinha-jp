# M9 — Public Site (milestone spec)

> **Status:** approved by Mateus on 2026-12-11 · **Date:** 2026-12-11 · **Window:** from Fri 12-11
> (the Linear target date stays as planned; Mateus, 2026-12-07: deliver everything, whatever the
> deadline; freeze 12-16)
> **Parent:** `2026-11-12-escolinha-jp-system-design.md` (§3.2 roles, §4.8 feed, §4.10 public site,
> §4.11 settings, §4.12 out of scope, §5.2 runtime, §12 D24)
> **Builds on:** M4 (files and uploads, `site_image` file kind), M7 (events, `show_on_website`),
> M8 (public posts, the Markdown tree, `is_public` guard, `post_images`), `foundation_settings`
> **Data model:** `docs/database/schema.dbml` v0.10 → v0.11 (one schema PR, §8)
> **Execution:** an orchestrator session runs the issues below with subagents. This spec doubles
> as the plan: §8 gives the order and the interfaces each task produces. No separate plan.

**How attribution reads in this file.** "(Mateus)" marks what Mateus decided in the chat of
2026-12-11. "(system spec)" marks what the approved system spec already says. "(author's call)"
marks what this spec decides on its own; the approval of the spec covers it, and §12 lists the ones
Mateus most likely wants to look at, each with its default.

## 1. Goal

Replace the foundation's WordPress site (`escolinhajp.com.br`) with a fast, well designed
one-page site that **strengthens the brand and sells the four yearly street races** (Mateus). The
management edits the races of each year, the sponsors and partners, the texts and the photos from
the panel, with no developer.

What the visitor sees today (read on 2026-12-11): only Home, Sobre and Contato carry real content.
Serviços and Atletas are unedited solar-energy template pages, the contact page lists offices in
Texas and Canada, the race cards of one year are hard-coded, nothing mentions CBAt, and the contact
form sends nothing.

Success is: management turns the 2026 circuit into the 2027 circuit in the panel in a few minutes,
and a visitor on a phone finds the next race, how to register, who backs the foundation, where the
school is and how to call, in one scroll.

## 2. Scope

**In**

- A public one-page site (header, footer and the order of sections fixed; **Mateus**): Hero,
  Circuito (the races of the year), Quem somos, Parceiros, Novidades, Próximos eventos, Onde
  estamos. Plus `/novidades` (list) and `/novidades/[id]` (one public post), `/privacidade` and
  `/termos`.
- A panel screen "Site" for management and admin, with four parts: Corridas, Parceiros, Textos e
  fotos, Seções. Editing links, photos and texts, and **hiding sections**, is what Mateus asked for.
- A public read API (`/api/public/*`), a public image route, and a public image pipeline that strips
  metadata.
- Copy of the images of public posts to the public bucket, metadata stripped.
- On-demand revalidation: the API tells the site to refresh when public content changes.
- SEO: metadata, Open Graph, sitemap, robots, structured data.
- Privacy policy and terms of use as written pages (AI draft, lawyer review before go-live).
- E2E of the panel-to-site flow.
- DEV-289 and DEV-290 (already created): the enrollment form's last step becomes one agreement
  checkbox.

**Out (anti-goals)**

- **No payments, tickets or registration inside our system.** Each race card links to the external
  registration page, as today with Correagora (Mateus; system spec §4.12).
- **No free page builder.** Sections are fixed in number and order; only their content and
  visibility change (Mateus chose this over a drag-and-drop builder).
- **No new logo.** The original emblem and the client's colours stay (Mateus, branding v3 D24); the
  "rebranding" is the design of the site.
- **No contact form, no newsletter, no comments on the site, no analytics or tracking cookies.** No
  cookie banner is needed because nothing sets a cookie (author's call; §12 item 4).
- **No athlete data on the site, ever:** no names, photos of athletes outside a public post, results
  or lists. The public API never reads an athlete, guardian, health or document table.
- No page per service or per athlete (the current "Serviços" and "Atletas" pages are dropped).
- No multi-language site. No blog features beyond public posts (no tags, search or comments).

## 3. Decisions

| # | Decision |
|---|---|
| M9-D1 | **One page, fixed sections.** Order: Hero, Circuito, Quem somos, Parceiros, Novidades, Próximos eventos, Onde estamos. Header (logo, anchors to the sections, Instagram button) and footer are the same on every page. Each section except Hero and Onde estamos can be hidden in the panel; a section with nothing to show (no races, no public posts, no events, no partners) hides itself even when marked visible. (Mateus: fixed header, footer and order; texts, photos and hide switches editable.) |
| M9-D2 | **Races.** A race has: `circuit_year` (the year it belongs to), `title` (for example "1ª Etapa"), `race_date` (a day), `city`, `place` (optional, for example "Parque Municipal"), `image_file_id` (banner, required to show), `registration_url` (optional, `https` only) and `note` (optional, up to 120 characters, for example "Lote 1 até 20/03"). The site shows the races of `site_settings.active_circuit_year`, oldest date first, as cards. A card whose date has passed (Rio Verde day) shows "Encerrada" and no button. A card with a `registration_url` and a future date shows "Inscreva-se"; one without a link shows "Inscrições em breve". Changing the active year is one field. Races of other years stay stored and editable; nothing is deleted when the year changes. (author's call on the fields; the card idea is Mateus's.) |
| M9-D3 | **Partners.** A partner has a `kind` (`realization` "Realização", `sponsor` "Patrocinadores", `partner` "Parceiros", `supervision` "Supervisão", `timing` "Cronometragem", `insurance` "Seguro"; the groups already on today's site), a `name` (used as the logo's alt text), a `logo_file_id` (required), an optional `link_url` (`https` only) and a `position`. The site shows one row of logos per kind that has at least one active partner, in the kind order above. Partners are deactivated or deleted, and reordered inside a kind. |
| M9-D4 | **Texts and photos** (one row, `site_settings`): hero headline (up to 80), hero sub-line (up to 160), hero image; the "Quem somos" text (limited Markdown of M8-D5, up to 2000 characters) and its image; a list of up to 4 "números" shown beside it (a label and a value each, for example "17 anos de atuação"); the Instagram URL; the WhatsApp number (digits, optional); opening hours (one line, optional); the "como chegar" note (one line, optional); the map link (`https` Google Maps URL, optional). The foundation's name, address, phone, e-mail and CBAt club code and acronym come from `foundation_settings` (system spec §4.10), so they are never typed twice. The CBAt registration shows as "Filiada à CBAt, código XXXX" only when the club code is filled. |
| M9-D5 | **Hiding a section.** `site_settings` has one boolean per section (`show_races`, `show_about`, `show_partners`, `show_news`, `show_events`). Hero and Onde estamos always show (the header anchors are removed for hidden sections). |
| M9-D6 | **News** are the public posts of M8 (`is_public`, so notice, news or achievement, everyone as the only target). The home shows the 3 newest; `/novidades` pages through them 12 at a time; `/novidades/[id]` shows one. The public view has the title, the type label, the day, the body rendered from the Markdown tree, and the images. It never has the author, the targets, the counters, the comments or the likes. A post that stops being public, is deleted or loses an image disappears from the site at the next revalidation. |
| M9-D7 | **Upcoming events** are the open events with `show_on_website` that have not ended (M7-D37), the next 4 by start day: title, day or period, place. A small list, not a calendar. |
| M9-D8 | **Public images, one pipeline.** Every image that reaches the public site (hero, about, race banners, partner logos, copies of post images) is re-encoded by the API: the content type is detected from the bytes (JPEG, PNG or WEBP; **no SVG**), the longest side is cut to 2000 px (logos: 800 px), **all metadata (EXIF, GPS, camera, thumbnails) is dropped**, the file is stored in the **public bucket** under a random key and never reused. Upload limit 5 MB. The original upload is not kept. (Closes the EXIF point raised in the DEV-265 review; author's call.) |
| M9-D9 | **Serving public images.** The site shows images through `GET /api/public/media/:id`, which streams from the public bucket with `Cache-Control: public, max-age=31536000, immutable` and `X-Content-Type-Options: nosniff`. The id is the file id (a random uuid, not a counter). The private bucket and its routes are untouched. Reason for streaming instead of a bucket domain: it works with the local driver in tests and needs no extra DNS. (author's call) |
| M9-D10 | **Copy of post images.** When a post becomes public (create or edit) each of its images gets a public copy through M9-D8 (`post_images.public_file_id`). When the post stops being public or is deleted, or an image is removed, the public copy is deleted from the bucket and the column cleared. Making a post public again copies again. The M8 rule that only management and admin set `is_public` is unchanged. |
| M9-D11 | **Public read API.** Read-only, no session, no cookie, `Cache-Control: public, max-age=60` on the JSON. Response schemas are allowlists. One call, `GET /public/site`, returns everything the home needs. It never returns a user id, e-mail of a person, or any table outside `site_*`, `foundation_settings` (name, address, phone, e-mail, CBAt data only), published public posts and `show_on_website` events. 404 for anything not public, never 403. |
| M9-D12 | **Revalidation.** The site fetches the public API on the server with Next's cache (`tags: ['site']`, a 5-minute `revalidate` as the safety net). After any change to public content the API calls `POST {SITE_REVALIDATE_URL}` with the header `x-revalidate-secret`; the site compares it in constant time and calls `revalidateTag('site')`. Changes that trigger it: site settings, races, partners, a post becoming or ceasing to be public, a public post edited or deleted, an event's `show_on_website` or dates, and foundation settings. The call happens after the transaction commits, with a 3-second timeout; a failure is logged and never fails the write (the 5-minute safety net covers it). |
| M9-D13 | **Permission.** New policy `site.manage` for management and admin only. Coaches, athletes and guardians have no "Site" entry, and every `/site/*` route answers 403. Every change is audited (`site.settings.update`, `site.race.*`, `site.partner.*`) with field names and values; nothing here is sensitive. |
| M9-D14 | **Links are `https` only.** `registration_url`, `link_url`, the Instagram URL and the map link are validated server-side (scheme `https`, host present, up to 500 characters, no credentials in the URL). External links open with `target="_blank"` and `rel="noopener noreferrer"`. The site never builds a link from any other input. |
| M9-D15 | **Map.** A lazy-loaded Google Maps embed (`loading="lazy"`, no API key, the plain embed URL built from the address in `foundation_settings`) plus an "Abrir no Google Maps" link (the map link of M9-D4 when filled). The privacy policy says that the map loads Google's code. (author's call; §12 item 5) |
| M9-D16 | **Legal pages.** `/privacidade` and `/termos` are Markdown files in the site (`apps/site/content/legal/`), rendered with the M8 renderer rules, with the foundation's name, CNPJ and e-mail filled in from `foundation_settings`. The first texts are an AI draft written in this milestone; **a lawyer reviews them before go-live** (a `needs-human` item in M10; Mateus, 2026-12-09). The enrollment form's agreement (DEV-289/290) links to both pages. |
| M9-D17 | **Visual direction.** Mobile first; 360 px with no horizontal scroll; touch targets at least 44 px; the original emblem, Azul JP, Amarelo JP and Índigo JP, Barlow self-hosted; yellow only as a background with indigo text; images with `alt`; the page passes basic accessibility (landmarks, one `h1`, focus visible, contrast). The builder follows the `brand-guidelines` skill and the section sketch in §4. A very light entrance animation per section is fine, never autoplay video or carousels that move on their own, and `prefers-reduced-motion` turns animations off. |
| M9-D18 | **Performance.** Home weighs under 400 KB of JavaScript, images go through `next/image` with the public media URL allowed in `next.config`, sizes and `loading="lazy"` below the fold, and the hero image has `priority`. Lighthouse mobile on staging: Performance 90 or more, Accessibility 95 or more, SEO 100 (checked by hand in DEV-209; no CI gate). |
| M9-D19 | **SEO.** Per page `title`, description, canonical, Open Graph and Twitter card (the hero image or the post's first image, public URL); `sitemap.xml` (home, `/novidades`, each public post, legal pages); `robots.txt` allowing everything except `/api`; JSON-LD `SportsOrganization` on the home (name, address, phone, CBAt data if set, Instagram). Post pages get `Article` JSON-LD. |
| M9-D20 | **Empty and failed states.** If the API is down the site serves the last cached pages (Next cache); on a first load without cache the home shows the static "Estamos atualizando o site. Volte em instantes." page with the phone and Instagram from a small built-in fallback. A site with no content yet (fresh install) shows Hero with the foundation's name, and Onde estamos. |
| M9-D21 | **Cutover.** Pointing `escolinhajp.com.br` from the WordPress host to the new site is a go-live step in M10 (domain transfer is a client dependency). Until then the site runs on the staging host. Initial content is typed in the panel by management at the M10 data load; §11 lists the sources on the current site. |
| M9-D22 | **First version with real-looking content (Mateus, 2026-12-11: the first version must not have empty texts, images or links).** A demo seed command (`pnpm --filter @escolinha/api db:seed:demo`) fills the site tables and the public bucket so staging and local development show the finished look. It never runs in production (refuses when `APP_ENV=production`), is idempotent, and fills only what is empty, so it never overwrites what management typed. Content: the "Quem somos" text from the current site (the 17 years stay inside it, never among the numbers: DEV-355); the foundation's real address, phone, e-mail and Instagram; the six partner groups with the real names and the logos taken from the current site (listed in §11); four races of the next circuit year with sample dates, cities and banners, the first with a sample registration link; one "número", the 4 races of the circuit (only numbers the current site proves); hero and about photos. Everything that is a sample is marked in the panel only, so management knows what to replace: `is_sample` on races and partners and `sample_content` on `site_settings` (§6); the panel shows "Exemplo" until the item is edited, and the API clears the flag on save. Public reads never return the markers. Images: real assets from the current site where they exist; otherwise generated or free-licence placeholders stored under `apps/api/seed-assets/demo/` (never hot-linked from an external service). |
| M9-D23 | **How the home is designed and built (Mateus, 2026-12-11).** The agent that builds the home (M9-8) uses the skills `frontend-design:frontend-design` and `design-taste-frontend` and the project's `brand-guidelines`; where they disagree, `brand-guidelines` and this spec win (Barlow and the client's colours, `apps/site` stack as it is, one `h1`, no new dependency the issue did not name). The design avoids the usual generic look: no purple gradient, no three equal feature cards, no decorative strips, no fake numbers, no em-dashes in any visible text, real images only. Motion follows the skill's rule that every animation has a reason, with `prefers-reduced-motion` honoured. The builder declares a one-line design read (page kind, audience, vibe) in the PR. |

## 4. Users, screens and permissions

### 4.1 Permission matrix

| Policy | admin | management | coach | athlete | guardian | visitor (no login) |
|---|---|---|---|---|---|---|
| `site.manage` (every `/site/*` route and the "Site" screen) | yes | yes | no (403) | no (403) | no (403) | no (401) |
| `GET /public/*` | yes | yes | yes | yes | yes | yes |

### 4.2 The site (sketch; the builder designs the look inside M9-D17)

```
Header (sticky): [escudo] Escolinha JP   Corridas · Quem somos · Parceiros · Novidades · Onde estamos   [Instagram]
                 (phone: escudo + menu button; the menu lists the same anchors)

1  HERO         the next race: title, date, "Inscreva-se" (its link) or "Inscrições em breve", on a solid
                panel beside a photo with a slanted edge; headline above, sub-line below. No race to
                announce: the headline is the title, with "Ver o circuito 2027" (anchor to 2)
2  CIRCUITO     "Circuito de Corridas de Rua 2027": 4 races (photo, "5 de abril", "1ª Etapa", place,
                note, Inscreva-se | Inscrições em breve | Encerrada)
3  QUEM SOMOS   opening of the text, the rest behind "Ler a história completa" (always in the HTML),
                photo, up to 4 números; "Filiada à CBAt, código XXXX"
4  PARCEIROS    rows by kind: Realização · Patrocinadores · Parceiros · Supervisão · Cronometragem · Seguro
5  NOVIDADES    3 newest public posts (image, title, day) + "Ver todas"
6  EVENTOS      next 4 open events marked for the website (hidden when none)
7  ONDE ESTAMOS map, address, phone/WhatsApp, e-mail, hours, "Abrir no Google Maps", Instagram
Footer: emblem, name, Instagram, Privacidade · Termos (the contact is in 7, once)
```

Hero, circuit, about text and footer as redesigned in DEV-355 (direction "Largada").

### 4.3 The panel: "Site" (management and admin; nav entry "Site")

Four tabs in one screen (URL `?aba=`):

- **Corridas:** year selector (with "Usar este ano no site"), list of that year's races as cards
  (banner, title, date, status as the site shows it), "Nova corrida", edit in a dialog (all M9-D2
  fields, image upload with preview), delete with confirmation. "Copiar corridas do ano anterior"
  (creates the races of year N+1 from year N with dates moved by one year; each new race gets its
  own copy of the banner, so deleting a race never breaks another) so the 2027 circuit starts from the
  2026 one.
- **Parceiros:** the six kinds as groups; add, edit, deactivate, delete, move up or down inside a
  kind; logo upload with preview.
- **Textos e fotos:** hero, "Quem somos" (with the "números" list), Onde estamos fields; each photo
  with preview and "Trocar foto". A link "Ver o site" opens the site in a new tab.
- **Seções:** one switch per section (M9-D5) with a one-line description of what it shows.

Every save shows "Salvo." and the screen says "O site atualiza em alguns segundos." Errors in pt-BR.
Loading, empty and error states on every list. 360 px and 44 px targets as everywhere in the panel.

## 5. API surface

Paths are relative to `/api`. Every route declares its Zod schemas and each response status.

**Management (session, `site.manage`)**

| Route | Behaviour |
|---|---|
| `GET /site/settings`, `PATCH /site/settings` | Read, edit the M9-D4/D5 fields → 200; 400 `invalid_url`, `text_too_long`, `too_many_numbers`; 403 |
| `GET /site/races?year=`, `POST /site/races`, `PATCH /site/races/:id`, `DELETE /site/races/:id` | Races of a year (default: the active year), create → 201, edit, delete → 204; 400 `invalid_url`; 404; 403 |
| `POST /site/races/copy-year { fromYear, toYear }` | Copy the races of a year to another empty year → 201 `{ items }`; 409 `year_not_empty`; 404 `year_empty` |
| `GET /site/partners`, `POST /site/partners`, `PATCH /site/partners/:id`, `DELETE /site/partners/:id`, `POST /site/partners/:id/move { direction }` | Partners by kind, create, edit (including `active`), delete, move within its kind → 200/201/204 |
| `POST /site/images` (multipart, one `file` and `purpose`: `hero`, `about`, `race`, `logo`) | M9-D8 pipeline → 201 `{ fileId, url }`; 400 `file_type_not_allowed`, `image_too_small`; 413 `file_too_large`; 429 (upload slots); 403 |

**Public (no session)**

| Route | Behaviour |
|---|---|
| `GET /public/site` | The home's data (M9-D11): `{ settings, foundation, sections, races, partners, news (3), events (4) }`; races of the active year only; sections hidden by the switches come back empty |
| `GET /public/posts?cursor=` | Public posts, newest first, 12 per page → 200 `{ items, nextCursor }` |
| `GET /public/posts/:id` | One public post with body tree and images → 200; 404 |
| `GET /public/media/:id` | Public image bytes (M9-D9) → 200; 404 |
| `GET /public/sitemap` | `{ posts: [{ id, updatedAt }] }` for the sitemap |

The public routes allow 300 requests a minute per address (the site's own server is the main
caller, answers are cacheable, and Next's cache keeps the real rate far lower).

**On the site (Next.js)**

| Route | Behaviour |
|---|---|
| `POST /api/revalidate` | Header `x-revalidate-secret` equal to `SITE_REVALIDATE_SECRET` (constant time) → `revalidateTag('site')` → 200; wrong or missing secret → 401, same body and timing |

New environment variables (API): `R2_PUBLIC_BUCKET` (required when the driver is `r2`),
`SITE_REVALIDATE_URL`, `SITE_REVALIDATE_SECRET` (both optional: unset means no call, for tests and
local development). Site: `API_INTERNAL_URL`, `SITE_REVALIDATE_SECRET`, `NEXT_PUBLIC_SITE_URL`.
Secrets live in environment variables and GitHub secrets only.

## 6. Schema (DBML v0.11, one migration, one PR, first)

- `site_settings` (single row, `id = 1`, CHECK): `active_circuit_year int`, `hero_headline`,
  `hero_subline`, `hero_image_file_id`, `about_text`, `about_image_file_id`, `about_numbers jsonb`
  (array of up to 4 `{ label, value }`, validated by Zod and a CHECK on the array length),
  `instagram_url`, `whatsapp`, `opening_hours`, `directions_note`, `map_url`, `show_races`,
  `show_about`, `show_partners`, `show_news`, `show_events` (booleans, default true).
- `site_races`: `id`, `circuit_year`, `title`, `race_date date`, `city`, `place`, `image_file_id`,
  `registration_url`, `note`, `created_at`, `updated_at`; index on `(circuit_year, race_date)`.
- `site_partners`: `id`, `kind` (enum above), `name`, `logo_file_id`, `link_url`, `position int`,
  `active bool`, timestamps; unique `(kind, position)` deferred, index on `(kind, position)`.
- Sample markers (M9-D22): `site_races.is_sample`, `site_partners.is_sample` and
  `site_settings.sample_content`, all `boolean not null default false`; panel-only, never public.
- `post_images.public_file_id uuid null` (unique, FK to `files`).
- `files.kind` already has `site_image`; its rules (JPEG, PNG, WEBP, 5 MB) are added in M9-D8.
  `files.bucket` records the public bucket's name for those rows.
- Seed: one `site_settings` row with `active_circuit_year` = the current year in Rio Verde and the
  five switches on.
- The photo and logo columns are nullable; the site hides what is empty.

## 7. Amendments to earlier specs

- **System spec §4.10:** the site is one page plus news, legal pages and the sitemap (Mateus,
  2026-12-11); "banners and quick links" become the races and the partners; the "quick links" idea
  is dropped.
- **System spec §5.2:** the public bucket is served through `GET /api/public/media/:id`, not by a
  bucket domain.
- **M8-D7:** the public copy of images (M9-D10) strips metadata.
- **DEV-289/290 (enrollment agreement):** the text links to `/privacidade` and `/termos`.

## 8. Tasks, order and interfaces

One issue is one branch is one small PR into `dev`. One backend and one frontend lane at a time.
The schema comes first, alone.

| # | Task | Blocked by | Model | Area | Done when |
|---|---|---|---|---|---|
| M9-0 | Land this spec and DBML v0.11 as docs | none | Haiku | agents | Spec and the system-spec amendments are in `dev` |
| M9-1 | Schema: `site_settings`, `site_races`, `site_partners`, `post_images.public_file_id`, seed row | M9-0 | Sonnet | api | Migration additive; DBML v0.11 |
| M9-2 | Public image pipeline: `site_image` rules, metadata stripping and re-encode, public bucket driver, `POST /site/images`, `GET /public/media/:id` | M9-1 | Opus | api | A JPEG with GPS EXIF comes out without it; SVG and fake types refused; 5 MB and size limits |
| M9-3 | Site management API: shared Zod and URL rules, settings, races (with copy-year), partners (with move), policy `site.manage`, audit | M9-1, M9-2 | Sonnet | api | Matrix tests, denied cases, https-only URLs, "database unchanged" on refusals |
| M9-4 | Public read API: `/public/site`, `/public/posts`, `/public/posts/:id`, `/public/sitemap`, rate limit, allowlist schemas; public copy and removal of post images (M9-D10) | M9-2, M9-3 | Opus | api | A private post, a deleted post and an athlete never appear; copy created and removed with the public flag |
| M9-5 | Revalidation sender: `afterCommit` hook on every trigger of M9-D12, timeout, logging | M9-3, M9-4 | Sonnet | api | Called once per change; a failing site never fails the write |
| M9-6 | Panel "Site": Corridas and Parceiros tabs | M9-3 | Sonnet | web | Create, edit, delete, copy year, reorder partners, previews |
| M9-7 | Panel "Site": Textos e fotos and Seções tabs, "Ver o site" | M9-3, M9-6 | Sonnet | web | Every field of M9-D4/D5 editable; coach has no entry |
| M9-8 | Site: layout, header, footer, home sections 1 to 7, fallback page, fonts, `next/image` setup, built with the design skills of M9-D23 | M9-4, M9-13 | Sonnet | site | Home renders from `/public/site`; 360 px; hidden sections absent |
| M9-9 | Site: `/novidades`, `/novidades/[id]`, legal pages (Markdown), sitemap, robots, metadata and JSON-LD, `POST /api/revalidate` | M9-4, M9-5, M9-8 | Sonnet | site | Tag revalidation works; secret check |
| M9-10 | Legal drafts: privacy policy and terms (pt-BR), linked from the footer and the enrollment form | M9-9 | Opus | site | Texts cover the data the system keeps; review note for the lawyer |
| M9-11 | E2E: management edits a race and a section in the panel and the site changes; a public post shows and a private one does not; a hidden section is gone; a coach has no "Site" entry | M9-7, M9-9 | Sonnet | web | Passes on mobile and desktop |
| DEV-289 / DEV-290 | Enrollment: one agreement (API and shared, then web) | none | Sonnet | api / web | As in their issues |
| M9-13 | Demo seed for the site (M9-D22): `db:seed:demo`, seed assets, idempotent, refuses in production | M9-2, M9-3 | Sonnet | api | Running it twice changes nothing the second time; staging shows a full site; production refuses |
| M9-12 | Infra, **needs-human**: create the public R2 bucket and keys for staging (and production later), set the new variables and the revalidation secret on the VPS | M9-5 | Haiku | infra | Staging serves the site with images |

Parallel lanes: backend M9-1 → 2 → 3 → 4 → 13 → 5 (DEV-289 can sit anywhere in it); M9-8 waits for M9-13 so the builder sees the full site; frontend M9-6 and 7
start when M9-3 is merged, M9-8 and 9 when M9-4 is merged (they may start earlier against the
generated client if route stubs land first). The E2E waits for both lanes.

## 9. Execution and agents

As in M8 §9: `task-intake` first; failing tests first, pasted in the PR; branch = issue ID; PR into
`dev`; no AI attribution; never merge; no waiting on CI (one PR query after the push); generated
client never merged by hand. M9-2 and M9-4 run `security-checklist` and `securitymaxxing:diff`
(public surface, file upload). The Tech Lead's mutation checks: the image pipeline (metadata gone,
type from bytes, size caps); the https-only URL rule; the public allowlist (a private post, an
unlisted athlete field); the `site.manage` policy; the revalidation hook (called once; a failure
does not fail the write); the copy and removal of post image copies; hidden sections on the site.

## 10. Definition of done

- Every route in §5 has integration tests including 401, 403/404 and "database unchanged" denied
  cases; the public routes have a test that fixes the exact response keys.
- No anti-goal of §2 is violated (the milestone review checks each one).
- CI green; `pnpm api:check` clean; M9-11 passes on mobile and desktop.
- The M7 and M8 suites pass unchanged.
- System spec, DBML v0.11 and the `ui-language-ptbr` glossary (Site, Corridas, Circuito, Etapa,
  Inscreva-se, Encerrada, Parceiros, Patrocinadores, Realização, Supervisão, Cronometragem, Seguro,
  Novidades, Onde estamos, Seções) updated.
- Hands-on checks (Lighthouse, a real phone, the map, the share preview) go to DEV-209.

## 11. Left to the builder

- The visual design inside M9-D17 and the sketch of §4.2: spacing, type scale, card and hero
  composition, the animation of each section. Mateus reviews the staging site and asks for
  adjustments; the polish pass is DEV-110.
- Image processing library (`sharp` is the expected choice; the issue adds the dependency and says
  why) and the exact re-encode quality.
- Exact Zod error codes beyond the ones listed, index names, and how the orphan upload purge works
  (an image uploaded and never saved must not stay in the bucket: reuse the M4 pattern if one
  exists, otherwise a daily purge of `site_image` files with no row pointing to them, older than 24
  hours).
- The initial content on the current site, for the M10 data load: the "Quem somos" text ("17 anos
  de atuação como Fundação Social"), the logos (Realização: JP and Prefeitura de Rio Verde
  Esportes; Patrocinadores: Açaíland, Machado, Hotel Bons Tempos, Imdor, Óticas Diniz, MedPrev;
  Supervisão: FGAt; Cronometragem: Crono Club; Seguro: Brasil Rio Corretora de Seguros), the Instagram `https://www.instagram.com/escolinhajp/` and the
  registration link of the 1ª Etapa of 2026 (Correagora). The client still has to send photos and
  the 2027 races.

## 12. Defaults approved with the spec (pt-BR)

Para o Mateus olhar. O que estiver certo, não precisa responder. Se quiser mudar algo, diga o
número.

1. **Uma página só, com 7 seções na mesma ordem.** Header e footer fixos. Gestão troca textos,
   fotos e links e esconde seções (menos o topo e "Onde estamos"). *Padrão: como descrito.*
2. **Corridas por ano.** Cada corrida tem etapa, data, cidade, local, banner, link de inscrição e
   observação. Um campo muda o ano mostrado no site e há um botão para copiar as corridas do ano
   anterior. Corrida que já passou aparece como "Encerrada"; sem link aparece "Inscrições em
   breve". *Padrão: como descrito.*
3. **Sem formulário de contato.** O site mostra telefone, WhatsApp, e-mail e Instagram como links.
   O formulário do site atual não envia nada hoje. *Padrão: sem formulário.*
4. **Sem cookies e sem estatísticas.** Por isso não há aviso de cookies. Se o cliente quiser saber
   quantas pessoas visitam, é uma decisão futura (e traria o aviso). *Padrão: nada de rastreio.*
5. **Mapa incorporado e carregado só quando a pessoa chega perto dele**, com link "Abrir no Google
   Maps". A política de privacidade avisa que o mapa carrega código do Google. *Padrão: mapa
   incorporado. A alternativa é só o link, mais leve e sem Google na página.*
6. **Fotos do site perdem os dados escondidos** (localização, câmera) e nunca guardamos o original.
   SVG não é aceito. *Padrão: como descrito.*
7. **Novidades do site são os posts marcados como "Público" no Mural**, sem nome do autor, sem
   curtidas e sem comentários. *Padrão: como descrito.*
8. **Textos de privacidade e termos escritos agora com IA** e revisados por advogado antes de ir ao
   ar (item de M10). *Padrão: como combinado em 09/12.*
9. **O endereço `escolinhajp.com.br` só troca para o site novo no fim (M10).** Até lá, o site novo
   roda no endereço de teste. *Padrão: como descrito.*
10. **Você precisa criar um segundo bucket (pasta pública) no Cloudflare R2**, para as imagens do
    site, e me passar as chaves quando a issue de infraestrutura chegar. *Padrão: issue
    "needs-human".*
