// Keeper of Gull Point: title, the night (turn the beam so every ship sees the rocks in time),
// the keeper's log, the logbook (upgrades, postcards, past nights), settings.
import titleSvg from "./title.svg.txt?raw";
import { afterRound } from "./kit/adplan";
import { core } from "./kit/core";
import { icon } from "./kit/icons";
import { Loop, Stage } from "./kit/loop";
import { keepAwake, rewardedReady, showRewarded } from "./kit/native";
import { askIfDue, noteGoodMoment } from "./kit/review";
import { settingsScreen } from "./kit/settings";
import { sfx, vibrate } from "./kit/sound";
import { go, h, sheet, svg, toast, type Screen } from "./kit/ui";

interface P {
  x: number;
  y: number;
}
interface Ship {
  id: number;
  name: string;
  kind: string;
  color: string;
  at: number;
  path: P[];
  speed: number;
}
interface Night {
  night: number;
  weather: string;
  lighthouse: P;
  rocks: Array<{ x: number; y: number; r: number }>;
  ships: Ship[];
  fog: Array<{ x: number; y: number; r: number; dx: number; at: number }>;
  oil: number;
  beam_half: number;
  beam_reach: number;
  grace: number;
  horn_cooldown: number;
  goal: number;
}
interface Upgrade {
  id: string;
  name: string;
  perk: string;
  level: number;
  max: number;
  cost: number | null;
}
interface LogNight {
  night: number;
  weather: string;
  safe: number;
  total: number;
  entries: [string, string][];
}
interface State {
  night: number;
  wages: number;
  saved: number;
  fullTank: boolean;
  postcardsFound: number;
  postcardsTotal: number;
  log: LogNight[];
  upgrades: Upgrade[];
}
interface Result {
  night: number;
  weather: string;
  safe: number;
  lost: number;
  total: number;
  goal: number;
  passed: boolean;
  wages: number;
  totalWages: number;
  oilLeft: number;
  entries: [string, string][];
  postcard: { from: string; text: string } | null;
  postcardsFound: number;
  postcardsTotal: number;
  nextNight: number;
  canFullTank: boolean;
}

const err = (e: unknown) => toast(String((e as Error).message || e));

// ---- Title -----------------------------------------------------------------------------

export function titleScreen(): Screen {
  let root: HTMLElement;
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen", style: { paddingTop: "0" } });
      return root;
    },
    async mounted() {
      const st = await core<State>("state").catch(() => null);
      root.append(
        h("div", { class: "title-art", style: { position: "relative" } }, svg(titleSvg), h("button", { class: "icon-btn", "aria-label": "Settings", html: icon.gear, style: { position: "absolute", right: "16px", top: "calc(var(--top) + 12px)" }, onclick: () => go(settings()) })),
        h("h1", { class: "big-title", style: { marginTop: "8px" }, html: "Keeper of<br><em>Gull Point</em>" }),
        h("p", { class: "muted", style: { fontSize: "17px", marginTop: "6px" } }, "Steer the beam. Bring every ship past the rocks before the oil runs low."),
        h("div", { class: "spacer" }),
        h("div", { class: "col" }, h("button", { class: "btn primary wide", id: "btn-light", onclick: () => (sfx.tap(), startNight()) }, `Light the lamp · Night ${st?.night ?? 1}`), h("button", { class: "btn wide", onclick: () => go(logbookScreen()) }, "Keeper's logbook")),
      );
    },
    back: () => false,
  };
}

function settings(): Screen {
  return settingsScreen({
    about: "Keeper of Gull Point is a game about keeping a lighthouse: turn the beam so every ship sees the rocks in time. It is free and shows ads from Google AdMob.",
    privacy: "anuragstpl.github.io/gullpoint/privacy",
    onReset: async () => void (await core("reset")),
    back: () => go(titleScreen()),
    backIcon: icon.back,
  });
}

async function startNight(): Promise<void> {
  try {
    go(nightScreen(await core<Night>("start")));
  } catch (e) {
    err(e);
  }
}

// ---- The night -------------------------------------------------------------------------

interface Live {
  s: Ship;
  seg: number;
  t: number; // 0..1 along the segment
  dark: number; // seconds since last lit
  state: "sail" | "safe" | "lost";
  sink: number;
  danger: boolean;
  trail: P[];
}

export function nightScreen(n: Night): Screen {
  let clock = 0;
  let next = 0;
  const live: Live[] = [];
  let angle = -Math.PI / 2;
  let target = angle;
  let focus = false;
  let oil = n.oil;
  let horn = 0; // seconds of horn effect left
  let hornCd = 0;
  let refilled = false;
  let paused = false;
  let ended = false;
  let stage: Stage;
  let loop: Loop;
  const els: Record<string, HTMLElement> = {};
  const safe: number[] = [];
  const lost: number[] = [];

  const X = (x: number) => x * stage.w;
  const Y = (y: number) => y * stage.h;
  const LH = () => ({ x: X(n.lighthouse.x), y: Y(n.lighthouse.y) });

  const pos = (l: Live): P => {
    const a = l.s.path[l.seg];
    const b = l.s.path[l.seg + 1];
    return { x: X(a.x + (b.x - a.x) * l.t), y: Y(a.y + (b.y - a.y) * l.t) };
  };
  const heading = (l: Live) => {
    const a = l.s.path[l.seg];
    const b = l.s.path[l.seg + 1];
    return Math.atan2(Y(b.y) - Y(a.y), X(b.x) - X(a.x));
  };
  const fogAt = (p: P) =>
    n.fog.some((f) => {
      if (clock < f.at) return false;
      const fx = X(f.x + f.dx * (clock - f.at));
      return Math.hypot(p.x - fx, p.y - Y(f.y)) < f.r * stage.w;
    });
  const lit = (p: P) => {
    if (oil <= 0) return false;
    const lh = LH();
    const d = Math.hypot(p.x - lh.x, p.y - lh.y);
    const reach = n.beam_reach * stage.h * (focus ? 1.25 : 1);
    if (d > reach) return false;
    let da = Math.atan2(p.y - lh.y, p.x - lh.x) - angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    const half = n.beam_half * (focus ? 0.6 : 1);
    if (Math.abs(da) > half) return false;
    return !fogAt(p) || horn > 0;
  };

  const hud = () => {
    const pct = Math.max(0, Math.round((oil / n.oil) * 100));
    els.oilpct.textContent = `${pct}%`;
    (els.oilbar.firstChild as HTMLElement).style.width = `${pct}%`;
    els.ships.textContent = `${safe.length}/${n.ships.length}`;
    (els.horn as HTMLButtonElement).disabled = hornCd > 0;
    els.horn.textContent = hornCd > 0 ? `Horn · ${Math.ceil(hornCd)}s` : "Sound the horn";
  };

  const steer = (e: PointerEvent) => {
    if (paused || ended) return;
    const p = stage.at(e);
    const lh = LH();
    let a = Math.atan2(p.y - lh.y, p.x - lh.x);
    if (a > 0) a = p.x < lh.x ? -Math.PI + 0.05 : -0.05;
    target = Math.max(-Math.PI + 0.05, Math.min(-0.05, a));
    els.drag.style.opacity = "0";
  };

  const end = async () => {
    if (ended) return;
    ended = true;
    loop.stop();
    keepAwake(false);
    try {
      const r = await core<Result>("finish", { safe, lost, oil_left: Math.max(0, oil) });
      await afterRound();
      go(logScreen(r));
    } catch (e) {
      err(e);
      go(titleScreen());
    }
  };

  const outOfOil = async () => {
    if (refilled || !rewardedReady()) return;
    paused = true;
    const v = await sheet(h("div", { class: "col" }, h("h2", {}, "The lamp is out of oil"), h("p", { class: "muted" }, "Ships near the rocks can't see them in the dark.")), [
      { label: "Watch an ad: refill half the tank", value: "ad", kind: "reward" },
      { label: "Let the lamp go out", value: "no" },
    ]);
    refilled = true;
    if (v === "ad" && (await showRewarded())) oil = n.oil * 0.5;
    paused = false;
  };

  const step = (dt: number) => {
    if (paused || ended) return draw();
    clock += dt;
    // the lamp turns smoothly towards the finger
    let d = target - angle;
    angle += d * Math.min(1, dt * 10);
    if (oil > 0) {
      oil -= dt * (focus ? 2 : 1);
      if (oil <= 0) {
        oil = 0;
        sfx.thud();
        void outOfOil();
      }
    }
    horn = Math.max(0, horn - dt);
    hornCd = Math.max(0, hornCd - dt);
    while (next < n.ships.length && n.ships[next].at <= clock) {
      live.push({ s: n.ships[next++], seg: 0, t: 0, dark: 0, state: "sail", sink: 0, danger: false, trail: [] });
    }
    for (const l of live) {
      if (l.state === "lost") {
        l.sink = Math.min(1, l.sink + dt * 0.6);
        continue;
      }
      if (l.state !== "sail") continue;
      const a = l.s.path[l.seg];
      const b = l.s.path[l.seg + 1];
      const len = Math.hypot(X(b.x) - X(a.x), Y(b.y) - Y(a.y));
      l.t += (l.s.speed * stage.h * dt) / Math.max(1, len);
      if (l.t >= 1) {
        l.t = 0;
        l.seg++;
        if (l.seg >= l.s.path.length - 1) {
          l.seg = l.s.path.length - 2;
          l.t = 1;
          l.state = "safe";
          safe.push(l.s.id);
          sfx.good();
          continue;
        }
      }
      const p = pos(l);
      if (Math.floor(clock * 6) !== Math.floor((clock - dt) * 6)) {
        l.trail.push(p);
        if (l.trail.length > 14) l.trail.shift();
      }
      if (lit(p)) l.dark = 0;
      else l.dark += dt;
      l.danger = n.rocks.some((r) => Math.hypot(p.x - X(r.x), p.y - Y(r.y)) < r.r * stage.w + 34);
      if (l.danger && l.dark > n.grace) {
        l.state = "lost";
        lost.push(l.s.id);
        sfx.bad();
        vibrate(80);
      }
    }
    if (next >= n.ships.length && live.every((l) => l.state !== "sail")) setTimeout(() => void end(), 900);
    const fogNow = n.fog.some((f) => clock >= f.at && clock < f.at + 60);
    els.fog.style.opacity = fogNow ? "1" : "0";
    if (Math.floor(clock * 4) !== Math.floor((clock - dt) * 4)) hud();
    draw();
  };

  const draw = () => {
    const c = stage.ctx;
    const w = stage.w;
    const hh = stage.h;
    c.clearRect(0, 0, w, hh);
    c.fillStyle = "#0C2240";
    c.fillRect(0, 0, w, hh);
    // waves
    c.strokeStyle = "#163A63";
    c.lineWidth = 2;
    for (let k = 0; k < 7; k++) {
      const y = (k + 0.5) * (hh / 7) + Math.sin(clock * 0.8 + k) * 3;
      c.beginPath();
      for (let x = 0; x <= w; x += 20) {
        const yy = y + Math.sin((x + clock * 30 + k * 40) / 40) * 4;
        x ? c.lineTo(x, yy) : c.moveTo(x, yy);
      }
      c.stroke();
    }
    const lh = LH();
    // beam
    if (oil > 0) {
      const half = n.beam_half * (focus ? 0.6 : 1);
      const reach = n.beam_reach * hh * (focus ? 1.25 : 1);
      const g = c.createRadialGradient(lh.x, lh.y, 10, lh.x, lh.y, reach);
      g.addColorStop(0, focus ? "rgba(255,212,92,0.85)" : "rgba(255,212,92,0.7)");
      g.addColorStop(1, "rgba(255,212,92,0.03)");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(lh.x, lh.y);
      c.arc(lh.x, lh.y, reach, angle - half, angle + half);
      c.closePath();
      c.fill();
    }
    // rocks: faint in the dark, clear in the beam
    for (const r of n.rocks) {
      const p = { x: X(r.x), y: Y(r.y) };
      const seen = lit(p);
      const R = r.r * w;
      c.fillStyle = seen ? "#3A4B60" : "#1A2B40";
      c.strokeStyle = seen ? "#7F92A8" : "#22344A";
      c.lineWidth = 2;
      c.beginPath();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const rr = R * (0.75 + ((k * 37) % 10) / 30);
        k ? c.lineTo(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr) : c.moveTo(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr);
      }
      c.closePath();
      c.fill();
      c.stroke();
      if (seen) {
        c.strokeStyle = "rgba(255,255,255,0.55)";
        c.beginPath();
        c.arc(p.x, p.y, R + 6 + Math.sin(clock * 3) * 2, 0.2, 1.4);
        c.stroke();
      }
    }
    // fog
    for (const f of n.fog) {
      if (clock < f.at) continue;
      const fx = X(f.x + f.dx * (clock - f.at));
      const g = c.createRadialGradient(fx, Y(f.y), 10, fx, Y(f.y), f.r * w);
      g.addColorStop(0, horn > 0 ? "rgba(200,215,230,0.35)" : "rgba(160,180,200,0.75)");
      g.addColorStop(1, "rgba(160,180,200,0)");
      c.fillStyle = g;
      c.beginPath();
      c.arc(fx, Y(f.y), f.r * w, 0, Math.PI * 2);
      c.fill();
    }
    // ships
    for (const l of live) {
      if (l.state === "safe") continue;
      const p = pos(l);
      if (l.state === "sail") {
        c.strokeStyle = "rgba(255,255,255,0.18)";
        c.lineWidth = 2;
        c.beginPath();
        l.trail.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
        c.lineTo(p.x, p.y);
        c.stroke();
      }
      c.save();
      c.translate(p.x, p.y);
      c.rotate(heading(l) + Math.PI / 2);
      c.globalAlpha = l.state === "lost" ? 1 - l.sink : fogAt(p) && horn <= 0 ? 0.35 : 1;
      const s = l.s.kind === "cargo ship" || l.s.kind === "ferry" ? 1.25 : 1;
      c.fillStyle = l.s.color;
      c.strokeStyle = "#F6EFD9";
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(0, -18 * s);
      c.quadraticCurveTo(10 * s, -8 * s, 10 * s, 6 * s);
      c.lineTo(10 * s, 16 * s);
      c.lineTo(-10 * s, 16 * s);
      c.lineTo(-10 * s, 6 * s);
      c.quadraticCurveTo(-10 * s, -8 * s, 0, -18 * s);
      c.fill();
      c.stroke();
      c.fillStyle = "#F6EFD9";
      c.fillRect(-6 * s, 0, 12 * s, 8 * s);
      c.restore();
      c.globalAlpha = 1;
      if (l.state === "sail" && l.danger && l.dark > 0.15) {
        const k = Math.min(1, l.dark / n.grace);
        c.strokeStyle = `rgba(255,90,78,${0.4 + 0.6 * k})`;
        c.lineWidth = 3;
        c.beginPath();
        c.arc(p.x, p.y, 26 + Math.sin(clock * 12) * 3, 0, Math.PI * 2 * (1 - k));
        c.stroke();
      }
      if (l.state === "sail" && lit(p)) {
        c.fillStyle = "rgba(11,29,51,0.8)";
        c.font = `600 11px "Lexend", sans-serif`;
        const tw = c.measureText(l.s.name).width + 12;
        c.fillRect(p.x - tw / 2, p.y + 22, tw, 17);
        c.fillStyle = "#F6EFD9";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(l.s.name, p.x, p.y + 31);
      }
    }
    // lighthouse
    const g = c.createRadialGradient(lh.x, lh.y, 4, lh.x, lh.y, 70);
    g.addColorStop(0, oil > 0 ? "rgba(255,212,92,0.6)" : "rgba(120,120,120,0.3)");
    g.addColorStop(1, "rgba(255,212,92,0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(lh.x, lh.y, 70, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#1B2733";
    c.beginPath();
    c.moveTo(lh.x - 50, hh);
    c.quadraticCurveTo(lh.x - 40, lh.y - 4, lh.x, lh.y - 10);
    c.quadraticCurveTo(lh.x + 40, lh.y - 4, lh.x + 50, hh);
    c.fill();
    c.fillStyle = "#F6EFD9";
    c.strokeStyle = "#C2402F";
    c.lineWidth = 6;
    c.beginPath();
    c.arc(lh.x, lh.y, 18, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.fillStyle = oil > 0 ? "#FFD45C" : "#666";
    c.beginPath();
    c.arc(lh.x, lh.y, 8, 0, Math.PI * 2);
    c.fill();
  };

  const leave = () => {
    paused = true;
    void sheet(h("div", { class: "col" }, h("h2", {}, "Leave the lamp?"), h("p", { class: "muted" }, "Tonight ends now, and the night starts again next time.")), [
      { label: "Keep watch", value: "stay", kind: "primary" },
      { label: "Leave", value: "leave" },
    ]).then((v) => {
      if (v === "leave") {
        ended = true;
        loop.stop();
        keepAwake(false);
        go(titleScreen());
      } else paused = false;
    });
    return true;
  };

  const blow = () => {
    if (hornCd > 0 || paused) return;
    horn = 4;
    hornCd = n.horn_cooldown;
    sfx.horn();
    vibrate(30);
    for (const l of live) if (l.state === "sail" && fogAt(pos(l))) l.dark = 0;
    hud();
  };

  return {
    banner: false,
    render() {
      els.oilpct = h("span", { style: { color: "var(--accent)" } }, "100%");
      els.oilbar = h("div", { class: "timebar" }, h("i", { style: { width: "100%" } }));
      els.ships = h("div", { style: { fontWeight: "800", fontSize: "18px", lineHeight: "1.1" } }, `0/${n.ships.length}`);
      els.fog = h("div", { class: "glass fogchip", style: { opacity: "0" } }, "Fog rolling in · sound the horn");
      els.horn = h("button", { class: "btn", id: "btn-horn", onclick: blow }, "Sound the horn");
      els.focus = h("button", { class: "btn focus", id: "btn-focus" }, "Hold to focus");
      els.drag = h("div", { class: "drag-hint", style: { bottom: "calc(var(--bottom) + 84px)" } }, "Drag anywhere to turn the lamp");
      const sea = h("div", { class: "sea", onpointerdown: steer, onpointermove: (e: PointerEvent) => (e.buttons || e.pointerType === "touch") && steer(e) }, h("canvas", { "aria-label": "The sea at night" }));
      return h(
        "div",
        { class: "screen play", style: { padding: "0" } },
        sea,
        h(
          "div",
          { class: "overlay", style: { top: "calc(var(--top) + 14px)" } },
          h("button", { class: "icon-btn", "aria-label": "Pause", html: icon.pause, onclick: leave }),
          h("div", { class: "glass oil" }, h("div", { class: "row" }, h("span", {}, "Lamp oil"), els.oilpct), els.oilbar),
          h("div", { class: "glass", style: { textAlign: "center" } }, els.ships, h("div", { class: "muted", style: { fontSize: "11.5px" } }, "ships safe")),
        ),
        h("div", { class: "overlay", style: { top: "calc(var(--top) + 76px)" } }, els.fog),
        els.drag,
        h("div", { class: "playbtns", style: { bottom: "calc(var(--bottom) + 18px)" } }, els.horn, els.focus),
      );
    },
    mounted(root) {
      stage = new Stage(root.querySelector("canvas")!, () => draw());
      const f = els.focus;
      const on = (e: Event) => {
        e.preventDefault();
        focus = true;
        f.classList.add("on");
      };
      const off = () => {
        focus = false;
        f.classList.remove("on");
      };
      f.addEventListener("pointerdown", on);
      f.addEventListener("pointerup", off);
      f.addEventListener("pointerleave", off);
      f.addEventListener("pointercancel", off);
      keepAwake(true);
      hud();
      loop = new Loop(step);
      loop.start();
      (window as unknown as Record<string, unknown>).__night = {
        state: () => ({ clock, safe: safe.length, lost: lost.length, oil, total: n.ships.length, next, ended }),
        // autopilot: point the beam at the sailing ship nearest to danger, blow the horn in fog
        auto: (skill = 1) => {
          const tick = () => {
            if (ended) return;
            const sailing = live.filter((l) => l.state === "sail");
            const need = sailing
              .map((l) => ({ l, p: pos(l) }))
              .map((x) => ({ ...x, risk: Math.min(...n.rocks.map((r) => Math.hypot(x.p.x - X(r.x), x.p.y - Y(r.y)) - r.r * stage.w)) - x.l.dark * 40 }))
              .sort((a, b) => a.risk - b.risk);
            if (need[0] && Math.random() < skill) {
              const lh = LH();
              target = Math.max(-Math.PI + 0.05, Math.min(-0.05, Math.atan2(need[0].p.y - lh.y, need[0].p.x - lh.x)));
              if (fogAt(need[0].p) && hornCd <= 0) blow();
            }
            setTimeout(tick, 120);
          };
          tick();
        },
      };
    },
    leave() {
      loop?.stop();
      stage?.dispose();
    },
    back: leave,
  };
}

// ---- The log after a night -------------------------------------------------------------

export function logScreen(r: Result): Screen {
  return {
    banner: true,
    render() {
      const tank = r.canFullTank
        ? h("button", {
            class: "btn reward wide",
            id: "btn-tank",
            html: `${icon.ad} Watch an ad: start tonight with a full tank`,
            onclick: async (e: Event) => {
              if (!rewardedReady()) return toast("No ad is ready yet. Try again in a moment.");
              if (await showRewarded()) {
                try {
                  await core("full_tank");
                  sfx.good();
                  toast("The tank is full for tonight");
                  (e.target as HTMLElement).closest("button")?.remove();
                } catch (x) {
                  err(x);
                }
              }
            },
          })
        : "";
      return h(
        "div",
        { class: "screen" },
        h(
          "div",
          { class: "log" },
          h("div", { class: "row" }, h("span", { class: "eyebrow grow" }, "Keeper's log"), h("span", { style: { fontSize: "13px", fontWeight: "600", color: "#6b5f48" } }, `Night ${r.night} · ${r.weather.toLowerCase()}`)),
          h("h1", { style: { fontSize: "29px", margin: "8px 0" } }, r.passed ? `${r.safe} ships passed safely` : `Only ${r.safe} of ${r.total} got through`),
          r.entries.map(([t, e]) => h("div", { class: "entry" }, h("b", {}, t), h("span", {}, e))),
          r.passed ? "" : h("p", { style: { marginTop: "8px", fontSize: "14px", color: "#7a2e22" } }, `Bring ${r.goal} ships through to move on. Tonight starts again.`),
        ),
        h("div", { class: "stats", style: { gridTemplateColumns: "1fr 1fr", marginTop: "12px" } }, h("div", { class: "stat" }, h("b", { style: { color: "var(--accent)" } }, `${r.oilLeft}%`), h("span", {}, "oil left at dawn")), h("div", { class: "stat" }, h("b", {}, `+${r.wages}`), h("span", {}, "wages from the harbour"))),
        r.postcard ? h("div", { class: "card", style: { marginTop: "10px" } }, h("div", { class: "eyebrow" }, `A postcard from the ${r.postcard.from}`), h("p", { style: { marginTop: "4px" } }, `“${r.postcard.text}”`)) : "",
        h("button", { class: "item", style: { marginTop: "10px", width: "100%", textAlign: "left", cursor: "pointer", fontFamily: "var(--body)" }, onclick: () => go(logbookScreen()) }, h("div", { class: "avatar", style: { background: "#1D3554", color: "var(--accent)" } }, "W"), h("div", { class: "grow" }, h("b", {}, "Spend wages"), h("div", { class: "muted", style: { fontSize: "13.5px" } }, `${r.totalWages} saved · a wider lens, a louder horn, a bigger tank`))),
        h("div", { class: "spacer" }),
        h("div", { class: "col" }, tank, h("button", { class: "btn primary wide", id: "btn-next", onclick: () => startNight() }, r.passed ? `Light the lamp · Night ${r.nextNight}` : `Try Night ${r.night} again`)),
      );
    },
    mounted() {
      if (r.passed) {
        sfx.great();
        if (r.lost === 0) noteGoodMoment();
        askIfDue(4);
      }
    },
    back: () => (go(titleScreen()), true),
  };
}

// ---- Logbook ---------------------------------------------------------------------------

export function logbookScreen(): Screen {
  let root: HTMLElement;
  const draw = async () => {
    const st = await core<State>("state");
    const cards = await core<Array<{ found: boolean; from: string; text: string }>>("postcards");
    const colors = ["#F3E9CF", "#D9E8F5", "#F7D9C4", "#DCEFD9", "#E8DDF5"];
    root.replaceChildren(
      h("div", { class: "row", style: { marginBottom: "12px" } }, h("button", { class: "icon-btn", "aria-label": "Back", html: icon.back, onclick: () => go(titleScreen()) }), h("h2", { class: "grow" }, "Logbook"), h("span", { class: "pill" }, `${st.wages} wages`)),
      h("h3", { style: { marginBottom: "8px" } }, "For the lighthouse"),
      h(
        "div",
        { class: "list" },
        st.upgrades.map((u) =>
          h(
            "div",
            { class: "item" },
            h("div", { class: "avatar", style: { background: "#1D3554", color: "var(--accent)" } }, u.name[0]),
            h("div", { class: "grow" }, h("b", {}, u.name), h("div", { class: "muted", style: { fontSize: "13.5px" } }, u.perk), h("div", { class: "dots" }, Array.from({ length: u.max }, (_, i) => h("i", { class: i < u.level ? "on" : "" })))),
            u.cost == null
              ? h("span", { class: "chip" }, "Done")
              : h(
                  "button",
                  {
                    class: "btn",
                    style: { minHeight: "44px", padding: "0 12px" },
                    disabled: st.wages < u.cost ? true : undefined,
                    onclick: async () => {
                      try {
                        await core("upgrade", { id: u.id });
                        sfx.coin();
                        void draw();
                      } catch (e) {
                        err(e);
                      }
                    },
                  },
                  String(u.cost),
                ),
          ),
        ),
      ),
      h("div", { class: "row", style: { margin: "16px 0 8px" } }, h("h3", { class: "grow" }, "Postcards"), h("span", { class: "muted" }, `${st.postcardsFound} of ${st.postcardsTotal}`)),
      h("div", { class: "list" }, cards.filter((x) => x.found).map((x, i) => h("div", { class: "card", style: { background: colors[i % 5], color: "#0b1d33", borderColor: "transparent" } }, h("b", {}, x.from), h("p", { style: { fontSize: "14.5px" } }, `“${x.text}”`))), st.postcardsFound ? "" : h("p", { class: "muted" }, "Crews send postcards after a good night.")),
      h("h3", { style: { margin: "16px 0 8px" } }, "Past nights"),
      h("div", { class: "list" }, st.log.length ? st.log.map((l) => h("div", { class: "card" }, h("b", {}, `Night ${l.night}`), h("span", { class: "muted" }, ` · ${l.weather.toLowerCase()} · ${l.safe} of ${l.total} safe`))) : h("p", { class: "muted" }, "Nothing written yet.")),
    );
  };
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen" });
      return root;
    },
    mounted: () => void draw(),
    back: () => (go(titleScreen()), true),
  };
}
