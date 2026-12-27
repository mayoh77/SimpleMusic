#!/bin/sh
# Bündelt pdf.js samt Worker zu vendor/pdf.js, damit es ohne Server und ohne Modul-Import läuft.
set -e
out=$(cd "$(dirname "$0")" && pwd)/pdf.js
tmp=$(mktemp -d)
cd "$tmp"
npm init -y >/dev/null
npm i --silent pdfjs-dist@4.10.38 esbuild@0.25
cat > entry.mjs <<'JS'
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import * as pdf from 'pdfjs-dist/legacy/build/pdf.mjs';
globalThis.pdfjsWorker = worker;
globalThis.pdfjsLib = pdf;
JS
npx esbuild entry.mjs --bundle --minify --format=iife --platform=browser --charset=utf8 --define:import.meta.url='""' --external:canvas --external:fs --external:http --external:https --external:url --external:path2d --outfile="$out"
rm -rf "$tmp"
