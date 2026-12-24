# Staging: running the demo site seed (M9)

Manual one-off command to populate the staging public site with demo content (hero, "Quem somos",
four sample street races for the next circuit year, and six partner groups with logos).

The demo seed is **never** run by `deploy.sh` or on API start-up. It is idempotent and fills only
empty fields and empty collections, so re-running it never overwrites content that management has
already edited.

## Safety guards

Before touching the database or object storage, `dist/db/seed-demo.js` checks two guards and exits
non-zero if either fails:

1. `APP_ENV` must be **explicitly** set to `development`, `test` or `staging`. Unset, empty,
   `production` or any other value is refused.
2. When `STORAGE_DRIVER=r2`, both `R2_FILES_BUCKET` and `R2_PUBLIC_BUCKET` are checked: if either
   bucket name contains `prod` (case-insensitive), the seed refuses to run. The public bucket name
   does not have to be a specific string — it only has to avoid the word `prod` and match the
   bucket your R2 token is scoped to.

Before writing anything, the script prints the environment and storage target it is about to fill.

## Where to run it

- **Laptop**: your own computer, in a clone of this repository (only if
  `/opt/escolinha/staging/compose.yml` still needs to be copied to the VPS).
- **VPS**: over `ssh` as your sudo-capable admin user (not the `deploy` user).

## Before you start

> **Warning:** run the demo seed **only after** the new `compose.yml` has been applied with
> `sudo /opt/escolinha/bin/deploy.sh staging <sha>` (`docs/operations/staging-site.md`, step 7).
> Running `seed-demo` first recreates `postgres` on the new `db` network while `api` stays on the
> old networks: `/api/health` returns `"db":"error"`, the panel cannot verify sessions, and the site
> stays empty until `deploy.sh` runs.

- Staging is deployed with an API image that includes DEV-311, all services are healthy, and
  `curl -s https://app-hml.mateusdev.io/api/health` prints `"status":"ok"` and `"db":"ok"`.
- `/opt/escolinha/staging/.env` has valid R2 settings (`STORAGE_DRIVER=r2`, `R2_FILES_BUCKET`, and
  `R2_PUBLIC_BUCKET` — for example `escolinha-staging-public`; the public bucket name only has to
  avoid the word `prod` and match your R2 token).
- `/opt/escolinha/staging/compose.yml` is up to date with `deploy/compose.staging.yml` (which
  defines the `seed-demo` profile). The VPS has **no clone** of this repository; if you have not
  copied `compose.staging.yml` since DEV-311 was merged, send it from your **laptop** first:

  ```bash
  git fetch origin
  git show origin/dev:deploy/compose.staging.yml > /tmp/compose.staging.yml
  scp /tmp/compose.staging.yml <admin-user>@<vps-host>:/tmp/compose.staging.yml
  rm /tmp/compose.staging.yml
  ```

  **Success:** `scp` prints `compose.staging.yml 100%` (with the file size) and exits `0`.

  Then install it on the **VPS** and apply it with `deploy.sh` before running the seed:

  ```bash
  sudo install -o root -g root -m 644 /tmp/compose.staging.yml /opt/escolinha/staging/compose.yml
  rm -f /tmp/compose.staging.yml
  sudo stat -c '%U:%G %a %n' /opt/escolinha/staging/compose.yml
  ```

  **Success:** prints `root:root 644 /opt/escolinha/staging/compose.yml`.

  Apply the new `compose.yml` on the **VPS** (clearing `.deployed` so `deploy.sh` recreates every
  container on the new networks for the current SHA):

  ```bash
  SHA=$(sudo cat /opt/escolinha/staging/.deployed)
  sudo rm -f /opt/escolinha/staging/.deployed
  sudo /opt/escolinha/bin/deploy.sh staging "$SHA"
  ```

  **Success:** finishes with `deployed staging <sha>`, and
  `curl -s https://app-hml.mateusdev.io/api/health` prints `"status":"ok"` and `"db":"ok"`.

## Run the demo seed (VPS)

```bash
TAG=$(sudo cat /opt/escolinha/staging/.deployed)
sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml --profile seed-demo run --rm seed-demo
```

The `seed-demo` service reads `/opt/escolinha/staging/.env`, waits for `postgres` to be healthy,
connects to `db` and `internal` (so it can reach Postgres and R2 without joining the Caddy `proxy`
network), and removes its container when finished (`--rm`).

## Expected output

First run against an empty site:

```text
seed:demo: target APP_ENV=staging, storage=r2 (files=escolinha-staging-files, public=escolinha-staging-public)
seed:demo: done (foundation=updated, settings=updated, races=4, partners=12, images=18)
```

Second run (idempotent — nothing changes):

```text
seed:demo: target APP_ENV=staging, storage=r2 (files=escolinha-staging-files, public=escolinha-staging-public)
seed:demo: done (foundation=unchanged, settings=unchanged, races=0, partners=0, images=0)
```

If foundation settings were already filled by `db:seed` or management edits, `foundation=unchanged`
is normal; only blank fields are filled.

## Check the result

- **Public site** (`https://hml.mateusdev.io`): open the homepage and confirm the hero photo and
  headline, the "Quem somos" text and its number (4 etapas), the four circuit races for next year,
  and all six partner/sponsor groups with logos. The public site never displays sample markers.
- **Panel** (`https://app-hml.mateusdev.io` → **Site**): sign in as management or admin and open
  the **Site** area. Invented demo entries carry the **"Exemplo"** badge (the sample-content
  notice on the general settings screen, the four sample races under **Corridas**, and the sample
  partner under **Parceiros**). Real partners imported from `escolinhajp.com.br` have no badge.
  Editing or replacing a sample item in the panel clears its badge.

## Replace the content by hand (after DEV-355)

The seed fills only what is empty. Staging was seeded before DEV-355, so running the seed again
**changes nothing there**: the old photos, partner names and numbers stay until someone edits them in
the panel. That is on purpose (the seed can never overwrite what management typed), and it is why
these steps are done by hand, once.

**Where:** everything below happens in the **browser on your laptop**, in the panel. There is no
command to run and nothing to do on the VPS.

**Before you start**

1. The pull request of DEV-355 is merged and deployed to staging. With the old version online the new
   photos would be cropped by the old layout.
2. You have the six photos on your laptop, in `/home/dev-unirv/dev-355-phase2/imagens-para-o-hub/`.
   They are real photos from the current site, already in the accepted format and size (JPEG, PNG or
   WebP, up to 5 MB, at least 100 px). If the folder is gone, the same photos are in this repository, in
   `apps/api/seed-assets/demo/` (`hero.jpg`, `about.jpg` and `races/etapa-1.jpg` to `etapa-4.jpg`).
3. Open `https://app-hml.mateusdev.io`, sign in as management or admin and choose **Site** in the
   menu. **Success:** you see four tabs: **Corridas**, **Parceiros**, **Textos e fotos**, **Seções**.

### 1. Texts, photos and the number (tab "Textos e fotos")

1. Under **Topo**, in **Subtítulo**, type:
   `Formação de atletas e cidadãos pelo esporte e o Circuito de Corridas de Rua da Escolinha JP.`
2. Still under **Topo**, in **Foto principal**, choose **Trocar foto** and pick
   `1-topo-corredora.jpg`. **Success:** the preview shows the runner.
3. Under **Quem somos**, in **Foto de Quem somos**, choose **Trocar foto** and pick
   `2-quem-somos-equipe.jpg`. **Success:** the preview shows the team with raised arms.
4. In the list of numbers, choose **Remover** on every number the foundation has not confirmed. Keep,
   or create with **Adicionar número**, only this one: value `4`, description
   `etapas no Circuito de Corridas de Rua`. The 17 years stay in the text, where they have their
   context.
5. Choose **Salvar** at the end of the page. **Success:** the message "Salvo." appears. Until you save,
   the site does not change, even though the preview does.

### 2. The four races (tab "Corridas")

For each race choose **Editar**, then **Trocar banner**, pick the file and choose **Salvar**.

| Race     | File                                | Observação                                    |
| -------- | ----------------------------------- | --------------------------------------------- |
| 1ª Etapa | `3-corrida-1a-etapa-largada.jpg`    | `Percursos e horários na página de inscrição` |
| 2ª Etapa | `4-corrida-2a-etapa-calcada.jpg`    | `Inscrições abrem perto da data da prova`     |
| 3ª Etapa | `5-corrida-3a-etapa-estrada.jpg`    | leave as it is                                |
| 4ª Etapa | `6-corrida-4a-etapa-medalha.jpg`    | leave as it is                                |

**Success:** the card shows the new photo and loses the **Exemplo** badge. The badge only means "nobody
has edited this yet": the dates and places are still samples until the foundation confirms them.

The top of the site always announces the **next** race by itself: title, date and, when the race has a
**Link de inscrição**, the "Inscreva-se" button. Without a link it says "Inscrições em breve".

### 3. The partner names (tab "Parceiros")

The name is what a screen reader says in place of the logo, so it must match the logo. Choose
**Editar** on each one, correct **Nome** and choose **Salvar**. The logos do not change.

| Group          | Name on staging today | Correct name                      |
| -------------- | --------------------- | --------------------------------- |
| Patrocinadores | Açaí Land             | `Açaíland`                        |
| Patrocinadores | Bons Tempos           | `Hotel Bons Tempos`               |
| Patrocinadores | Diniz                 | `Óticas Diniz`                    |
| Patrocinadores | Med                   | `MedPrev`                         |
| Cronometragem  | Cronometragem         | `Crono Club`                      |
| Seguro         | Brasil Seguros        | `Brasil Rio Corretora de Seguros` |

**Apoio Esportivo Local**, in the group Parceiros, is an invented sample. Choose **Desativar** on it if
it should not appear. **Success:** the list shows the new names; the site shows the same logos.

### 4. Check the site

Open `https://hml.mateusdev.io` on your phone and on the laptop. The site updates a few seconds after
each save; reload once if you still see the old photo.

**Success:** the first screen shows the runner, the next race, its date and "Inscreva-se" without
scrolling; "Quem somos" shows the team and only the number 4; "Ler a história completa" opens the rest
of the text.

### Choosing other photos later

The site crops each photo by itself and never puts text on top of it, so no editing is needed.

- **Topo:** a wide photo, 1600 px or more. The crop keeps the **right** side and the upper part, so the
  person should be in the middle or on the right.
- **Quem somos:** a wide photo of the group, 800 px or more.
- **Corridas:** any photo with the subject in the middle: a phone shows it as a square.
