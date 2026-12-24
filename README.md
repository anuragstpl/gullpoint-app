# Keeper of Gull Point

A lighthouse game for Android and iOS. Night falls on Gull Point and the ships come in:
fishing boats, ferries, cargo ships, each sailing close by a reef it can't see in the dark.
Drag to turn the lamp and keep every ship lit as it passes the rocks; a ship left in the
dark near a reef runs aground. Hold to focus the beam for a longer reach (it burns oil twice
as fast), and sound the horn when fog rolls in. Bring enough ships through by dawn and the
harbour pays your wages: buy a wider lens, a louder horn, a bigger tank. Crews send
postcards; the keeper's log remembers every night.

Free, with ads from Google AdMob: a banner on menu screens only (never during a night), an
optional video for a full tank or to refill an empty lamp, and an occasional full-screen ad
between nights (never in the first three, at most every third).

Built with [Tauri 2](https://tauri.app): a Rust core shared by Android and iOS, and an
HTML/TypeScript interface drawn on canvas.

## Layout

| Path | What |
| --- | --- |
| `crates/gullpoint-core` | Each night's sea (reefs, fog, ships and their courses), oil, the log, wages, postcards, upgrades (with tests) |
| `src-tauri` | One `core` command into the Rust rules, and the progress file |
| `src/screens.ts` | Title, the night, the keeper's log, the logbook |
| `src/kit` | Shared game kit: ads (banner, rewarded, interstitial pacing), sound, screens, loop |
| `plugins/mobilekit` | Native side (Kotlin/Swift): AdMob, safe-area insets, system bars, rating prompt |
| `scripts/smoke` | Emulator smoke test and store screenshot run |

## Build

```sh
npm ci
cargo test --manifest-path crates/gullpoint-core/Cargo.toml
npm run tauri android build -- --debug --apk --target aarch64
```

## Privacy

See [PRIVACY.md](PRIVACY.md). No account, no permissions; progress stays on the phone.
