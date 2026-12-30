#!/bin/sh
app=/usr/share/pmx-ide
# Para cada pessoa do computador, na primeira vez, a IDE já abre em português.
ELECTRON_RUN_AS_NODE=1 "$app/pmx-ide" "$app/resources/app/extensions/pmx-ide/setup.ts" >/dev/null 2>&1
exec "$app/pmx-ide" "$@"
