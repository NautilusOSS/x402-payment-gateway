# Deployment

## AWS Amplify (LendPay web app)

[AWS Amplify Hosting](https://docs.aws.amazon.com/amplify/latest/userguide/welcome.html) builds a static site from your frontend and serves it over HTTPS. The LendPay UI is a **Vite + React** app in the separate **`lendpay-app`** repository (not this backend repo).

### 1. Connect the app repository

1. In the AWS console, open **Amplify** → **Create new app** → **Host web app** (or **Deploy without Git** if you upload artifacts manually; Git is the usual path).
2. Choose your Git provider (GitHub, GitLab, Bitbucket, or CodeCommit) and authorize AWS.
3. Select the **`lendpay-app`** repository and the branch you want to deploy (for example `main`).

### 2. Build configuration

The `lendpay-app` repo includes **`amplify.yml`** at the repo root so Amplify always publishes **`dist/`**. You can paste the same contents in the console if you prefer not to commit the file. It looks like this:

```yaml
version: 1
frontend:
  phases:
    preBuild:
      commands:
        - npm ci
    build:
      commands:
        - npm run build
  artifacts:
    baseDirectory: dist
    files:
      - "**/*"
  cache:
    paths:
      - node_modules/**/*
```

- **Build output directory** must be **`dist`** (Vite’s default).
- **Install command**: `npm ci` (requires a committed lockfile). Use `npm install` only if you do not use a lockfile.

If builds fail on Node version, pin one Amplify supports (for example **20**): in **App settings → Build settings → Build image settings**, set the image that includes your Node version, or add a `preBuild` step with `nvm install 20` / `nvm use 20` before `npm ci` if your build image uses `nvm`.

### 3. Environment variables

In Amplify: **App settings → Environment variables**, add the variables your production build needs. Any name starting with **`VITE_`** is inlined at **build** time.

See the frontend doc for meanings and defaults: `lendpay-app/docs/index.md`.

Minimum for a working production bundle against a hosted gateway:

| Name | Notes |
| ---- | ----- |
| `VITE_GATEWAY_BASE_URL` | Full HTTPS base URL of this gateway (no trailing slash). Required in production; without it the client falls back to `http://localhost:3001`. |
| `VITE_WC_PROJECT_ID` | WalletConnect Cloud project id so RainbowKit can open wallets. |
| `VITE_SITE_URL` or `SITE_URL` | Canonical site URL for SEO tags (no trailing slash), for example `https://your-domain.com`. |

Add any other `VITE_*` values you use (RPC URL, gateway token, x402 dev fallbacks, etc.) per `lendpay-app/docs/index.md`.

After changing variables, trigger a **new deployment** so the next build picks them up.

### 4. SPA routing (React Router)

The app uses **`BrowserRouter`**. Direct loads and refreshes on deep links must be served **`index.html`**. In Amplify: **App settings → Rewrites and redirects** → add a rule:

- **Source address**: `/<*>` (or the SPA pattern Amplify suggests in the console).
- **Target address**: `/index.html`.
- **Type**: **Rewrite (200)** — not a redirect to another host.

Without this, routes other than `/` can return **404** from the CDN.

### 5. Custom domain (optional)

Under **Domain management**, attach your domain and TLS certificate. Set `VITE_SITE_URL` (and any other URLs you expose in the UI) to match the **canonical** HTTPS URL you ship to users.

### 6. Gateway (this backend) and CORS

Amplify does **not** replace hosting for this **Express** API. Run the gateway on a host you control (ECS, EC2, App Runner, Fly.io, etc.) and set **`VITE_GATEWAY_BASE_URL`** on Amplify to that API’s public URL.

This server optionally restricts CORS with **`CORS_ORIGIN`**: comma-separated allowed origins (no trailing slashes). For production, include:

- Your Amplify **production** URL (for example `https://main.d1234567890.amplifyapp.com` or your custom domain).
- Any **preview** branch URLs you use for QA, if the browser will call the API from those origins.

If `CORS_ORIGIN` is unset, the gateway allows any origin (convenient for experiments, not ideal for locked-down production).

### 7. Verify

1. Open the Amplify app URL; confirm the UI loads.
2. Complete a flow that hits the gateway; confirm network calls go to **`VITE_GATEWAY_BASE_URL`** and succeed (no CORS errors in the browser console).
3. Test a **deep link** (refresh on a nested route) after adding the SPA rewrite.

### 8. Troubleshooting: `HTTP/2 404` and `Server: AmazonS3`

If `curl -I https://main.<id>.amplifyapp.com/` returns **404** with **`Server: AmazonS3`** (and CloudFront `x-cache: Error from cloudfront`), the CDN is serving your hosting bucket but **there is no object for `/`** — almost always a **deploy or artifact path** problem, not the SPA rewrite rules (those mainly affect non-root routes).

Checklist:

1. **Repository is the Vite app, not the API**  
   If Amplify is wired to **`lendpay-backend`**, `npm run build` produces **Node** files under `dist/` (no `index.html`). Hosting expects a static site; **`/` will 404**. Connect **`lendpay-app`** instead (or a monorepo path whose build emits `dist/index.html`).

2. **Hosting build must succeed**  
   In Amplify: open the latest **Deployment** for branch `main`. Confirm the pipeline is **green** end-to-end (build **and** deploy). A failed build often still leaves an old or empty bucket → 404.

3. **Artifact directory must be `dist`**  
   Vite writes to **`dist/`**, not `build/`. In **App settings → Build settings**, ensure **Output directory** is **`dist`**, or rely on the committed **`amplify.yml`** at the root of `lendpay-app` (it sets `baseDirectory: dist`). If Amplify was left on a Create React App default (`build`), the deploy uploads the wrong folder and `/index.html` never exists.

4. **Monorepo**  
   If the Git repo root is **not** the Vite project (e.g. parent folder contains both app and backend), set **Monorepo app root** in the Amplify console to the directory that contains `package.json` and `vite.config.ts`, or use an `amplify.yml` with [`applications` / `appRoot`](https://docs.aws.amazon.com/amplify/latest/userguide/monorepo-configuration.html).

5. **`npm ci` requires `package-lock.json`**  
   If the lockfile is missing or out of sync, `preBuild` fails; fix the lockfile or temporarily use `npm install` in `amplify.yml` (less ideal for reproducible builds).

6. **Sanity-check locally**  
   Run `npm ci && npm run build` in `lendpay-app` and confirm **`dist/index.html`** exists before relying on Amplify.

The curl header `-H 'Referer;'` is malformed (no header value); use `-H 'Referer: https://example.com'` or omit it. It should not cause a 404 on `/` by itself.

---

## This backend (workflow gateway)

Build with `npm run build`, run with `npm start` (Node **≥ 20**). Configure secrets and `CORS_ORIGIN` via the environment of whatever compute platform you use. See **`.env.example`** in this repository for variable names.
