# Staging: M3 settings and the first admin

One-time setup (about 30 minutes) for DEV-106 (M3-12). At the end you have received the invite
email on staging, set your password, and logged in to `https://app-hml.mateusdev.io` as the first
admin, without anyone touching the database.

Two machines are involved. Each step says which one:

- **Laptop**: your own computer, in a clone of this repository.
- **VPS**: the server, over `ssh` as your sudo-capable admin user (not the `deploy` user).

## Why this order

M3 adds variables the API cannot start without in staging (`APP_URL`, `TRUSTED_PROXY_CIDR`, the
email settings). The API **and** the migrate/seed step read the same `.env` and refuse to start
when one is missing or wrong. So the `.env` is updated first, then the images are checked, and only
then do you promote. If you promote first, the deploy fails at the migrate step and the old version
keeps running (nothing breaks, but nothing new arrives either).

The first admin comes from the seed, which runs on every deploy (decision M3-D11): while **no user
holds the admin role**, it invites `BOOTSTRAP_ADMIN_EMAIL` as an admin and queues the invite email.
Once any admin exists it does nothing, so it never creates a second one.

## Before you start

- The M3 pull requests you want on staging are merged into `dev`, and CI on `dev` is green. For the
  invite page and the login screen you need at least DEV-101 (this API) and DEV-102 (panel auth).
- You can log in to the Resend dashboard (`https://resend.com`) and to the DNS of `mateusdev.io`.

## 1. Verify the sending domain in Resend (browser)

1. Resend → **Domains** → **Add domain** → `mateusdev.io` (or the subdomain you send from).
2. Add the DNS records Resend shows (SPF, DKIM, and MX for the bounce subdomain) at your DNS
   provider. Keep them **DNS only** (no proxy).
3. Back in Resend, click **Verify**.

**Success:** the domain shows **Verified**. This can take a few minutes after the DNS change.

**Why:** Resend only sends from a verified domain, and receiving servers reject mail whose
SPF/DKIM don't match. `EMAIL_FROM` must use this domain.

## 2. Create the Resend API key (browser)

Resend → **API Keys** → **Create API key**: name `escolinha-staging`, permission **Sending
access**, domain `mateusdev.io`. Copy the key (it starts with `re_`); Resend shows it only once.

**Success:** you have a key starting with `re_` in your password manager.

**Why:** a sending-only key restricted to one domain can't read your account or send as other
domains if it ever leaks. It is a secret: it goes only into the VPS `.env`, never into the
repository, a chat or a screenshot.

## 3. Find the proxy subnet (VPS)

```bash
docker network inspect proxy --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}'
```

**Success:** one CIDR such as `172.18.0.0/16`. Write it down for the next step.

**Why:** Caddy reaches the API over the `proxy` Docker network and tells it the visitor's real IP
in `X-Forwarded-For`. The API trusts that header only from this subnet (`TRUSTED_PROXY_CIDR`),
so nobody can fake their IP to dodge the login rate limits or to put a false IP in the audit log.

## 4. Update the staging `.env` (VPS)

First keep a copy of the current file, so you can go back:

```bash
sudo cp -p /opt/escolinha/staging/.env /opt/escolinha/staging/.env.bak-$(date +%Y%m%d)
sudo nano /opt/escolinha/staging/.env
```

Leave the existing lines (`APP_ENV`, `POSTGRES_PASSWORD`, `DATABASE_URL`, …) as they are. Add or
fix these lines; `deploy/staging.env.example` has the same block with comments:

```bash
TRUSTED_PROXY_CIDR=172.18.0.0/16        # the value from step 3
APP_URL=https://app-hml.mateusdev.io    # scheme + host, no path, no trailing slash
EMAIL_DRIVER=resend
RESEND_API_KEY=re_...                   # the key from step 2
EMAIL_FROM="Escolinha JP <nao-responda@mateusdev.io>"   # on the domain verified in step 1
EMAIL_ALLOWLIST=your-email@example.com  # staging sends only to these (comma-separated)
BOOTSTRAP_ADMIN_EMAIL=your-email@example.com            # the same address as in the allowlist
BOOTSTRAP_ADMIN_NAME="Mateus Abreu"
```

Save with `Ctrl+O`, `Enter`, then `Ctrl+X`.

| Variable                | Why it matters                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TRUSTED_PROXY_CIDR`    | Only Caddy may set the client IP (see step 3). The API refuses to start without it.                                                              |
| `APP_URL`               | Every non-GET request must come from this exact origin (CSRF protection), and email links are built from it. The API refuses to start without it. |
| `EMAIL_DRIVER`          | `resend` sends real emails. Staging rejects `log`, which would silently hide them.                                                               |
| `RESEND_API_KEY`        | Lets the API send through Resend. Secret, never logged.                                                                                          |
| `EMAIL_FROM`            | The sender people see. Must be on the verified domain, or Resend refuses the email.                                                              |
| `EMAIL_ALLOWLIST`       | Outside production, only these addresses get email; any other is marked `suppressed` and nothing is sent. Protects real people from test emails. |
| `BOOTSTRAP_ADMIN_EMAIL` | Who the seed invites as the first admin. Must also be in `EMAIL_ALLOWLIST`, or the invite is suppressed.                                         |
| `BOOTSTRAP_ADMIN_NAME`  | The full name on that admin's record. Optional (default `Administrador`); you can change it later in "Usuários".                                 |

Now check the file without printing the API key:

```bash
sudo grep -E '^(APP_ENV|APP_URL|TRUSTED_PROXY_CIDR|EMAIL_DRIVER|EMAIL_FROM|EMAIL_ALLOWLIST|BOOTSTRAP_ADMIN_EMAIL|BOOTSTRAP_ADMIN_NAME)=' /opt/escolinha/staging/.env
sudo grep -c '^RESEND_API_KEY=re_' /opt/escolinha/staging/.env
sudo stat -c '%U %a' /opt/escolinha/staging/.env
```

**Success:** the first command prints the eight lines with your values (`APP_ENV=staging` among
them), each exactly once; the second prints `1`; the third prints `root 600`.

**Why:** a variable written twice keeps the last value, a typo in a name is silently ignored, and
the file holds secrets, so only root may read it.

## 5. Build the three images locally (laptop)

From the repository root, on the exact commit you are about to promote:

```bash
git fetch origin
git switch --detach origin/dev
docker build -f deploy/docker/api.Dockerfile -t escolinha-api:check .
docker build -f deploy/docker/web.Dockerfile --build-arg VITE_PUBLIC_SITE_URL=https://hml.mateusdev.io -t escolinha-web:check .
docker build -f deploy/docker/site.Dockerfile -t escolinha-site:check .
git switch -        # back to the branch you were on
```

`VITE_PUBLIC_SITE_URL` is read by Vite when building the panel (`web.Dockerfile`) and baked into the
"Ver o site" link; without it, the link falls back to `http://localhost:3100`.

**Success:** each build ends without an error and with a line like
`naming to docker.io/library/escolinha-api:check`. `echo $?` right after a build prints `0`.

**Why:** CI does not build the Docker images before a promote (your decision of 2026-11-23); the
first build happens inside the deploy. Building them here first catches a broken Dockerfile or a
missing workspace dependency before staging sees it. You can delete them afterwards with
`docker rmi escolinha-api:check escolinha-web:check escolinha-site:check`.

## 6. Promote to staging (browser)

GitHub → **Actions** → **promote** → **Run workflow** → `target = staging` → **Run workflow**.

**Success:** both jobs (`fast-forward` and `deploy`) turn green. Open the `deploy` job, step
"Run the restricted deploy command over SSH". Its log contains:

```
seed: done; bootstrap admin: invited (the invite email is queued)
deployed staging <40-character sha>
```

Then, on the laptop:

```bash
curl -s https://app-hml.mateusdev.io/api/health
```

prints `"status":"ok"` and a `version` equal to that sha.

**Why:** the promote fast-forwards `staging` to `dev`, builds the images, and runs the restricted
deploy on the VPS: migrations, then the seed (which creates your invite), then the new containers.

What the seed line can say instead:

| Log line                                                          | Meaning and what to do                                                                                                              |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `bootstrap admin: skipped, BOOTSTRAP_ADMIN_EMAIL is not set`      | The variable is missing or empty in `.env`. Fix step 4, then re-run the deploy (Actions → **deploy**, same sha).                    |
| `bootstrap admin: skipped, an admin already exists`               | Someone already holds admin (for example from an earlier run). Log in as that admin, or use "Esqueci minha senha" if it was you.    |
| `bootstrap admin: skipped, a user with BOOTSTRAP_ADMIN_EMAIL ...` | That email already has an account without admin. The seed never promotes an existing account; pick another address or ask for help. |

If the deploy fails at the migrate step with `Invalid environment configuration`, the message
names every wrong or missing variable in one go (never its value). Fix them all in the `.env` (step 4)
and run **deploy** again.
The previous version kept running in the meantime.

## 7. Confirm the invite arrives (your inbox)

Within a minute you receive an email with the subject "Você foi convidado para o Hub Institucional
da Escolinha JP".

**Success:** the email is in your inbox (check spam the first time) and its button points to
`https://app-hml.mateusdev.io/convite#token=...`.

**Why:** the seed only queues the email; the API sends it from the outbox every few seconds, so
the token is never written to a log.

If nothing arrives after 5 minutes, look at the outbox on the **VPS** (it shows no token):

```bash
sudo docker compose -f /opt/escolinha/staging/compose.yml exec postgres \
  psql -U escolinha -d escolinha -c \
  "select template, status, attempts, error, created_at from email_outbox order by created_at desc limit 5;"
```

| `status`     | Meaning                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------- |
| `queued`     | Not sent yet. Check the API is up: `sudo docker compose -f /opt/escolinha/staging/compose.yml logs --tail 50 api`. |
| `sent`       | Resend accepted it. Look in spam, and in Resend → **Emails** for its delivery status.         |
| `suppressed` | The address is not in `EMAIL_ALLOWLIST`. Fix the `.env`, then see "The invite expired" below. |
| `failed`     | Resend refused it 5 times; `error` says why (often an unverified `EMAIL_FROM` domain).        |

## 8. Accept the invite (browser)

Click the button in the email. On the invite page, choose your password and confirm it.

The password must have 8 to 128 characters, with at least one uppercase letter, one lowercase
letter, one number and one special character (such as `! @ # ?`), and must not be your email. The
page tells you what is missing.

**Success:** you land on the panel's home page, already logged in.

**Why:** accepting the invite sets your password, turns your account from "invited" into
"active", and opens your first session. The link works once and for 7 days.

## 9. Log in (browser)

Log out (the "Sair" button), open `https://app-hml.mateusdev.io/entrar`, and log in with your email and the new
password.

**Success:** you are back on the home page, and the menu shows the admin items ("Usuários" once
DEV-103 is merged).

**Why:** this proves the whole path works from a clean browser: cookie, session and roles.

## Afterwards

- You can leave `BOOTSTRAP_ADMIN_EMAIL` set: with an admin in place the seed does nothing. Removing
  it is also fine.
- To finish M3 on staging (spec §10): in "Usuários", invite a second address that is in
  `EMAIL_ALLOWLIST`, then check both actions in "Auditoria" (once DEV-104 is merged).
- **The invite expired, or went to a suppressed address:** after fixing the `.env` (if needed) and
  re-running the deploy, open `https://app-hml.mateusdev.io/esqueci-a-senha` and enter your email.
  An account that is still invited gets a fresh invite (M3-D8), and the old link stops working.
- **Undo the `.env` change:** `sudo cp -p /opt/escolinha/staging/.env.bak-<date> /opt/escolinha/staging/.env`,
  then run **deploy** again with the previous sha (`docs/operations/vps-deploy-user.md`, "Roll back").
