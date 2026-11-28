# Staging: file storage in R2 (M4)

One-time setup (about 20 minutes) before promoting M4 to staging (DEV-138, M4-20). At the end the
staging API stores uploaded files (enrollment documents, athlete documents and photos) in the
private R2 bucket `escolinha-staging-files`, with a token that can touch that one bucket only.

Three places are involved. Each step says which one:

- **Browser**: the Cloudflare dashboard (`https://dash.cloudflare.com`) and GitHub.
- **VPS**: the server, over `ssh` as your sudo-capable admin user (not the `deploy` user).
- **Laptop**: your own computer, in a clone of this repository.

## Why this order

M4 adds variables the API cannot start without in staging (`STORAGE_DRIVER=r2` and the four
`R2_*` values). The migrate step of the deploy reads the same `.env` first and refuses to run when
one is missing or wrong, so the `.env` is updated **before** you promote. If you promote first, the
deploy stops at the migrate step and the old version keeps running: nothing breaks, but nothing new
arrives either.

How files work (decisions M4-D4 and M4-D5), so the steps make sense:

- The bucket stays **private**. Nobody downloads from R2 directly: the API checks who is asking,
  reads the file from R2 and streams it to the browser. No public or signed R2 link ever exists.
- The API, not the browser, chooses each file's name in the bucket (`files/<random id>`) and checks
  its real type from the bytes. A file renamed to `.pdf` is still recognised for what it is.
- Staging refuses `STORAGE_DRIVER=local`: files on the container's disk would disappear on the next
  deploy.

## Before you start

- The bucket `escolinha-staging-files` exists in R2 and is private (created in M1, plan
  `2026-11-13-m1-foundation.md`, task 1, step 3).
- The M4 pull requests you want on staging are merged into `dev`, and CI on `dev` is green.

> **Warning:** once DEV-122 is in `dev`, the next promotion to staging only brings the API up if
> steps 1 to 3 of this guide are already done. Without the storage variables the deploy stops at
> the migrate step and staging stays on the previous version until you finish them.

## 1. Check the bucket is private (browser)

Cloudflare → **R2 Object Storage** → `escolinha-staging-files` → **Settings**.

**Success:** **Public access** shows the `r2.dev` subdomain as **Disabled** and **Custom Domains**
lists none.

**Why:** the bucket will hold minors' documents. With public access off, a leaked object name is
useless: the only way to a file is through the API, which checks permission on every request.

## 2. Create the API token for that one bucket (browser)

In M1 you may already have created a token called `staging-files`. If it is in your password
manager **and** step 2.3 below shows exactly that one bucket with **Object Read & Write**, reuse
it and skip to step 3. Otherwise create a new one:

1. Cloudflare → **R2 Object Storage** → **Overview** → **Manage API tokens** (also shown as
   **API Tokens**) → **Create Account API token**.
2. Name: `escolinha-staging-files`.
3. Permissions: **Object Read & Write**. Under **Specify bucket(s)** choose **Apply to specific
   buckets only** and select `escolinha-staging-files` (nothing else).
4. TTL: **Forever** (or a date you will remember to rotate it). Client IP filtering: leave empty
   (the VPS IP could change; the bucket scope is the real limit).
5. **Create API Token**. The next page shows **Access Key ID**, **Secret Access Key** and the
   **S3 endpoint** (`https://<account-id>.r2.cloudflarestorage.com`). Copy all three into your
   password manager now: the secret is shown only once.

**Success:** the token appears in the list with the permission **Object Read & Write** and the
single bucket `escolinha-staging-files`, and the three values are in your password manager.

**Why:** if this key ever leaks, the damage stays inside one staging bucket: it cannot read the
backups, the public site bucket or production. **Object Read & Write** (not **Admin**) means it
can't delete the bucket or change its settings. The two keys are secrets: they go only into the
VPS `.env`, never into the repository, a chat, a screenshot or an issue.

## 3. Update the staging `.env` (VPS)

First keep a copy of the current file, so you can go back:

```bash
sudo cp -p /opt/escolinha/staging/.env /opt/escolinha/staging/.env.bak-$(date +%Y%m%d)
sudo nano /opt/escolinha/staging/.env
```

Leave the existing lines as they are. Add this block at the end (`deploy/staging.env.example` has
the same block with comments):

```bash
STORAGE_DRIVER=r2
R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com   # the S3 endpoint from step 2, no /bucket at the end
R2_ACCESS_KEY_ID=...                                       # Access Key ID from step 2
R2_SECRET_ACCESS_KEY=...                                   # Secret Access Key from step 2
R2_FILES_BUCKET=escolinha-staging-files
```

Save with `Ctrl+O`, `Enter`, then `Ctrl+X`.

| Variable               | Why it matters                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `STORAGE_DRIVER`       | `r2` keeps files in the bucket. Staging refuses `local` (files on the container disk vanish on the next deploy).                |
| `R2_ENDPOINT`          | Where the API talks to R2. Must be `https://`, with nothing after the host: the API adds the bucket itself.                     |
| `R2_ACCESS_KEY_ID`     | Identifies the token. Secret, never logged.                                                                                     |
| `R2_SECRET_ACCESS_KEY` | Signs every request to R2. Secret, never logged.                                                                                |
| `R2_FILES_BUCKET`      | The private bucket for uploads. Must be the bucket the token is scoped to, or every upload fails with "Algo deu errado".       |

Now check the file **without printing any value**:

```bash
sudo grep -oE '^(STORAGE_DRIVER|LOCAL_STORAGE_DIR|R2_ENDPOINT|R2_ACCESS_KEY_ID|R2_SECRET_ACCESS_KEY|R2_FILES_BUCKET)=' /opt/escolinha/staging/.env | sort | uniq -c
sudo grep -cx 'STORAGE_DRIVER=r2' /opt/escolinha/staging/.env
sudo grep -cx 'R2_FILES_BUCKET=escolinha-staging-files' /opt/escolinha/staging/.env
sudo grep -cE '^R2_ENDPOINT=https://[0-9a-f]+(\.[a-z]+)?\.r2\.cloudflarestorage\.com/?$' /opt/escolinha/staging/.env
sudo stat -c '%U %a' /opt/escolinha/staging/.env
```

**Success:**

- The first command prints only names, each with the count `1`:

  ```
        1 R2_ACCESS_KEY_ID=
        1 R2_ENDPOINT=
        1 R2_FILES_BUCKET=
        1 R2_SECRET_ACCESS_KEY=
        1 STORAGE_DRIVER=
  ```

  and no `LOCAL_STORAGE_DIR=` line (staging doesn't use it).

- The next three commands each print `1`.
- The last prints `root 600`.

**Why:** a variable written twice keeps the last value, a typo in a name is silently ignored, and
an endpoint with `/escolinha-staging-files` at the end would point the API at the wrong place. The
commands only print names and counts, so the secrets never appear on your screen or in your shell
history. The file holds secrets, so only root may read it.

## 4. Build the API image locally (laptop)

From the repository root, on the exact commit you are about to promote:

```bash
git fetch origin
git switch --detach origin/dev
docker build -f deploy/docker/api.Dockerfile -t escolinha-api:check .
git switch -        # back to the branch you were on
```

**Success:** the build ends without an error and with a line like
`naming to docker.io/library/escolinha-api:check`. `echo $?` right after it prints `0`.

**Why:** M4 adds the libraries for R2 (`@aws-sdk/client-s3`), uploads (`@fastify/multipart`) and
type detection (`file-type`). CI does not build images before a promote (your decision of
2026-11-23), so this catches a missing dependency before staging does. Remove the image afterwards
with `docker rmi escolinha-api:check`.

## 5. Promote to staging (browser)

GitHub → **Actions** → **promote** → **Run workflow** → `target = staging` → **Run workflow**.

**Success:** both jobs (`fast-forward` and `deploy`) turn green, and on the laptop

```bash
curl -s https://app-hml.mateusdev.io/api/health
```

prints `"status":"ok"` with a `version` equal to the promoted sha.

**Why:** the API only starts when every storage variable is valid, so a green deploy proves the
`.env` is right. It does not prove the token works yet: the API talks to R2 only when someone
uploads. That end-to-end check (submit the enrollment form with a document, then download it as
management) is DEV-138.

If the deploy fails at the migrate step with `Invalid environment configuration`, the message
names every wrong or missing variable in one go, never its value. For example:

| Message                                                    | What to fix in step 3                                                       |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| `STORAGE_DRIVER: must be r2 when APP_ENV is staging`       | The line is missing or says `local`. Set `STORAGE_DRIVER=r2`.               |
| `R2_ENDPOINT: required when STORAGE_DRIVER is r2`          | The line is missing or empty (same for the other three `R2_*` names).       |
| `R2_ENDPOINT: must be an https origin ...`                 | Remove anything after the host (such as `/escolinha-staging-files`).        |
| `R2_FILES_BUCKET: must be a bucket name ...`               | Use the bucket name exactly, lower-case: `escolinha-staging-files`.         |

Fix them all, then run **deploy** again (Actions → **deploy**, same sha). The previous version kept
running in the meantime.

## When an upload fails on staging

The panel shows "Algo deu errado. Tente novamente em instantes." and the API log has a line
`request failed` with `Storage put failed (<reason>)`. It never contains the keys. See it on the
**VPS**.
`compose.yml` needs `IMAGE_TAG` to know which image it is talking about. The deploy writes the tag
it deployed (the commit sha) to `/opt/escolinha/staging/.deployed`, so reading it from there makes
compose target the image that is running now.

```bash
TAG=$(sudo cat /opt/escolinha/staging/.deployed)
sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml logs --tail 50 api | grep 'Storage'
```

| Reason                                 | Meaning and what to do                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| `InvalidAccessKeyId`                   | `R2_ACCESS_KEY_ID` is wrong or the token was deleted. Copy it again (step 2, 3).       |
| `SignatureDoesNotMatch`                | `R2_SECRET_ACCESS_KEY` is wrong. If you lost it, create a new token (step 2).          |
| `AccessDenied`                         | The token is not scoped to `R2_FILES_BUCKET`. Check the token's bucket (step 2.3).     |
| `NoSuchBucket`                         | `R2_FILES_BUCKET` has a typo, or the bucket is in another account.                     |

After changing the `.env`, restart the API so it reads the new values (same `IMAGE_TAG` reason as
above):

```bash
TAG=$(sudo cat /opt/escolinha/staging/.deployed)
sudo IMAGE_TAG="$TAG" docker compose -f /opt/escolinha/staging/compose.yml up -d --force-recreate api
```

## Afterwards

- **Rotate the token** (if it leaked, or once a year): create a new token (step 2), put its two
  keys in the `.env` (step 3), restart the API (command above), check an upload, then delete the old
  token in Cloudflare. In that order, staging never runs without a working key.
- **Undo the `.env` change:** `sudo cp -p /opt/escolinha/staging/.env.bak-<date> /opt/escolinha/staging/.env`,
  then run **deploy** again with the previous sha (`docs/operations/vps-deploy-user.md`, "Roll back").
- Production (M11) repeats this guide with its own bucket and its own token, never the staging ones.
