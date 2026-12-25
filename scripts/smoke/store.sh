#!/usr/bin/env bash
# Store screenshots (1080x1920, no banner).
PKG=com.anuragstpl.gullpoint
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
source "$(dirname "$0")/${STORE_HEAD:-store-head.sh}"
store_setup
for i in 1 2; do js "__g.autoNight(1)"; done
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return 'ok'})()"
sshot 1-title 1
js "__g.autoNight(1, 26)"
sshot 2-night 0
js "__g.autoNight(1)"
sshot 3-log 1
js "__g.autoNight(1, 40)"
sshot 4-night-busy 0
js "(async()=>{__g.go.logbook(); await new Promise(r=>setTimeout(r,1500)); return 'ok'})()"
sshot 5-logbook 1
finish
