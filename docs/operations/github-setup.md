# GitHub setup for deploys

One-time settings the workflows rely on. Do these before the first promotion.

## 1. Branches

1. Settings → Branches: set the default branch to `dev`, then delete `main`.
2. Create `staging` and `prod` from `dev`:

   ```bash
   git fetch origin
   git push origin origin/dev:refs/heads/staging origin/dev:refs/heads/prod
   ```

3. Branch protection on `dev` (if the plan allows it): require a pull request and the `ci` checks.
   Do **not** protect `staging` or `prod` against pushes from Actions; the `promote` workflow
   fast-forwards them with `GITHUB_TOKEN`.

## 2. Actions permissions

Settings → Actions → General → Workflow permissions: **Read and write permissions**.
(`promote` needs `contents: write` to move the branch; `deploy` needs `packages: write` to push images.)

## 3. Environments and secrets

Settings → Environments → create `staging` and `prod`. In each, add these **environment secrets**:

| Secret            | Value                                                                              |
| ----------------- | ---------------------------------------------------------------------------------- |
| `VPS_HOST`        | VPS IP address or hostname                                                         |
| `VPS_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <VPS_HOST>`, verified against the server's key    |
| `DEPLOY_SSH_KEY`  | The private key **of that environment** (`vps-deploy-user.md`, step 3). Never the same key in both |

Keep these three only as environment secrets. A **repository** secret called `DEPLOY_SSH_KEY` would be
used by any environment that lacks its own, which defeats the separation.

Protect `prod` (Settings → Environments → **prod**), then click **Save protection rules**:

1. **Required reviewers**: tick it and add yourself. Leave **Prevent self-review** off, or nobody could
   approve.
2. **Allow administrators to bypass configured protection rules**: untick it.
3. **Deployment branches and tags** → **Selected branches and tags** → add the branches `dev` and `prod`.
   `dev` must be there: `promote` runs from `dev`, and with only `prod` every promotion is blocked.

Why these rules: `docs/adr/0005-production-deploy-access.md`. Check them from the laptop:

```bash
gh api repos/mateusabreucn/escolinha-jp/environments/prod \
  --jq '.can_admins_bypass, (.protection_rules | map(.type) | sort | join(","))'
gh api repos/mateusabreucn/escolinha-jp/environments/prod/deployment-branch-policies \
  --jq '[.branch_policies[].name] | sort | join(",")'
```

**Success:** prints `false`, `branch_policy,required_reviewers` and `dev,prod`.

A production deploy now stops at "Waiting for review": open the run → **Review deployments** → tick
`prod` → **Approve and deploy**. By then `promote` has already moved the `prod` branch. If you reject,
the running version does not change; deploy later with Actions → **deploy**.

The public site URL is not a GitHub variable: it is set per environment in the VPS `.env`
(`VITE_PUBLIC_SITE_URL`, see `staging-site.md`), so one image serves staging and production.

Check the host key rather than trusting the scan blindly: on the VPS run
`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` and compare the fingerprint with
`ssh-keyscan -t ed25519 <VPS_HOST> | ssh-keygen -lf -`.

## 4. GHCR

The first push creates the packages `escolinha-api`, `escolinha-web` and `escolinha-site` as private.
The VPS pulls them with the token from `vps-deploy-user.md` section 5 (`read:packages`).

## 5. First deploy

Actions → **promote** → Run workflow → `target = staging`.
Done when:

```bash
curl -s https://app-hml.mateusdev.io/api/health   # "status":"ok", "version" = the promoted SHA
curl -s https://hml.mateusdev.io                   # contains "Site em construção."
```

Then set up the uptime monitor on `https://app-hml.mateusdev.io/api/health` with an email alert.
