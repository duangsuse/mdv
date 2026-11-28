#!/bin/sh
#.: sudo usermod -aG keyd $USER; newgrp keyd
# LINK=6 TEXT=5 for no-sel
# Temporary keyd binding. Pointer over a TG message: copy link first (clip.mjs keeps the id), then copy text.
KEY=${1-control.d} LINK=${LINK-5} TEXT=${TEXT-2}
downs() { i=0; while [ $i -lt $1 ]; do printf 'down 20ms '; i=$((i+1)); done; }
keyd bind reset "$KEY = macro(rightmouse 250ms $(downs $LINK)enter 500ms rightmouse 250ms $(downs $TEXT)enter)" || exit 1
trap 'keyd bind reset' EXIT INT TERM
echo "keyd: $KEY → TG copy link(#$LINK) → text(#$TEXT); Ctrl-C to restore" >&2
sleep infinity
