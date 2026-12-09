#!/bin/bash
# Weekmenu launcher for macOS: double-click to start the app in your browser.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is niet gevonden. Installeer Node.js 20 of nieuwer via https://nodejs.org en probeer opnieuw."
  read -r -p "Druk op Enter om te sluiten."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Eerste start: onderdelen installeren..."
  if ! npm install; then
    echo "Installeren is mislukt."
    read -r -p "Druk op Enter om te sluiten."
    exit 1
  fi
fi

OPEN="--open"
[ "$1" = "--no-open" ] && OPEN=""

echo "Weekmenu start op http://127.0.0.1:5183  (sluit dit venster om te stoppen)"
if ! npm run dev -- $OPEN; then
  echo
  echo "Weekmenu kon niet starten. Draait het al? Open dan http://127.0.0.1:5183"
  read -r -p "Druk op Enter om te sluiten."
fi
