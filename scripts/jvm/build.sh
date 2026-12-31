#!/bin/sh
# Bien dich launcher thuong tru -> public/vendor/jvm/server.jar (can JDK 25+)
set -e
cd "$(dirname "$0")"
tmp=$(mktemp -d)
javac --release 25 -g:none -d "$tmp" MnhaServer.java MnhaPatch.java MnhaExit.java
jar --create --file ../../public/vendor/jvm/server.jar -C "$tmp" .
rm -rf "$tmp"
