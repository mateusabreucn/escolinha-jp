# VPS: restricted deploy user and deploy script

One-time setup (about 20 minutes) so GitHub Actions can deploy without ever having a shell, Docker access or general `sudo` on the VPS. Run the commands on the VPS as a sudo-capable admin, from a clone of this repository (or copy the files over).

## Why this design

CI holds an SSH key. If that key leaks, an attacker must not get the server.

- The key is bound to **one forced command** (`deploy-gate.sh`). It accepts only `deploy <staging|prod> <40-char sha>` and rejects everything else, including interactive logins, port forwarding and chained commands.
- The gate runs `deploy.sh` through **one sudoers rule**. The `deploy` user is not in the `docker` group (that group is root-equivalent).
- **Scripts, `compose.yml` and `.env` are root-owned.** CI can change which image version runs, but never what the stack is allowed to do (mounts, privileges, ports). Changes to `deploy/bin/*` or `deploy/compose.*.yml` therefore reach the VPS by an admin re-running step 2, not by CI.

## 1. Create the user

```bash
sudo adduser --disabled-password --gecos "" deploy
id deploy            # must NOT list the docker or sudo groups
```

## 2. Install scripts, compose file and environment file

```bash
sudo install -d -o root -g root -m 755 /opt/escolinha/bin /opt/escolinha/staging
sudo install -o root -g root -m 755 deploy/bin/deploy-gate.sh deploy/bin/deploy.sh /opt/escolinha/bin/
sudo install -o root -g root -m 644 deploy/compose.staging.yml /opt/escolinha/staging/compose.yml
sudo install -o root -g root -m 600 deploy/staging.env.example /opt/escolinha/staging/.env
```

Edit `/opt/escolinha/staging/.env`: generate one password with `openssl rand -hex 24` and put it in **both** `POSTGRES_PASSWORD` and the `DATABASE_URL`. Never commit this file.

Make sure the shared Caddy's Docker network exists and is called `proxy` (`docker network ls`). If yours has another name, change the `proxy` network in `compose.yml`.

## 3. Create the CI key and authorize it

On your own machine (not the VPS):

```bash
ssh-keygen -t ed25519 -N "" -C github-actions -f ./escolinha-deploy
```

On the VPS, with the **public** key's content in `PUBKEY`:

```bash
sudo install -d -o root -g root -m 755 /home/deploy/.ssh
echo "restrict,command=\"/opt/escolinha/bin/deploy-gate.sh\" $PUBKEY" | sudo tee /home/deploy/.ssh/authorized_keys >/dev/null
sudo chown root:root /home/deploy/.ssh/authorized_keys && sudo chmod 644 /home/deploy/.ssh/authorized_keys
```

The directory and file are owned by root so the `deploy` user cannot change its own restrictions. The **private** key goes into the GitHub Actions secret `DEPLOY_SSH_KEY` (see DEV-81); then delete the local copy.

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

From any machine with the private key:

```bash
ssh -i ./escolinha-deploy deploy@<vps-ip> "ls"        # must print: rejected
ssh -i ./escolinha-deploy deploy@<vps-ip>             # no command: must print: rejected
ssh -i ./escolinha-deploy -L 8080:localhost:80 -N deploy@<vps-ip>   # forwarding must fail (restrict)
```

On the VPS:

```bash
sudo -l -U deploy       # exactly one NOPASSWD command: /opt/escolinha/bin/deploy.sh
id deploy               # no docker group
```

The setup is correct when the first command prints `rejected`.

## Operating it

- **Deploy by hand** (for example the very first time): `sudo /opt/escolinha/bin/deploy.sh staging <40-char-sha>`. Re-running the same sha is a no-op while the API is healthy.
- **Roll back:** Actions → **deploy** → Run workflow, pick the environment and paste the SHA of an earlier release (it must already be on that branch; `git log origin/staging` lists them). The image is reused, not rebuilt. Migrations are forward-only, so never roll back across a migration that dropped or renamed data; restore from backup instead (`docs/operations/backup-and-restore.md`).
- **Disk:** each successful deploy removes images of other versions that no container uses.
- **Update scripts or the compose file:** repeat step 2, then run a deploy.
- **Rotate the CI key:** repeat step 3 with a new key and update the GitHub secret.
- **Logs:** `docker compose -f /opt/escolinha/staging/compose.yml logs --tail 100 api`.
