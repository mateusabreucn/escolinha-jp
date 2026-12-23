# Deploy hardening: one key per environment (DEV-82)

One-time change (about 40 minutes) on a server that was set up with **one** CI key for both environments. At the end, the staging key cannot deploy production, production deploys wait for your approval, and a deploy finishes even if its SSH connection drops.

Each step says where it happens:

- **Laptop**: your own computer, in a clone of this repository, with `gh` logged in.
- **VPS**: the server, over `ssh` as your sudo-capable admin user (not the `deploy` user).
- **Browser**: the repository on GitHub.

## Order, and why it is safe

1. **Before the merge:** nothing.
2. **Merge the DEV-82 pull request.** A merge into `dev` only runs CI. It deploys nothing and changes nothing on the VPS, and `promote` keeps working with the old server scripts, so there is no hurry between the merge and the steps below.
3. **After the merge:** steps 1 to 10, in this order. Do not promote between steps 3 and 6. Do all of them before the first production deploy.

The order matters inside the steps too: the old key keeps working, for staging only, until the new one is proven. The old gate ignores the extra word in `authorized_keys`, so the keys change first and the gate second.

**You cannot lock yourself out of the server with this guide.** It never touches the SSH server configuration, your admin user or your own `authorized_keys`, only `/home/deploy` and `/opt/escolinha`. Even so, keep one admin `ssh` session open until the end.

## 1. Create the two keys (laptop)

```bash
ssh-keygen -t ed25519 -N "" -C github-actions-staging -f ~/escolinha-deploy-staging
ssh-keygen -t ed25519 -N "" -C github-actions-prod -f ~/escolinha-deploy-prod
ls ~/escolinha-deploy-*
```

**Success:** four files. The two ending in `.pub` are public. The other two are secret: never paste them in a chat, an issue or a commit.

**Why:** a leaked key must open one environment only. New keys also retire the shared one, which may be stored in both GitHub environments today.

## 2. Send the new files to the VPS (laptop)

```bash
git fetch origin
mkdir -p /tmp/dev82
for f in bin/deploy-gate.sh bin/deploy.sh compose.staging.yml; do
  git show "origin/dev:deploy/$f" > "/tmp/dev82/$(basename "$f")"
done
cp ~/escolinha-deploy-staging.pub ~/escolinha-deploy-prod.pub /tmp/dev82/
grep -c allowed_environment /tmp/dev82/deploy-gate.sh
scp -r /tmp/dev82 <admin-user>@<vps-host>:/tmp/
rm -r /tmp/dev82
```

**Success:** `grep` prints `2` (`0` means the pull request is not merged yet: stop), then `scp` lists five files at `100%`.

**Why:** the VPS has no clone of the repository, and CI is not allowed to change these files. Only the `.pub` files leave the laptop.

## 3. Back up and authorize the new keys (VPS)

```bash
sudo cp -a /opt/escolinha/bin /opt/escolinha/bin.bak-dev82
sudo cp -a /opt/escolinha/staging/compose.yml /opt/escolinha/staging/compose.yml.bak-dev82
sudo cp -a /home/deploy/.ssh/authorized_keys /root/deploy-authorized_keys.bak-dev82

sudo sed -i 's#deploy-gate\.sh"#deploy-gate.sh staging"#' /home/deploy/.ssh/authorized_keys
{
  echo "restrict,command=\"/opt/escolinha/bin/deploy-gate.sh staging\" $(cat /tmp/dev82/escolinha-deploy-staging.pub)"
  echo "restrict,command=\"/opt/escolinha/bin/deploy-gate.sh prod\" $(cat /tmp/dev82/escolinha-deploy-prod.pub)"
} | sudo tee -a /home/deploy/.ssh/authorized_keys >/dev/null
sudo cut -d' ' -f1-3,5 /home/deploy/.ssh/authorized_keys
```

**Success:** three lines, all with `staging"` or `prod"` after `deploy-gate.sh`:

```text
restrict,command="/opt/escolinha/bin/deploy-gate.sh staging" ssh-ed25519 github-actions
restrict,command="/opt/escolinha/bin/deploy-gate.sh staging" ssh-ed25519 github-actions-staging
restrict,command="/opt/escolinha/bin/deploy-gate.sh prod" ssh-ed25519 github-actions-prod
```

**Why:** the server, not the caller, now says which environment each key may deploy. The old key (first line) stays for now, limited to staging.

## 4. Install the new gate, deploy script and compose file (VPS)

```bash
sudo diff /opt/escolinha/staging/compose.yml /tmp/dev82/compose.staging.yml
```

**Success:** the only difference is the Postgres `image:` line, which gains `@sha256:…`, and the comment above it. If other lines differ, the server missed an earlier update or was edited by hand: stop and ask before you overwrite it.

```bash
sudo install -o root -g root -m 755 /tmp/dev82/deploy-gate.sh /tmp/dev82/deploy.sh /opt/escolinha/bin/
sudo install -o root -g root -m 644 /tmp/dev82/compose.staging.yml /opt/escolinha/staging/compose.yml
rm -r /tmp/dev82
sudo stat -c '%U:%G %a %n' /opt/escolinha/bin/deploy-gate.sh /opt/escolinha/bin/deploy.sh /opt/escolinha/staging/compose.yml
```

**Success:** three lines that start with `root:root 755`, `root:root 755` and `root:root 644`.

**Why:** from here on the gate rejects a key used for the wrong environment, and deploys survive a dropped connection. Nothing restarts now. The next deploy recreates the staging database container once (a few seconds of downtime, the data stays).

## 5. Give `/home/deploy` to root (VPS)

```bash
sudo chown -R root:root /home/deploy && sudo chmod 755 /home/deploy
sudo stat -c '%U:%G %a %n' /home/deploy /home/deploy/.ssh /home/deploy/.ssh/authorized_keys
sudo find /home/deploy ! -user root
```

**Success:** `root:root 755 /home/deploy`, `root:root 755 /home/deploy/.ssh`, `root:root 644 /home/deploy/.ssh/authorized_keys`, and nothing from `find`.

**Why:** `.ssh` already belonged to root, but whoever owns the folder above it can rename it and put another in its place. The `755` lets `deploy` still read its keys; without it every deploy would fail to log in.

## 6. Test both keys (laptop)

```bash
VPS=<vps-host>
ZEROS=$(printf '0%.0s' {1..40})
SHA=$(curl -s https://app-hml.mateusdev.io/api/health | grep -oE '[0-9a-f]{40}')
STAGING_KEY=(-o IdentitiesOnly=yes -i ~/escolinha-deploy-staging)
PROD_KEY=(-o IdentitiesOnly=yes -i ~/escolinha-deploy-prod)

ssh "${STAGING_KEY[@]}" deploy@$VPS "ls"
ssh "${STAGING_KEY[@]}" deploy@$VPS "deploy prod $ZEROS"
ssh "${PROD_KEY[@]}" deploy@$VPS "deploy staging $ZEROS"
ssh "${STAGING_KEY[@]}" deploy@$VPS "deploy staging $SHA"
```

**Success:** the first three print `rejected`. The last prints a `deploy log:` line and then `already deployed staging <sha>`.

**Why:** this is the point of the whole change: a production deploy with the staging key is refused. The zeros are a commit that does not exist, so nothing could be deployed even if a check failed.

`Permission denied (publickey)` instead means the login itself failed: repeat step 5, then compare the lines of step 3.

## 7. Store each key in its GitHub environment (laptop)

```bash
gh secret set DEPLOY_SSH_KEY --env staging < ~/escolinha-deploy-staging
gh secret set DEPLOY_SSH_KEY --env prod < ~/escolinha-deploy-prod
gh secret list --env staging
gh secret list --env prod
gh secret list
```

**Success:** `DEPLOY_SSH_KEY` appears in `staging` and in `prod` with today's date (only names are shown, never values), and does **not** appear in the last list. If it does, remove it: `gh secret delete DEPLOY_SSH_KEY`.

**Why:** a secret at repository level would be used by any environment without its own. `prod` also needs `VPS_HOST` and `VPS_KNOWN_HOSTS`; if they are missing, add them before the first production deploy (`github-setup.md`, section 3).

## 8. Protect the `prod` environment (browser)

Follow the three clicks under "Protect `prod`" in `github-setup.md`, section 3, and run the two check commands there.

**Success:** `false`, `branch_policy,required_reviewers` and `dev,prod`.

**Why:** even someone who can push a branch cannot deploy production or read its secrets without your click.

## 9. Promote, then cut the connection on purpose (browser and VPS)

First, a normal deploy with the new key. **Browser:** Actions → **promote** → Run workflow → `target = staging`.

**Success:** the run is green, and its deploy step shows a `deploy log:` line and `deployed staging <sha>`.

Now the test. **VPS:** clear the marker so the same version is deployed again, then leave the second command waiting:

```bash
sudo cat /opt/escolinha/staging/.deployed      # copy this sha
sudo rm /opt/escolinha/staging/.deployed
until sudo pgrep -u deploy -f '^sshd' >/dev/null; do sleep 0.2; done; sleep 1; sudo pkill -KILL -u deploy -f '^sshd'; echo "connection cut"
```

**Browser:** Actions → **deploy** → Run workflow → `staging` and the sha you copied. When the terminal prints `connection cut`, wait one minute and read the newest log on the **VPS**:

```bash
sudo sh -c 'tail -n 2 "$(ls -t /opt/escolinha/staging/logs/*.log | head -n 1)"'
```

**Success:** the job in Actions is **red** with "SSH failed or dropped" (expected), and the log still ends with `deployed staging <sha>`. Then click **Re-run failed jobs**: it turns green with `already deployed staging <sha>`.

**Why:** a deploy that dies halfway can leave the database migrated and the old version running. The command only ends connections of the `deploy` user, never yours. If the job is green, the deploy finished before the cut: repeat the test.

## 10. Remove the old key and the local copies (VPS, then laptop)

Only after step 9 worked. **VPS:**

```bash
sudo grep -E ' github-actions-(staging|prod)$' /home/deploy/.ssh/authorized_keys > /tmp/authorized_keys.new
wc -l < /tmp/authorized_keys.new
```

It must print `2`. If not, stop. Then:

```bash
sudo install -o root -g root -m 644 /tmp/authorized_keys.new /home/deploy/.ssh/authorized_keys
rm /tmp/authorized_keys.new
sudo cut -d' ' -f1-3,5 /home/deploy/.ssh/authorized_keys
```

**Success:** only the `github-actions-staging` and `github-actions-prod` lines remain. Re-run the last **deploy** job in Actions: green, with `already deployed staging <sha>`.

**Laptop:** delete the private keys. GitHub now has the only copy. If you ever need one again, create a new key ("Rotate one CI key" in `vps-deploy-user.md`).

```bash
rm ~/escolinha-deploy-staging ~/escolinha-deploy-prod
```

**Why:** the old shared key has no use left, so it must stop opening the server.

## Rolling back

Your admin access is not involved, so you can always log in and undo. On the **VPS**:

| What broke                                   | Undo                                                                                                                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Valid deploys print `rejected`, or fail oddly | `sudo cp -a /opt/escolinha/bin.bak-dev82/deploy-gate.sh /opt/escolinha/bin.bak-dev82/deploy.sh /opt/escolinha/bin/`                                                |
| The `deploy` user cannot log in              | `sudo cp -a /root/deploy-authorized_keys.bak-dev82 /home/deploy/.ssh/authorized_keys`, then repeat step 5. If GitHub already has the new key, repeat step 3 too.   |
| The database container does not start        | `sudo cp -a /opt/escolinha/staging/compose.yml.bak-dev82 /opt/escolinha/staging/compose.yml`, then deploy the current sha by hand (`vps-deploy-user.md`)           |
| The log stops when the connection is cut     | Run `grep KillUserProcesses /etc/systemd/logind.conf`: the line must be absent, start with `#`, or say `no`. If it says `yes`, stop and ask.                             |

Restoring the backups brings the shared key back, so treat it as temporary. When everything has worked for a week, delete them:

```bash
sudo rm -r /opt/escolinha/bin.bak-dev82 /opt/escolinha/staging/compose.yml.bak-dev82 /root/deploy-authorized_keys.bak-dev82
```
