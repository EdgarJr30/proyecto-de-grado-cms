#!/bin/sh
# Crea deploy/.env con claves nuevas al azar. No las muestra y nunca pisa un .env existente.
set -eu; cd "$(dirname "$0")"
[ -e .env ] && { echo ".env ya existe; no se toca"; exit 0; }
umask 077
r() { openssl rand -hex 24; }
b() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
J=$(r)$(r)
T="$(printf '{"alg":"HS256","typ":"JWT"}' | b).$(printf '{"role":"anon","exp":4102444800}' | b)"
F=$(printf %s "$T" | openssl dgst -sha256 -hmac "$J" -binary | b)
# Par VAPID (P-256) para las notificaciones push.
K=$(openssl ecparam -name prime256v1 -genkey -noout | openssl ec -outform DER 2>/dev/null | od -An -v -tx1 | tr -d ' \n')
PRIV=$(printf %s "$K" | cut -c15-78); PUB=$(printf %s "$K" | tail -c 130)
case "$K" in 30770201010420*) ;; *) echo "openssl devolvió una clave inesperada"; exit 1;; esac
h64() { printf %s "$1" | perl -pe 's|(..)|chr(hex($1))|ge' | b; }
cat > .env <<X
DB_PASSWORD=$(r)
API_DB_PASSWORD=$(r)
REST_DB_PASSWORD=$(r)
JWT_SECRET=$J
ANON_KEY=$T.$F
VAPID_PUBLIC_KEY=$(h64 "$PUB")
VAPID_PRIVATE_KEY=$(h64 "$PRIV")
MLM_BIND=${MLM_BIND:-127.0.0.1:8090}
X
echo ".env creado"
