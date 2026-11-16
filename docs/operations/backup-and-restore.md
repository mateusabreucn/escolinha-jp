# Backup and restore

Daily encrypted `pg_dump` of each environment to Cloudflare R2 (`escolinha-backups`).
The server holds only the **public** age key, so a compromised VPS cannot read old backups.

| Prefix     | Written when        | Kept for (R2 lifecycle) |
| ---------- | ------------------- | ----------------------- |
| `daily/`   | every run           | 7 days                  |
| `weekly/`  | Sundays             | 28 days                 |
| `monthly/` | 1st day of the month | 365 days                |

Objects are named `<prefix>/<env>/<env>-<UTC yyyymmddTHHMMSSZ>.dump.age`.

## 1. Create the age key (on your own machine, not the VPS)

```bash
age-keygen -o escolinha-backup.key        # prints "Public key: age1..."
```

- Store `escolinha-backup.key` in the password manager **and** an offline copy (printed or USB).
  Without it, backups cannot be restored.
- Never copy the private key to the VPS. Only the public key goes there.

## 2. Install tools on the VPS (as root)

```bash
apt-get update && apt-get install -y age rclone curl
install -d -m 700 /opt/escolinha/backup
echo "age1...your public key..." > /opt/escolinha/backup/age.pub
```

## 3. Configure the R2 remote (as root)

Use the `backups-writer` token created in DEV-70 (Object Read & Write on `escolinha-backups` only).

```bash
rclone config create r2 s3 provider Cloudflare \
  access_key_id <ACCESS_KEY_ID> secret_access_key <SECRET_ACCESS_KEY> \
  endpoint https://<ACCOUNT_ID>.r2.cloudflarestorage.com acl private
chmod 600 /root/.config/rclone/rclone.conf
rclone lsd r2:                                   # must list escolinha-backups
```

## 4. Heartbeat and cron

```bash
echo "https://hc-ping.com/<uuid>" > /opt/escolinha/backup/staging.heartbeat
chmod 600 /opt/escolinha/backup/staging.heartbeat

cat > /etc/cron.d/escolinha-backup <<'CRON'
0 3 * * * root /opt/escolinha/bin/backup.sh staging >> /var/log/escolinha-backup.log 2>&1
CRON
```

`backup.sh` pings the heartbeat only after the upload succeeds. If a run fails or does not happen,
healthchecks.io emails you once the 2-hour grace period passes.

`backup.sh` and `restore-check.sh` are installed together with `deploy.sh` (root-owned, see
`vps-deploy-user.md`); copy them with the other scripts.

## 5. First run

```bash
/opt/escolinha/bin/backup.sh staging
rclone ls r2:escolinha-backups/daily/staging/     # one new object
```

The healthchecks.io check turns green. Two consecutive days of objects confirm the cron job.

## 6. Restore drill

On **your machine** (has the private key, `rclone` with an `r2` remote that can read the bucket, `age`, Docker):

```bash
AGE_IDENTITY_FILE=./escolinha-backup.key \
  deploy/bin/restore-check.sh staging daily/staging/staging-<timestamp>.dump.age
```

It decrypts the object, restores it into a throwaway `postgres:18-alpine` container, prints the
row count of `foundation_settings` (expected: `1`), and removes the container.

### Restoring for real

1. Stop the stack: `docker compose -f compose.yml stop api`.
2. Decrypt: `age -d -i escolinha-backup.key -o restore.dump <object>.dump.age`.
3. Restore into the running database:
   `docker compose -f compose.yml exec -T postgres pg_restore -U escolinha -d escolinha --clean --if-exists --no-owner < restore.dump`
4. Start the API again and check `/api/health`.

## Restore log

| Date       | Object                                  | Result                                                                                 |
| ---------- | --------------------------------------- | -------------------------------------------------------------------------------------- |
| 2026-11-16 | `daily/staging/` manual run after seed  | `restore-check.sh` printed `1` (`foundation_settings`); run by Mateus on his machine |
