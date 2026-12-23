#!/bin/sh
# À relancer après avoir ajouté une classe Tailwind dans index.html ou js/ (outil officiel v3.4.17).
cd "$(dirname "$0")/.." && "${TAILWIND:-$HOME/Tools/tailwind-3.4.17/tailwindcss-windows-x64.exe}" -c outils/tailwind.config.js -i outils/tailwind.entree.css -o tailwind.css --minify
