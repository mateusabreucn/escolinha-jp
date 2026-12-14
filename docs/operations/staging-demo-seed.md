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
  headline, the "Quem somos" text and four numbers, the four circuit races for next year, and all
  six partner/sponsor groups with logos. The public site never displays sample markers.
- **Panel** (`https://app-hml.mateusdev.io` → **Site**): sign in as management or admin and open
  the **Site** area. Invented demo entries carry the **"Exemplo"** badge (the sample-content
  notice on the general settings screen, the four sample races under **Corridas**, and the sample
  partner under **Parceiros**). Real partners imported from `escolinhajp.com.br` have no badge.
  Editing or replacing a sample item in the panel clears its badge.
