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
| `DEPLOY_SSH_KEY`  | Private key whose public half is in `deploy`'s `authorized_keys` on the VPS         |

For `prod`, add yourself as a required reviewer so every production deploy needs a click.

Also add a repository variable (Settings → Secrets and variables → Actions → **Variables**) for the
panel's build-time "Ver o site" link:

| Variable               | Value                                                                      |
| ---------------------- | -------------------------------------------------------------------------- |
| `VITE_PUBLIC_SITE_URL` | Public site URL passed to `web.Dockerfile` (e.g. `https://hml.mateusdev.io`) |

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
