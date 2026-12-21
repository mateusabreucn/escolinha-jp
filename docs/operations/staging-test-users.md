# Staging: creating the ten test users (DEV-349)

Manual one-off command that creates ten ready-to-use users on **staging**, one for each profile,
so every role can be tried without sending a single invite. Each user is already active and uses
the same password, so you log in straight away.

The script is **never** run by `deploy.sh` or when the API starts. You run it by hand, once.

> **Warning:** the password is `Teste@123` for all ten users. That is weak **on purpose**, so the
> testers do not have to look it up. It is acceptable only because the script refuses to run
> anywhere but staging: it exits with an error unless `APP_ENV` is exactly `staging`
> (`production`, `development`, `test`, empty or unset are all refused, and nothing is written).
> Never copy these users to production and never reuse this password anywhere else.

## The ten users

All e-mail addresses are fake (`teste<N>@teste.com`). Staging only sends e-mail to the addresses in
`EMAIL_ALLOWLIST`, so nothing is ever delivered to them, and the script itself creates no invite
and queues no e-mail.

| #   | E-mail             | Name                                  | What it is                                |
| --- | ------------------ | ------------------------------------- | ----------------------------------------- |
| 1   | `teste1@teste.com` | Teste Administrador                   | admin                                     |
| 2   | `teste2@teste.com` | Teste Gestão                          | management                                |
| 3   | `teste3@teste.com` | Teste Gestão e Treinador              | management and coach                      |
| 4   | `teste4@teste.com` | Teste Treinador                       | coach                                     |
| 5   | `teste5@teste.com` | Teste Atleta Menor 1                  | athlete, minor (born 2014)                |
| 6   | `teste6@teste.com` | Teste Atleta Menor 2                  | athlete, minor (born 2015)                |
| 7   | `teste7@teste.com` | Teste Atleta Menor 3                  | athlete, minor (born 2016)                |
| 8   | `teste8@teste.com` | Teste Atleta Maior 1                  | athlete, adult (born 1995)                |
| 9   | `teste9@teste.com` | Teste Atleta e Responsável do Menor 3 | athlete, adult (born 1990), guardian of 7 |
| 10  | `teste10@teste.com` | Teste Responsável do Menor 1 e 2     | guardian of 5 and 6                       |

Password for every one: `Teste@123`. The password is valid for one year, like any other.

Three places are involved. Each step says which one:

- **Laptop**: your own computer.
- **VPS**: the server, over `ssh` as your sudo-capable admin user (not the `deploy` user).
- **Browser**: the staging panel, `https://app-hml.mateusdev.io`.

## 1. Deploy the new image first (browser)

**Why:** the script is part of the API image. Until a version that contains DEV-349 is running on
staging, the command in step 3 finds no file to run.

GitHub → **Actions** → **promote** → **Run workflow** → `target = staging` → **Run workflow**
(`docs/operations/first-admin.md`, step 6). Wait until both jobs are green.

**Success:** on your laptop,

```bash
curl -s https://app-hml.mateusdev.io/api/health
```

prints `"status":"ok"` and `"db":"ok"`.

## 2. Check that the image has the script (VPS)

Connect to the VPS with `ssh <admin-user>@<vps-host>`, then:

```bash
TAG=$(sudo cat /opt/escolinha/staging/.deployed)
sudo docker run --rm --entrypoint ls "ghcr.io/mateusabreucn/escolinha-api:$TAG" dist/db/seed-test-users.js
```

**Why:** `.deployed` holds the 40-character commit that staging runs now. This asks that exact image
for the file, without starting anything else.

**Success:** prints `dist/db/seed-test-users.js`. If it says `No such file or directory`, staging
is still on an older version: go back to step 1.

Also confirm that staging's `.env` says `APP_ENV=staging`:

```bash
sudo grep '^APP_ENV=' /opt/escolinha/staging/.env
```

**Success:** prints `APP_ENV=staging`. Anything else, and the script will refuse to run (that is
the safety working, not a bug).

## 3. Create the users (VPS)

```bash
TAG=$(sudo cat /opt/escolinha/staging/.deployed)
sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml run --rm --no-deps --entrypoint node api dist/db/seed-test-users.js
```

What each part does:

- `-f /opt/escolinha/staging/compose.yml`: the staging stack; its `.env` sits next to it and is
  read automatically (database address, `APP_ENV`, and so on).
- `IMAGE_TAG="$TAG"`: the compose file refuses to run without it; it picks the image that is running.
- `run --rm`: starts a short-lived copy of the `api` container and deletes it when it finishes.
- `--no-deps`: does not start or restart `postgres`; it is already running.
- `--entrypoint node ... dist/db/seed-test-users.js`: runs the script instead of the web server.
  No change to `compose.yml` is needed.

**Success**, on the first run:

```text
seed:test-users: target APP_ENV=staging
seed:test-users: done (created=10, kept=0)
```

The command exits with status `0` (`echo $?` prints `0`). The script never prints the password, a
hash or an e-mail address.

If the guard refuses, you see one line and the exit status is `1`, and nothing was written:

```text
seed:test-users: Refusing to run db:seed:test-users: APP_ENV must be exactly "staging" (got production).
```

## 4. Run it a second time (safe, VPS)

Running the same command again is safe. Try it once, so you know:

```bash
sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml run --rm --no-deps --entrypoint node api dist/db/seed-test-users.js
```

**Success:**

```text
seed:test-users: target APP_ENV=staging
seed:test-users: done (created=0, kept=10)
```

**Why:** each user is looked up by its e-mail. One that already exists is left exactly as it is
(same id, same password, same status, even if someone changed it in the panel), and no other user
is ever read or changed. A run is all-or-nothing: if anything fails, none of the ten is created.

## 5. Check it by logging in as user 10 (browser)

1. Open `https://app-hml.mateusdev.io`.
2. Log in with `teste10@teste.com` and `Teste@123`.

**Success:** the panel opens without asking for a password change, and the area switcher offers
the two children, "Teste Atleta Menor 1" and "Teste Atleta Menor 2", and no one else.

**Why this user:** it needs the person, the login, the guardian links and the derived access to
all be right at once. If it works, the whole chain works. Then try `teste1@teste.com` (admin: sees
**Usuários**) and `teste9@teste.com` (sees "Teste Atleta e Responsável do Menor 3" and "Teste
Atleta Menor 3").

## 6. When you finish testing (browser)

The staging panel is reachable from the internet and the password of these users is public in this
document, so do not leave the ten accounts active longer than needed. Log in with your own admin
account, open **Usuários**, and deactivate each `teste<N>@teste.com`. A deactivated user can no
longer log in and loses their sessions.

**Why:** the script never changes a user that already exists, so running it again does **not**
turn deactivated users back on. To use them again, reactivate them in **Usuários**.

## If something goes wrong

| What you see                                          | Meaning and what to do                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `Refusing to run ... (got production)` (or any value) | The guard. `.env` must say `APP_ENV=staging`. Never change it on the production server.         |
| `Cannot find module '/app/dist/db/seed-test-users.js'` | Staging runs an older image. Do step 1 again.                                                   |
| `Invalid environment configuration`                   | A variable in `.env` is missing or wrong; the message names each one (never its value).         |
| `created=0, kept=10` on the first run                 | The users already exist from an earlier run. Nothing to do.                                     |
| Login fails for one user                              | That user existed before with another password (the script never resets it). Ask for help.     |
