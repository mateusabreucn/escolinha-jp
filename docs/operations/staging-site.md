# Staging: public site and revalidation (M9)

One-time setup (about 15 minutes) before promoting M9 to staging (DEV-310). At the end, the
staging public site (`https://hml.mateusdev.io`) talks to the API over the shared `proxy` Docker
network using unique aliases (`escolinha-staging-api` and `escolinha-staging-site`), stays exempt
from the 300/min public rate limit, revalidates on demand with a shared secret, and emits staging
canonical URLs instead of production ones.

Three places are involved. Each step says which one:

- **Browser**: GitHub (`Settings` and `Actions`) and Cloudflare (`https://dash.cloudflare.com`).
- **VPS**: the server, over `ssh` as your sudo-capable admin user (not the `deploy` user).
- **Laptop**: your own computer, in a clone of this repository.

## Why this order

M9 adds variables that the build and the staging API refuse to run without:

- The public site URL is **not** part of any image. The panel container serves it at runtime as
  `/config.json` and the site container reads it as `NEXT_PUBLIC_SITE_URL`, both from
  `VITE_PUBLIC_SITE_URL` in the environment's `.env`. One image therefore runs in staging and in
  production (`deploy.yml` never rebuilds an existing tag). See "Public site URL at runtime" below.
- `SITE_REVALIDATE_URL` and `SITE_REVALIDATE_SECRET` (at least 24 characters) are required together
  when `APP_ENV` is `staging` or `production`. If either is missing, the migrate step refuses to
  start and the old staging stack keeps running untouched.
- `compose.staging.yml` also refuses to start the `web` and `site` containers if
  `VITE_PUBLIC_SITE_URL` is missing from `/opt/escolinha/staging/.env`, and the `site` container if
  `SITE_REVALIDATE_SECRET` is.

Because the build and migrate steps validate these upfront, you configure GitHub, update the VPS
`.env`, and copy the new `compose.staging.yml` from your laptop (the VPS has no clone of the
repository) **before** promoting. Anytime `/opt/escolinha/staging/compose.yml` changes, you must
also apply it with `deploy.sh` so every container moves to the new networks together before running
any one-off job such as the demo seed.

How the two containers talk, so the steps make sense:

- Both `api` and `site` attach unique aliases (`escolinha-staging-api` and `escolinha-staging-site`)
  to the external `proxy` network only. They never use bare names like `api` or `site`, which could
  resolve to another stack sharing `proxy` (for example, the future production stack).
- Because `site` connects to `http://escolinha-staging-api:3000` over `proxy`, its source IP falls
  inside `TRUSTED_PROXY_CIDR` (the `proxy` subnet). The API exempts that range from the 300/min
  public rate limit while still rate-limiting external visitors individually via `X-Forwarded-For`.

## Before you start

- The M4 file storage setup (`docs/operations/staging-files.md`) is already complete, and the R2
  public bucket `escolinha-staging-public` exists with the API token scoped to both
  `escolinha-staging-files` and `escolinha-staging-public`.
- The M9 pull requests you want on staging are merged into `dev`, and CI on `dev` is green.

## 1. Remove the old GitHub repository variable (browser, optional)

Before DEV-319 the panel image was built with the site URL. It is not any more, so the GitHub
repository variable `VITE_PUBLIC_SITE_URL` is unused.

1. Open the repository on GitHub → **Settings** → **Secrets and variables** → **Actions**.
2. Click the **Variables** tab.
3. If `VITE_PUBLIC_SITE_URL` is listed, delete it. Nothing else reads it. Leaving it does no harm.

**Success:** `VITE_PUBLIC_SITE_URL` no longer appears under **Repository variables**.

**Why:** the value now lives only in the VPS `.env` (step 3), next to the other per-environment
settings, so the same image can be promoted from staging to production.

## 2. Check the `proxy` network subnet and generate the secret (VPS)

First, confirm the subnet of the external `proxy` Docker network:

```bash
docker network inspect proxy --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}'
```

**Success:** prints a private Docker CIDR such as `172.18.0.0/16` (wide enough to hold Caddy, the
API and the site container — never a `/32` or `127.0.0.0/8`). Confirm it matches
`TRUSTED_PROXY_CIDR` in `/opt/escolinha/staging/.env`.

Next, generate a 48-character random hex secret for on-demand revalidation:

```bash
openssl rand -hex 24
```

**Success:** prints 48 lower-case hex characters (for example, `9f2c...`). Copy it into your
password manager now; you will paste it into `/opt/escolinha/staging/.env` in the next step.

**Why:** the API sends this value in the `x-revalidate-secret` header when management updates public
content, and the site verifies it in constant time. The API refuses to start in staging or
production if the secret is shorter than 24 characters.

## 3. Update the staging `.env` (VPS)

Keep a backup copy of `.env` first so you can roll back:

```bash
sudo cp -p /opt/escolinha/staging/.env /opt/escolinha/staging/.env.bak-$(date +%Y%m%d)
sudo nano /opt/escolinha/staging/.env
```

Leave the existing lines as they are. Add or update these lines at the end
(`deploy/staging.env.example` has the same block with comments):

```bash
R2_PUBLIC_BUCKET=escolinha-staging-public
SITE_REVALIDATE_URL=http://escolinha-staging-site:3100/api/revalidate
SITE_REVALIDATE_SECRET=...            # the 48-char hex output from step 2
VITE_PUBLIC_SITE_URL=https://hml.mateusdev.io
```

Save with `Ctrl+O`, `Enter`, then `Ctrl+X`.

| Variable                 | Why it matters                                                                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `R2_PUBLIC_BUCKET`       | Public site images bucket (separate from `R2_FILES_BUCKET`). Required when `STORAGE_DRIVER=r2`.                                                     |
| `SITE_REVALIDATE_URL`    | Where the API posts cache-invalidation requests. Uses the unique `proxy` alias `escolinha-staging-site`, never bare `site`.                         |
| `SITE_REVALIDATE_SECRET` | Shared secret between `api` and `site` (at least 24 characters). Never logged or committed.                                                         |
| `VITE_PUBLIC_SITE_URL`   | Public site URL, read at runtime. The panel serves it as `/config.json` (links to the Terms and Policy) and the `site` gets it as `NEXT_PUBLIC_SITE_URL` (canonical links, Open Graph, sitemap, JSON-LD). Must change to `https://escolinhajp.com.br` in prod. |

Check the file **without printing the secret**:

```bash
sudo grep -oE '^(TRUSTED_PROXY_CIDR|R2_PUBLIC_BUCKET|SITE_REVALIDATE_URL|SITE_REVALIDATE_SECRET|VITE_PUBLIC_SITE_URL)=' /opt/escolinha/staging/.env | sort | uniq -c
sudo grep -cx 'SITE_REVALIDATE_URL=http://escolinha-staging-site:3100/api/revalidate' /opt/escolinha/staging/.env
sudo grep -cx 'VITE_PUBLIC_SITE_URL=https://hml.mateusdev.io' /opt/escolinha/staging/.env
sudo awk -F= '/^SITE_REVALIDATE_SECRET=/{print length($2) >= 24 ? "ok" : "too-short"}' /opt/escolinha/staging/.env
sudo stat -c '%U %a' /opt/escolinha/staging/.env
```

**Success:**

- The first command prints each name once (`1`):

  ```
        1 R2_PUBLIC_BUCKET=
        1 SITE_REVALIDATE_SECRET=
        1 SITE_REVALIDATE_URL=
        1 TRUSTED_PROXY_CIDR=
        1 VITE_PUBLIC_SITE_URL=
  ```

- The next two commands each print `1`.
- The `awk` command prints `ok`.
- The last command prints `root 600`.

## 4. Copy `compose.staging.yml` from laptop to VPS (laptop, then VPS)

The VPS has **no clone** of this repository, and `/opt/escolinha/staging/compose.yml` is root-owned
so CI never overwrites it. Export the file from `origin/dev` on your **laptop** and send it with
`scp`:

```bash
git fetch origin
git show origin/dev:deploy/compose.staging.yml > /tmp/compose.staging.yml
scp /tmp/compose.staging.yml <admin-user>@<vps-host>:/tmp/compose.staging.yml
rm /tmp/compose.staging.yml
```

**Success:** `scp` prints `compose.staging.yml 100%` (with the file size) and exits `0`.

Next, install it on the **VPS** as root-owned `/opt/escolinha/staging/compose.yml` and remove the
temporary copy:

```bash
sudo install -o root -g root -m 644 /tmp/compose.staging.yml /opt/escolinha/staging/compose.yml
rm -f /tmp/compose.staging.yml
sudo stat -c '%U:%G %a %n' /opt/escolinha/staging/compose.yml
```

**Success:** prints `root:root 644 /opt/escolinha/staging/compose.yml`.

Validate the installed file with `docker compose config` on the **VPS**:

```bash
TAG=$(sudo cat /opt/escolinha/staging/.deployed)
sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml --env-file /opt/escolinha/staging/.env config >/dev/null
echo "exit=$?"
```

**Success:** prints `exit=0` with no errors. (Piping to `/dev/null` keeps `SITE_REVALIDATE_SECRET`
and `POSTGRES_PASSWORD` off your screen.)

## 5. Optional local build check (laptop)

Before promoting, you can verify `web.Dockerfile` builds cleanly from the repository root (it needs
no site URL: that is a runtime setting):

```bash
git fetch origin
git switch --detach origin/dev
docker build -f deploy/docker/web.Dockerfile -t escolinha-web:check .
echo "exit=$?"
docker rmi escolinha-web:check
git switch -
```

**Success:** the build finishes with `naming to docker.io/library/escolinha-web:check` and prints
`exit=0`.

## 6. Promote to staging (browser)

GitHub → **Actions** → **promote** → **Run workflow** → `target = staging` → **Run workflow**.

**Success:** both jobs (`fast-forward` and `deploy`) turn green. On your **laptop**, check:

```bash
curl -s https://app-hml.mateusdev.io/api/health
curl -sI https://hml.mateusdev.io | head -n 5
curl -s https://hml.mateusdev.io/sitemap.xml | head -n 10
```

- `/api/health` prints `"status":"ok"` and `"db":"ok"`, with `commit` matching the promoted SHA.
- `https://hml.mateusdev.io` responds `HTTP/2 200`.
- `sitemap.xml` lists `https://hml.mateusdev.io` URLs (not `https://escolinhajp.com.br`).

If the workflow fails before deployment, check the message:

| Message                                                              | Where it failed | What to fix                                                                            |
| -------------------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------- |
| `SITE_REVALIDATE_URL: required when APP_ENV is staging`              | `migrate` step  | Add `SITE_REVALIDATE_URL` in step 3.                                                   |
| `SITE_REVALIDATE_SECRET: required when APP_ENV is staging`           | `migrate` step  | Add `SITE_REVALIDATE_SECRET` in step 3.                                                |
| `SITE_REVALIDATE_SECRET: must be at least 24 characters ...`         | `migrate` step  | Replace it with a value from `openssl rand -hex 24` (step 2).                          |
| `TRUSTED_PROXY_CIDR: must be a non-loopback CIDR wide enough ...`    | `migrate` step  | Set `TRUSTED_PROXY_CIDR` to the `proxy` subnet from step 2 (for example `172.18.0.0/16`). |

Fix the issue and re-run **deploy** (Actions → **deploy**, same SHA).

## 7. Apply the new `compose.yml` (VPS)

> **Warning:** do **not** run the demo seed (`docs/operations/staging-demo-seed.md`) before this
> step. Running `seed-demo` against a newly copied `compose.yml` recreates `postgres` on the new
> `db` network while `api` stays on the old networks: `/api/health` returns `"db":"error"`, the
> panel cannot verify sessions, and the site stays empty until `deploy.sh` runs.

Whenever `/opt/escolinha/staging/compose.yml` was installed or updated on the VPS (for example, if
you copied it after step 6 or on a later `compose.staging.yml` change), redeploy the stack with
`deploy.sh` using the SHA currently recorded in `/opt/escolinha/staging/.deployed`:

```bash
SHA=$(sudo cat /opt/escolinha/staging/.deployed)
sudo /opt/escolinha/bin/deploy.sh staging "$SHA"
```

If every container is already healthy on `$SHA`, `deploy.sh` prints `already deployed staging <sha>`
and exits without running `docker compose up`. If you updated `compose.yml` **after** step 6 and
need `deploy.sh` to recreate the stack on the new networks for the same SHA, clear the marker first
and run it again:

```bash
sudo rm -f /opt/escolinha/staging/.deployed
sudo /opt/escolinha/bin/deploy.sh staging "$SHA"
```

**Success:**

- `deploy.sh` ends with `deployed staging <sha>` (or `already deployed staging <sha>` when step 6
  already ran with the new `compose.yml`).
- On the **VPS**, every service reports healthy:

  ```bash
  sudo IMAGE_TAG="$SHA" docker compose -f /opt/escolinha/staging/compose.yml ps
  ```

  `postgres`, `api`, `web` and `site` all show `Up ... (healthy)`.

- On your **laptop**, `/api/health` confirms the API can reach Postgres on the new `db` network:

  ```bash
  curl -s https://app-hml.mateusdev.io/api/health
  ```

  Prints JSON with `"status":"ok"` and `"db":"ok"`.

## 8. Verify rate-limit exemption and revalidation (VPS and laptop)

Run these checks after step 7 turns green. None of the commands prints any secret.

### 8a. 301 requests from `site` to `api` give no 429 (VPS)

```bash
TAG=$(sudo cat /opt/escolinha/staging/.deployed)
sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml exec -T site \
  node -e '
    (async () => {
      const counts = {};
      for (let i = 0; i < 301; i++) {
        const res = await fetch("http://escolinha-staging-api:3000/api/public/site");
        counts[res.status] = (counts[res.status] || 0) + 1;
      }
      console.log(counts);
      if (counts[429]) process.exit(1);
    })();
  '
```

**Success:** prints `{ '200': 301 }` and exits `0` (no `429`).

**Why:** the public rate limit is 300 requests per minute per client IP. Reaching 301 without a
`429` proves that `escolinha-staging-site` reached `escolinha-staging-api` over the `proxy` network
and that its IP is inside `TRUSTED_PROXY_CIDR`.

### 8b. Wrong secret answers 401, right secret answers 200 (VPS and laptop)

First, run the internal check on the **VPS** inside the `api` container so it reads
`SITE_REVALIDATE_URL` and `SITE_REVALIDATE_SECRET` from the container environment without putting
the secret in your shell history:

```bash
TAG=$(sudo cat /opt/escolinha/staging/.deployed)
sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml exec -T api \
  node -e '
    (async () => {
      const url = process.env.SITE_REVALIDATE_URL;
      const body = JSON.stringify({ tags: ["public-site"] });
      const wrong = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-revalidate-secret": "wrong-secret" },
        body,
      });
      const right = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-revalidate-secret": process.env.SITE_REVALIDATE_SECRET,
        },
        body,
      });
      console.log({ wrong: wrong.status, right: right.status });
      if (wrong.status !== 401 || right.status !== 200) process.exit(1);
    })();
  '
```

**Success:** prints `{ wrong: 401, right: 200 }` and exits `0`.

**Why:** confirms that the `api` container reaches `escolinha-staging-site` over `proxy`, that
unauthenticated calls are rejected with `401`, and that the shared secret matches on both
containers.

You can also verify from your **laptop** that external unauthenticated calls to `/api/revalidate`
are rejected. Always target the **site host** (`https://hml.mateusdev.io/api/revalidate`), never
the panel host (`https://app-hml.mateusdev.io/api/revalidate`):

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://hml.mateusdev.io/api/revalidate \
  -H 'content-type: application/json' \
  -H 'x-revalidate-secret: wrong-secret' \
  -d '{"tags":["public-site"]}'
```

**Success:** prints `401`.

**Why:** in `deploy/caddy/escolinha-staging.caddy`, the panel host (`app-hml.mateusdev.io`) routes
every `/api/*` request to the Fastify API (`escolinha-staging-api:3000`), while the site host
(`hml.mateusdev.io`) proxies to Next.js (`escolinha-staging-site:3100`), which owns
`/api/revalidate`.

## Afterwards

- **Rotate `SITE_REVALIDATE_SECRET`:** generate a new value with `openssl rand -hex 24`, update
  `/opt/escolinha/staging/.env`, and recreate both containers so they pick up the new secret
  together:

  ```bash
  TAG=$(sudo cat /opt/escolinha/staging/.deployed)
  sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml up -d --force-recreate api site
  ```

  Then re-run step 8b.
- **Undo the `.env` change:** `sudo cp -p /opt/escolinha/staging/.env.bak-<date> /opt/escolinha/staging/.env`,
  then re-run **deploy** with the previous SHA.
- **Production cutover (M10):** set `VITE_PUBLIC_SITE_URL=https://escolinhajp.com.br` in the
  production `.env` (no image is rebuilt and no GitHub variable is involved), use unique production `proxy` aliases
  (`escolinha-prod-api` and `escolinha-prod-site`), and generate a fresh `SITE_REVALIDATE_SECRET`
  (never reuse the staging secret).

## Public site URL at runtime

One image runs in every environment, so the public site URL is a setting of the running containers,
never of the build (DEV-319).

| Environment | Where it is set                                            | Value                       |
| ----------- | ---------------------------------------------------------- | --------------------------- |
| Dev, tests  | Nowhere: the panel falls back to `http://localhost:3100`   | `http://localhost:3100`     |
| Staging     | `VITE_PUBLIC_SITE_URL` in `/opt/escolinha/staging/.env`    | `https://hml.mateusdev.io`  |
| Production  | The same variable in the production `.env` (M10, phase F) | `https://escolinhajp.com.br` |

How it reaches the browser:

- **Panel.** `compose` passes it to the `web` container as `PUBLIC_SITE_URL`. `web.Caddyfile`
  answers `/config.json` with `{"siteUrl":"<value>"}` (never cached) and the panel reads it before
  its first render. A missing, malformed or non-`https` value is ignored and the panel falls back to
  `http://localhost:3100`, never to another scheme such as `javascript:`.
- **Site.** The container gets it as `NEXT_PUBLIC_SITE_URL`. Every page is rendered on request
  (`force-dynamic`) and the variable is not set while the image is built, so Next.js reads it when
  the page is served. Do **not** add it to `site.Dockerfile` as a build argument or environment
  variable: Next.js would then inline it into the build and the image would be stuck on one domain.

**Check it (laptop):**

```bash
curl -s https://app-hml.mateusdev.io/config.json
curl -s -A Googlebot https://hml.mateusdev.io/termos | grep -o '<link rel="canonical"[^>]*>'
curl -s https://hml.mateusdev.io/sitemap.xml | grep -o '<loc>[^<]*</loc>' | head -n 2
```

**Success:** the first command prints `{"siteUrl":"https://hml.mateusdev.io"}`. The second prints
`<link rel="canonical" href="https://hml.mateusdev.io/termos"/>`. The third lists
`https://hml.mateusdev.io/` URLs. In production the same commands (on the production hosts) show
`https://escolinhajp.com.br`. After changing the value in `.env`, recreate the containers so they
read it: `sudo IMAGE_TAG="$(sudo cat /opt/escolinha/staging/.deployed)" docker compose -f /opt/escolinha/staging/compose.yml up -d --force-recreate web site`.

**Check the same image with two values (laptop, needs Docker):**

```bash
docker build -f deploy/docker/web.Dockerfile -t escolinha-web:check .
for url in https://hml.mateusdev.io https://escolinhajp.com.br; do
  docker run -d --rm --name web-check -p 127.0.0.1:8099:8080 -e PUBLIC_SITE_URL="$url" escolinha-web:check >/dev/null
  sleep 2; curl -s http://127.0.0.1:8099/config.json; echo
  docker stop web-check >/dev/null
done
```

**Success:** it prints `{"siteUrl":"https://hml.mateusdev.io"}` and then
`{"siteUrl":"https://escolinhajp.com.br"}`: the same image, two answers.
