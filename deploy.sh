#!/bin/sh
# Build dist/ (only what the site serves) and publish it to Cloudflare Pages.
# Usage: ./deploy.sh            (needs `npx wrangler login` once)
set -e
cd "$(dirname "$0")"
rm -rf dist && mkdir -p dist
rsync -a --exclude node_modules --exclude 'poses/src' --exclude 'thumbs/shots' --exclude '*.psd' app design dist/
# The site lives under /app/: send the bare domain there
cat > dist/index.html <<'HTML'
<!doctype html><meta charset="utf-8"><title>CleverHub</title><meta http-equiv="refresh" content="0; url=/app/"><link rel="canonical" href="/app/"><a href="/app/">CleverHub</a>
HTML
cat > dist/_headers <<'H'
/*.wasm
  Content-Type: application/wasm
  Cache-Control: public, max-age=31536000, immutable
/app/cores/version.json
  Cache-Control: no-cache
/app/thumbs/*
  Cache-Control: public, max-age=604800
H
npx --yes wrangler pages project list >/dev/null 2>&1 || true
npx --yes wrangler pages project create cleverhub --production-branch main 2>/dev/null || true
npx --yes wrangler pages deploy dist --project-name cleverhub --branch main --commit-dirty=true
