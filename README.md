# Document signing (PDF preview + signature)

Simple web app: preview a PDF, collect a drawn signature and date. Styled to match Arul Health–style neutral UI.

## Run locally

```bash
npm install
npm run dev
```

## Optional env

- `VITE_SIGNING_PDF_URL` — HTTPS URL of a fixed PDF; hides upload (shared signing link).
- Query `?pdf=<url-encoded-https-url>` — same idea without rebuilding.

## Build

```bash
npm run build
npm run preview
```

## Publish to GitHub

This repo is already initialized with an initial commit on `main`.

1. Create an empty repository on [github.com/new](https://github.com/new) (do not add a README; avoid a merge conflict).
2. Add the remote and push (replace `YOUR_USER` and `REPO_NAME`):

```bash
git remote add origin https://github.com/YOUR_USER/REPO_NAME.git
git push -u origin main
```

With [GitHub CLI](https://cli.github.com/) after `gh auth login`:

```bash
gh repo create REPO_NAME --public --source=. --remote=origin --push
```
