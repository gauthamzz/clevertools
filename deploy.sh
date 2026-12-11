#!/bin/sh
# Build the site (seo/build.mjs → site/: one real page per address, /pdf/compress/ etc.), copy it into dist/ as plain files,
# and publish dist/ to Cloudflare Pages, which serves each folder's index.html at its clean address and 404.html for the rest.
# Usage: ./deploy.sh            (needs `npx wrangler login` once)
#        ./deploy.sh --no-push  (build dist/ only; check it with: python3 -m http.server 4793 -d dist)
set -e
cd "$(dirname "$0")"
node app/jobs/make-manifest.mjs # the tool lists pages use before loading the tool files (app/jobs/manifest.js, where.js)
node seo/build.mjs
rm -rf dist && mkdir -p dist
# site/ links to the real app/ and design/ files (symlinks, for development): -L copies the files themselves.
# Only what site/ links to goes out, never research/, the design drafts or the big source folders.
rsync -aL --exclude node_modules --exclude 'poses/src' --exclude 'thumbs/shots' --exclude '*.psd' --exclude '.DS_Store' site/ dist/
# /app/ is not a page on the live site: _redirects (from the build) sends it to /, and its local stand-in page is dropped
rm -f dist/app/index.html
# Smaller JS and CSS (esbuild from a local node_modules; nothing is installed). Only dist/ is changed, never the source.
node minify.mjs dist
# Host rules on top of the build's own _headers (cache and safety headers)
cat >> dist/_headers <<'H'

/*.wasm
  Content-Type: application/wasm
  Cache-Control: public, max-age=31536000, immutable
/app/cores/version.json
  Cache-Control: no-cache
H
# Cloudflare Pages: at most 20,000 files and 25 MiB a file
n=$(find dist -type f | wc -l | tr -d ' ')
big=$(find dist -type f -size +25M)
[ "$n" -le 20000 ] || { echo "dist/ has $n files (Cloudflare Pages allows 20,000)"; exit 1; }
[ -z "$big" ] || { echo "Files over 25 MiB: $big"; exit 1; }
echo "dist/ ready: $n files, $(du -sh dist | cut -f1)"
[ "$1" = "--no-push" ] && exit 0
# The Pages project keeps its old name (cleverhubapp); clevertools.app is attached to it as a custom domain in Cloudflare.
npx --yes wrangler pages project list >/dev/null 2>&1 || true
npx --yes wrangler pages project create cleverhubapp --production-branch main 2>/dev/null || true
npx --yes wrangler pages deploy dist --project-name cleverhubapp --branch main --commit-dirty=true
