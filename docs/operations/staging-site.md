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

- `VITE_PUBLIC_SITE_URL` is checked by `web.Dockerfile` before building the panel image. If the
  GitHub repository variable is missing or does not start with `https://`, the `images` job fails
  instead of baking `http://localhost:3100` into the panel.
- `SITE_REVALIDATE_URL` and `SITE_REVALIDATE_SECRET` (at least 24 characters) are required together
  when `APP_ENV` is `staging` or `production`. If either is missing, the migrate step refuses to
  start and the old staging stack keeps running untouched.
- `compose.staging.yml` also refuses to start the `site` container if `SITE_REVALIDATE_SECRET` or
  `VITE_PUBLIC_SITE_URL` is missing from `/opt/escolinha/staging/.env`.

Because the build and migrate steps validate these upfront, you configure GitHub and the VPS `.env`
**before** promoting.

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

## 1. Set the GitHub repository variable (browser)

1. Open the repository on GitHub → **Settings** → **Secrets and variables** → **Actions**.
2. Click the **Variables** tab (not **Secrets** — this URL is public).
3. Click **New repository variable**:
   - **Name:** `VITE_PUBLIC_SITE_URL`
   - **Value:** `https://hml.mateusdev.io`
4. Click **Add variable**.

**Success:** `VITE_PUBLIC_SITE_URL` appears under **Repository variables** with the value
`https://hml.mateusdev.io`.

**Why:** `.github/workflows/deploy.yml` passes `vars.VITE_PUBLIC_SITE_URL` as a build arg to
`deploy/docker/web.Dockerfile`, which bakes it into the panel's "Ver o site" link and enrollment
terms links. If it is empty or uses `http://`, the image build fails immediately.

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

## 3. Update the staging `.env` and `compose.yml` (VPS)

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
| `VITE_PUBLIC_SITE_URL`   | Passed to `site` as `NEXT_PUBLIC_SITE_URL` for canonical links, Open Graph, sitemap and JSON-LD. Must change to `https://escolinhajp.com.br` in prod. |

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

Also ensure `/opt/escolinha/staging/compose.yml` matches the latest `deploy/compose.staging.yml`
from the repository, then validate it with `docker compose config`:

```bash
TAG=$(sudo cat /opt/escolinha/staging/.deployed)
sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml --env-file /opt/escolinha/staging/.env config >/dev/null
echo "exit=$?"
```

**Success:** prints `exit=0` with no errors. (Piping to `/dev/null` keeps `SITE_REVALIDATE_SECRET`
and `POSTGRES_PASSWORD` off your screen.)

## 4. Optional local build check (laptop)

Before promoting, you can verify `web.Dockerfile` builds cleanly with the staging URL from the
repository root:

```bash
git fetch origin
git switch --detach origin/dev
docker build -f deploy/docker/web.Dockerfile --build-arg VITE_PUBLIC_SITE_URL=https://hml.mateusdev.io -t escolinha-web:check .
echo "exit=$?"
docker rmi escolinha-web:check
git switch -
```

**Success:** the build finishes with `naming to docker.io/library/escolinha-web:check` and prints
`exit=0`.

## 5. Promote to staging (browser)

GitHub → **Actions** → **promote** → **Run workflow** → `target = staging` → **Run workflow**.

**Success:** both jobs (`fast-forward` and `deploy`) turn green. On your **laptop**, check:

```bash
curl -s https://app-hml.mateusdev.io/api/health
curl -sI https://hml.mateusdev.io | head -n 5
curl -s https://hml.mateusdev.io/sitemap.xml | head -n 10
```

- `/api/health` prints `"status":"ok"` with `version` matching the promoted SHA.
- `https://hml.mateusdev.io` responds `HTTP/2 200`.
- `sitemap.xml` lists `https://hml.mateusdev.io` URLs (not `https://escolinhajp.com.br`).

If the workflow fails before deployment, check the message:

| Message                                                              | Where it failed | What to fix                                                                            |
| -------------------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------- |
| `ERROR: VITE_PUBLIC_SITE_URL must be an https:// URL`                | `images` job    | Set repository variable `VITE_PUBLIC_SITE_URL` in step 1 to `https://hml.mateusdev.io`. |
| `SITE_REVALIDATE_URL: required when APP_ENV is staging`              | `migrate` step  | Add `SITE_REVALIDATE_URL` in step 3.                                                   |
| `SITE_REVALIDATE_SECRET: required when APP_ENV is staging`           | `migrate` step  | Add `SITE_REVALIDATE_SECRET` in step 3.                                                |
| `SITE_REVALIDATE_SECRET: must be at least 24 characters ...`         | `migrate` step  | Replace it with a value from `openssl rand -hex 24` (step 2).                          |
| `TRUSTED_PROXY_CIDR: must be a non-loopback CIDR wide enough ...`    | `migrate` step  | Set `TRUSTED_PROXY_CIDR` to the `proxy` subnet from step 2 (for example `172.18.0.0/16`). |

Fix the issue and re-run **deploy** (Actions → **deploy**, same SHA).

## 6. Verify rate-limit exemption and revalidation (VPS)

Run both checks on the **VPS** after the deploy turns green. Neither command prints any secret.

### 6a. 301 requests from `site` to `api` give no 429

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

### 6b. Wrong secret answers 401, right secret answers 200

This runs inside the `api` container so it reads `SITE_REVALIDATE_URL` and
`SITE_REVALIDATE_SECRET` from the container environment without putting the secret in your shell
history:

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

## Afterwards

- **Rotate `SITE_REVALIDATE_SECRET`:** generate a new value with `openssl rand -hex 24`, update
  `/opt/escolinha/staging/.env`, and recreate both containers so they pick up the new secret
  together:

  ```bash
  TAG=$(sudo cat /opt/escolinha/staging/.deployed)
  sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml up -d --force-recreate api site
  ```

  Then re-run step 6b.
- **Undo the `.env` change:** `sudo cp -p /opt/escolinha/staging/.env.bak-<date> /opt/escolinha/staging/.env`,
  then re-run **deploy** with the previous SHA.
- **Production cutover (M11):** set `VITE_PUBLIC_SITE_URL=https://escolinhajp.com.br` in the
  production `.env` and GitHub variable, use unique production `proxy` aliases
  (`escolinha-prod-api` and `escolinha-prod-site`), and generate a fresh `SITE_REVALIDATE_SECRET`
  (never reuse the staging secret).
