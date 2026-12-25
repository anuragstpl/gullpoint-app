#!/usr/bin/env bash
# Smoke test on an emulator: a night kept by the autopilot, a poorly kept night (it repeats),
# the logbook, back to the title.
PKG=com.anuragstpl.gullpoint
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
shot 01-title
connect
js "JSON.stringify({banner: getComputedStyle(document.documentElement).getPropertyValue('--banner'), top: getComputedStyle(document.documentElement).getPropertyValue('--top'), text: __g.text().slice(0,60)})"
js "__g.autoNight(1, 20)"
shot 02-night
js "__g.autoNight(1)"
shot 03-log
js "__g.autoNight(0.1)"
shot 04-log-2
js "(async()=>{__g.go.logbook(); await new Promise(r=>setTimeout(r,1500)); return __g.text().slice(0,160)})()"
shot 05-logbook
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return __g.core('state',{})})()"
shot 06-title
finish
