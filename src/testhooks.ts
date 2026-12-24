// Hooks for the emulator smoke test and store screenshots.
import { core } from "./kit/core";
import { go, wait } from "./kit/ui";
import { titleScreen, logbookScreen } from "./screens";

type W = Window & Record<string, any>;
async function until(f: () => boolean, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (f()) return true;
    await wait(100);
  }
  return false;
}
const text = () => (document.querySelector("#app .screen") as HTMLElement | null)?.innerText.slice(0, 400) ?? "";

export function installTestHooks(): void {
  const w = window as W;
  w.__g = {
    core,
    text,
    go: { title: () => go(titleScreen()), logbook: () => go(logbookScreen()) },
    /** Keeps watch with the autopilot (skill 0..1); stops after `secs` if > 0. */
    async autoNight(skill = 1, secs = 0) {
      w.__night = null;
      go(titleScreen());
      await until(() => !!document.querySelector("#btn-light"));
      (document.querySelector("#btn-light") as HTMLElement).click();
      if (!(await until(() => !!w.__night))) return "no night";
      w.__night.auto(skill);
      if (secs > 0) {
        await wait(secs * 1000);
        return JSON.stringify(w.__night.state());
      }
      while (!(await until(() => !!document.querySelector("#btn-next"), 2000))) {
        const sh = document.querySelector(".sheet");
        if (sh) (sh.querySelectorAll("button")[1] as HTMLElement).click();
        if (!w.__night || w.__night.state().clock > 600) break;
      }
      await wait(600);
      return text();
    },
  };
}
