# VPS: restricted deploy user and deploy script

One-time setup (about 20 minutes) so GitHub Actions can deploy without ever having a shell, Docker access or general `sudo` on the VPS. Run the commands on the VPS as a sudo-capable admin, from a clone of this repository (or copy the files over).

If this server was set up before DEV-82 (one CI key for both environments), do not repeat this guide: follow `deploy-hardening.md`.

## Why this design

CI holds one SSH key per environment. If a key leaks, an attacker must not get the server, and a staging key must not touch production.

- Each key is bound to **one forced command** with its environment (`deploy-gate.sh staging` or `deploy-gate.sh prod`). The gate accepts only `deploy <that environment> <40-char sha>` and rejects everything else, including interactive logins, port forwarding and chained commands.
- The gate runs `deploy.sh` through **one sudoers rule**. The `deploy` user is not in the `docker` group (that group is root-equivalent).
- **`deploy.sh` runs the work detached** from the SSH session and writes it to a log file, so a dropped connection never leaves a deploy half done.
- **`/home/deploy` belongs to root.** `deploy` can read its own SSH and shell files but not replace them, so it cannot lift its own restrictions.
- **Scripts, `compose.yml` and `.env` are root-owned.** CI can change which image version runs, but never what the stack is allowed to do (mounts, privileges, ports). Changes to `deploy/bin/*` or `deploy/compose.*.yml` therefore reach the VPS by an admin re-running step 2, not by CI.

## 1. Create the user

```bash
sudo adduser --disabled-password --gecos "" deploy
id deploy            # must NOT list the docker or sudo groups
sudo chown -R root:root /home/deploy && sudo chmod 755 /home/deploy
```

The `755` matters: with the default `750`, `deploy` could not read its own `authorized_keys` and every deploy would fail to log in.

## 2. Install scripts, compose file and environment file

```bash
sudo install -d -o root -g root -m 755 /opt/escolinha/bin /opt/escolinha/staging
sudo install -o root -g root -m 755 deploy/bin/deploy-gate.sh deploy/bin/deploy.sh /opt/escolinha/bin/
sudo install -o root -g root -m 644 deploy/compose.staging.yml /opt/escolinha/staging/compose.yml
sudo install -o root -g root -m 600 deploy/staging.env.example /opt/escolinha/staging/.env
```

Edit `/opt/escolinha/staging/.env`: generate one password with `openssl rand -hex 24` and put it in **both** `POSTGRES_PASSWORD` and the `DATABASE_URL`. Never commit this file.

Make sure the shared Caddy's Docker network exists and is called `proxy` (`docker network ls`). If yours has another name, change the `proxy` network in `compose.yml`.

## 3. Create one CI key per environment and authorize them

On your own machine (not the VPS), outside the repository:

```bash
ssh-keygen -t ed25519 -N "" -C github-actions-staging -f ~/escolinha-deploy-staging
ssh-keygen -t ed25519 -N "" -C github-actions-prod -f ~/escolinha-deploy-prod
```

On the VPS, with the content of each **public** key (`.pub`) in `STAGING_PUBKEY` and `PROD_PUBKEY`:

```bash
sudo install -d -o root -g root -m 755 /home/deploy/.ssh
{
  echo "restrict,command=\"/opt/escolinha/bin/deploy-gate.sh staging\" $STAGING_PUBKEY"
  echo "restrict,command=\"/opt/escolinha/bin/deploy-gate.sh prod\" $PROD_PUBKEY"
} | sudo tee /home/deploy/.ssh/authorized_keys >/dev/null
sudo chown root:root /home/deploy/.ssh/authorized_keys && sudo chmod 644 /home/deploy/.ssh/authorized_keys
```

The word after `deploy-gate.sh` is the only environment that key can deploy. A line without it is always rejected. Each **private** key goes into the `DEPLOY_SSH_KEY` secret of its own GitHub environment (`github-setup.md`, section 3). Run step 7 before you delete the local copies.

## 4. Allow exactly one command with sudo

```bash
echo 'deploy ALL=(root) NOPASSWD: /opt/escolinha/bin/deploy.sh' | sudo tee /etc/sudoers.d/escolinha-deploy >/dev/null
sudo chmod 440 /etc/sudoers.d/escolinha-deploy
sudo visudo -cf /etc/sudoers.d/escolinha-deploy     # must print "parsed OK"
```

## 5. Let root pull images from GHCR

Create a GitHub personal access token (classic) with only `read:packages`, then:

```bash
echo "<token>" | sudo docker login ghcr.io -u <github-username> --password-stdin
```

If the repository's packages are public, this step is optional.

## 6. Add the Caddy site blocks

Copy `deploy/caddy/escolinha-staging.caddy` into the shared Caddy's configuration directory and make sure its main Caddyfile imports it (for example `import /etc/caddy/sites/*.caddy`). Then validate and reload (adjust the container name):

```bash
docker exec <caddy-container> caddy validate --config /etc/caddy/Caddyfile
docker exec <caddy-container> caddy reload --config /etc/caddy/Caddyfile
```

DNS for `hml.mateusdev.io` and `app-hml.mateusdev.io` must already point to the VPS (DNS-only), otherwise certificate issuance fails.

The panel host also sends a Content-Security-Policy (DEV-115). Check it from the laptop after the reload:

```bash
curl -sI https://app-hml.mateusdev.io/ | grep -i content-security-policy
```

It must print one line starting with `content-security-policy: default-src 'self';`. `/api/*` keeps the API's own policy, and the public site (`hml`) has none yet (M9). A browser that already has the panel's service worker keeps serving its cached page, without the header, until the next panel deploy; check in a private window, or clear the site data first (DevTools → Application → Storage → Clear site data).

## 7. Verify

From the machine with the private keys (`ZEROS` is a commit that does not exist, so nothing can be deployed by accident):

```bash
ZEROS=$(printf '0%.0s' {1..40})
ssh -o IdentitiesOnly=yes -i ~/escolinha-deploy-staging deploy@<vps-host> "ls"                    # rejected
ssh -o IdentitiesOnly=yes -i ~/escolinha-deploy-staging deploy@<vps-host>                         # no command: rejected
ssh -o IdentitiesOnly=yes -i ~/escolinha-deploy-staging deploy@<vps-host> "deploy prod $ZEROS"    # rejected
ssh -o IdentitiesOnly=yes -i ~/escolinha-deploy-prod deploy@<vps-host> "deploy staging $ZEROS"    # rejected
ssh -o IdentitiesOnly=yes -i ~/escolinha-deploy-staging -L 8080:localhost:80 -N deploy@<vps-host> # forwarding must fail (restrict)
```

On the VPS:

```bash
sudo -l -U deploy       # exactly one NOPASSWD command: /opt/escolinha/bin/deploy.sh
id deploy               # no docker group
sudo find /home/deploy ! -user root     # must print nothing
```

The setup is correct when the first four commands print `rejected`.

## Operating it

- **Deploy by hand** (for example the very first time): `sudo /opt/escolinha/bin/deploy.sh staging <40-char-sha>`. Re-running the same sha is a no-op while the API is healthy.
- **Roll back:** Actions → **deploy** → Run workflow, pick the environment and paste the SHA of an earlier release (it must already be on that branch; `git log origin/staging` lists them). The image is reused, not rebuilt. Migrations are forward-only, so never roll back across a migration that dropped or renamed data; restore from backup instead (`docs/operations/backup-and-restore.md`).
- **Disk:** each successful deploy removes images of other versions that no container uses.
- **Update scripts or the compose file:** repeat step 2 (never the `.env` line, which would overwrite the real values), then run a deploy.
- **Deploy log:** every deploy writes `/opt/escolinha/<environment>/logs/<UTC time>-<sha>.log` (root only, newest 20 kept). List them with `sudo ls /opt/escolinha/staging/logs/`.
- **The connection dropped during a deploy:** the job in Actions fails, the deploy goes on. Wait a few minutes and re-run the failed job. `already deployed` means it had finished; `another deploy is running` means wait longer; anything else is a normal retry.
- **A deploy is stuck** (`another deploy is running` for more than 15 minutes): read the newest log, then find the worker with `pgrep -af 'deploy.sh --worker'` and stop it and its children with `sudo pkill -TERM -s <pid>` (the first number of that line). Run the deploy again.
- **Database image:** `compose.staging.yml` pins Postgres by digest, so a deploy never changes it. When a Dependabot PR that updates it is merged, copy the compose file again (step 2) to apply the security fix.
- **Rotate one CI key:** create a new key (step 3), replace only that environment's line in `authorized_keys`, and update the secret of that GitHub environment.
- **Logs:** `docker compose -f /opt/escolinha/staging/compose.yml logs --tail 100 api`.
