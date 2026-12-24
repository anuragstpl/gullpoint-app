//! Keeper of Gull Point core: each night's sea (rocks, fog, the ships and their courses),
//! the lamp's oil, scoring, the keeper's log, postcards and upgrades.
//!
//! Commands ([`Game::dispatch`]):
//! - `state` – night, wages, upgrades, log, postcards
//! - `start` – the [`Night`]: rocks, fog banks, ships with routes and times, oil, beam
//! - `finish {safe: [ship ids], lost: [ship ids], oil_left}` – the log entry, wages, progress
//! - `full_tank` – a rewarded ad: the next night starts with extra oil
//! - `upgrade {id}`, `postcards`, `reset`

pub mod rng;

use rng::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const COSTS: [u32; 3] = [120, 320, 700];

pub const SHIP_NAMES: &[&str] = &[
    "Marigold", "Elsa", "Lark", "Puffin", "Kittiwake", "Morning Star", "Brave Annie", "Saltash", "Wren", "Gannet",
    "North Wind", "Cormorant", "Bluebell", "Ocean Rose", "Halcyon", "Petrel", "Sea Holly", "Tern", "Valiant", "Merlin",
];
pub const KINDS: &[&str] = &["fishing boat", "cargo ship", "ferry", "yacht", "trawler", "tug"];
pub const POSTCARDS: &[(&str, &str)] = &[
    ("Marigold", "Home in time for supper. The children waved at your light."),
    ("Elsa", "Forty tonnes of oranges, all safe. Have one on us."),
    ("Lark", "Ferry passengers clapped when they saw the beam."),
    ("Puffin", "Thank you, keeper. The fog was thick as porridge."),
    ("Kittiwake", "First solo trip. I followed your light all the way."),
    ("Morning Star", "We saw the Teeth just in time. Bless you."),
    ("Brave Annie", "My grandfather fished these waters. He'd have liked you."),
    ("Saltash", "Cargo of wool, crew of four, all grateful."),
    ("Wren", "Sailed past at midnight. Your light was the only one."),
    ("Gannet", "Caught a good catch. Some of it is for you."),
    ("North Wind", "The storm turned at dawn. So did our luck."),
    ("Cormorant", "Tug crew salutes the keeper of Gull Point."),
    ("Bluebell", "Honeymoon voyage. We'll name our first boat after you."),
    ("Ocean Rose", "The radio was out. Your light was enough."),
    ("Halcyon", "Calm seas and a bright beam. Perfect night."),
    ("Petrel", "Thank you for staying up for us."),
    ("Sea Holly", "We'll bring you a new kettle next time."),
    ("Tern", "Saw dolphins in your beam. Magic."),
    ("Valiant", "Navy training run. Top marks to the lighthouse."),
    ("Merlin", "Last trip before retirement. Couldn't have ended better."),
];

#[derive(Serialize, Clone, Debug)]
pub struct P {
    pub x: f64,
    pub y: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Rock {
    pub x: f64,
    pub y: f64,
    pub r: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Ship {
    pub id: u32,
    pub name: String,
    pub kind: String,
    pub color: String,
    /// Seconds after dusk that it appears.
    pub at: f64,
    /// Course, in board units (0..1 across, 0..1 down).
    pub path: Vec<P>,
    /// Board units per second.
    pub speed: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Fog {
    pub x: f64,
    pub y: f64,
    pub r: f64,
    pub dx: f64,
    pub at: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Night {
    pub night: u32,
    pub weather: String,
    pub lighthouse: P,
    pub rocks: Vec<Rock>,
    pub ships: Vec<Ship>,
    pub fog: Vec<Fog>,
    /// Seconds of lamp light in the tank (the focused beam burns twice as fast).
    pub oil: f64,
    /// Half-width of the beam in radians, and its reach in board units.
    pub beam_half: f64,
    pub beam_reach: f64,
    /// Seconds an unlit ship can spend near rocks before it runs aground.
    pub grace: f64,
    pub horn_cooldown: f64,
    /// Ships to bring past safely for the night to count.
    pub goal: u32,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default)]
pub struct Save {
    pub version: u32,
    pub night: u32,
    pub wages: u32,
    pub lens: u8,
    pub horn: u8,
    pub tank: u8,
    pub full_tank: bool,
    pub saved: u32,
    pub postcards: Vec<u32>,
    pub log: Vec<LogNight>,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct LogNight {
    pub night: u32,
    pub weather: String,
    pub safe: u32,
    pub total: u32,
    pub entries: Vec<(String, String)>,
}

pub struct Game {
    pub save: Save,
    pub current: Option<Night>,
    dirty: bool,
}

fn edge_point(r: &mut Rng, side: u8) -> P {
    match side {
        0 => P { x: -0.06, y: 0.05 + r.f() * 0.45 },
        1 => P { x: 1.06, y: 0.05 + r.f() * 0.45 },
        _ => P { x: 0.1 + r.f() * 0.8, y: -0.06 },
    }
}

pub fn make_night(night: u32, seed: u64, sv: &Save) -> Night {
    let mut r = Rng::new(seed);
    let fogday = night >= 3 && night % 3 == 0;
    let stormy = night >= 5 && night % 4 == 1;
    let weather = if fogday { "Calm, then fog" } else if stormy { "Squally" } else { "Clear and calm" }.to_string();
    let lighthouse = P { x: 0.5, y: 0.96 };
    // the rocks: a few reefs in the middle of the sea, never on the lighthouse
    let n_rocks = (2 + night / 2).min(6) as usize;
    let mut rocks: Vec<Rock> = vec![];
    while rocks.len() < n_rocks {
        let rock = Rock { x: 0.12 + r.f() * 0.76, y: 0.2 + r.f() * 0.5, r: 0.045 + r.f() * 0.025 };
        if rocks.iter().all(|o| ((o.x - rock.x).powi(2) + (o.y - rock.y).powi(2)).sqrt() > 0.2) {
            rocks.push(rock);
        }
    }
    // the ships: each passes close by a reef on its way across or into the harbour
    let n_ships = (8 + night).min(22) as usize;
    let mut names: Vec<&str> = SHIP_NAMES.to_vec();
    r.shuffle(&mut names);
    let colors = ["#C2402F", "#E1A93A", "#5FAF8A", "#3B6FB6", "#E6E1D3", "#9B6BC2"];
    let mut ships = vec![];
    let mut t = 3.0;
    let gap = (7.5 - night as f64 * 0.25).max(3.2);
    for k in 0..n_ships {
        let side = r.range(0, 2) as u8;
        let start = edge_point(&mut r, side);
        let rock = &rocks[r.range(0, rocks.len() as i64 - 1) as usize];
        // pass the reef on one side, a little closer than is comfortable
        let off = rock.r + 0.035;
        let ang = r.f() * std::f64::consts::TAU;
        let mid = P { x: rock.x + off * ang.cos(), y: rock.y + off * ang.sin() };
        let into_harbour = r.chance(0.35);
        let end = if into_harbour {
            P { x: if r.chance(0.5) { 0.2 } else { 0.8 }, y: 1.04 }
        } else {
            let other = match side {
                0 => 1,
                1 => 0,
                _ => {
                    if r.chance(0.5) {
                        0
                    } else {
                        1
                    }
                }
            };
            edge_point(&mut r, other)
        };
        let mut end = end;
        if !into_harbour && side == 2 {
            end.y = 0.55 + r.f() * 0.3;
        }
        ships.push(Ship {
            id: k as u32,
            name: names[k % names.len()].to_string(),
            kind: r.pick(KINDS).to_string(),
            color: colors[k % colors.len()].to_string(),
            at: t,
            path: vec![start, mid, end],
            speed: (0.05 + night as f64 * 0.002).min(0.075) * (0.85 + r.f() * 0.3) * if stormy { 1.1 } else { 1.0 },
        });
        t += gap * (0.7 + r.f() * 0.6);
    }
    let mut fog = vec![];
    if fogday || night >= 8 {
        let n = if fogday { 2 } else { 1 };
        for _ in 0..n {
            fog.push(Fog { x: if r.chance(0.5) { -0.3 } else { 1.3 }, y: 0.15 + r.f() * 0.45, r: 0.18 + r.f() * 0.08, dx: 0.0, at: r.f() * t * 0.6 });
        }
        for f in fog.iter_mut() {
            f.dx = if f.x < 0.5 { 0.012 } else { -0.012 };
        }
    }
    let duration = t + 32.0;
    let oil = duration * (0.95 + 0.1 * sv.tank as f64) * if sv.full_tank { 1.3 } else { 1.0 };
    Night {
        night,
        weather,
        lighthouse,
        rocks,
        ships,
        fog,
        oil,
        beam_half: 0.2 + 0.03 * sv.lens as f64,
        beam_reach: 0.95,
        grace: (1.3 - night as f64 * 0.03).max(0.7),
        horn_cooldown: 14.0 - 3.0 * sv.horn as f64,
        goal: ((n_ships as f64) * 0.7).ceil() as u32,
    }
}

fn clock(secs: f64) -> String {
    // the night runs from 21:00; each second of play is about four minutes
    let m = (21.0 * 60.0 + secs * 4.0) as u32 % (24 * 60);
    format!("{:02}:{:02}", m / 60, m % 60)
}

impl Game {
    pub fn load(json: Option<&str>) -> Game {
        let mut save: Save = json.and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        if save.night == 0 {
            save.night = 1;
        }
        save.version = 1;
        Game { save, current: None, dirty: false }
    }
    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.save).unwrap()
    }
    pub fn take_dirty(&mut self) -> bool {
        std::mem::take(&mut self.dirty)
    }

    fn state(&self) -> Value {
        let sv = &self.save;
        let up = |id: &str, name: &str, perk: &str, lvl: u8| json!({ "id": id, "name": name, "perk": perk, "level": lvl, "max": 3, "cost": COSTS.get(lvl as usize) });
        json!({
            "night": sv.night,
            "wages": sv.wages,
            "saved": sv.saved,
            "fullTank": sv.full_tank,
            "postcardsFound": sv.postcards.len(),
            "postcardsTotal": POSTCARDS.len(),
            "log": sv.log.iter().rev().take(10).collect::<Vec<_>>(),
            "upgrades": [
                up("lens", "Wider lens", "A broader beam", sv.lens),
                up("horn", "Louder horn", "The horn is ready again sooner", sv.horn),
                up("tank", "Bigger tank", "More oil for the long nights", sv.tank),
            ],
        })
    }

    pub fn dispatch(&mut self, cmd: &str, a: &Value) -> Result<Value, String> {
        match cmd {
            "state" => Ok(self.state()),
            "start" => {
                let n = self.save.night;
                let night = make_night(n, 6007 * n as u64 + 29, &self.save);
                if self.save.full_tank {
                    self.save.full_tank = false;
                    self.dirty = true;
                }
                let v = serde_json::to_value(&night).unwrap();
                self.current = Some(night);
                Ok(v)
            }
            "finish" => {
                let night = self.current.take().ok_or("No night")?;
                let ids = |k: &str| -> Vec<u32> { a.get(k).and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default() };
                let total = night.ships.len() as u32;
                let mut safe: Vec<u32> = ids("safe").into_iter().filter(|&i| i < total).collect();
                safe.sort();
                safe.dedup();
                let lost: Vec<u32> = ids("lost").into_iter().filter(|&i| i < total && !safe.contains(&i)).collect();
                let oil_left = a.get("oil_left").and_then(|v| v.as_f64()).unwrap_or(0.0).clamp(0.0, night.oil);
                let n_safe = safe.len() as u32;
                let passed = n_safe >= night.goal;
                // the log: a few of the night's moments
                let mut timed: Vec<(f64, String)> = vec![];
                for s in night.ships.iter().filter(|s| safe.contains(&s.id)).take(3) {
                    timed.push((s.at + 8.0, format!("{} {} came home safe.", cap(&s.kind), s.name)));
                }
                if !night.fog.is_empty() {
                    timed.push((night.fog[0].at + 5.0, "Fog rolled in. Horn sounded.".to_string()));
                }
                for s in night.ships.iter().filter(|s| lost.contains(&s.id)).take(2) {
                    timed.push((s.at + 9.0, format!("The {} {} ran aground. The crew were taken off safely.", s.kind, s.name)));
                }
                timed.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
                let entries: Vec<(String, String)> = timed.into_iter().map(|(t, e)| (clock(t), e)).collect();
                let wages = n_safe * 8 + if lost.is_empty() && n_safe == total { 40 } else { 0 } + (oil_left / night.oil * 30.0) as u32;
                let sv = &mut self.save;
                sv.wages += wages;
                sv.saved += n_safe;
                let mut postcard = None;
                if passed {
                    sv.night = night.night + 1;
                    // a postcard from one of tonight's ships, if it is new
                    if let Some(s) = night.ships.iter().filter(|s| safe.contains(&s.id)).find(|s| {
                        POSTCARDS.iter().position(|p| p.0 == s.name).map(|i| !sv.postcards.contains(&(i as u32))).unwrap_or(false)
                    }) {
                        let i = POSTCARDS.iter().position(|p| p.0 == s.name).unwrap() as u32;
                        sv.postcards.push(i);
                        postcard = Some(json!({ "from": POSTCARDS[i as usize].0, "text": POSTCARDS[i as usize].1 }));
                    }
                }
                let entry = LogNight { night: night.night, weather: night.weather.clone(), safe: n_safe, total, entries: entries.clone() };
                sv.log.push(entry);
                if sv.log.len() > 30 {
                    sv.log.remove(0);
                }
                self.dirty = true;
                Ok(json!({
                    "night": night.night, "weather": night.weather, "safe": n_safe, "lost": lost.len(), "total": total,
                    "goal": night.goal, "passed": passed, "wages": wages, "totalWages": self.save.wages,
                    "oilLeft": (oil_left / night.oil * 100.0).round(), "entries": entries,
                    "postcard": postcard, "postcardsFound": self.save.postcards.len(), "postcardsTotal": POSTCARDS.len(),
                    "nextNight": self.save.night, "canFullTank": !self.save.full_tank,
                }))
            }
            "full_tank" => {
                if self.save.full_tank {
                    return Err("Tonight's tank is already full".into());
                }
                self.save.full_tank = true;
                self.dirty = true;
                Ok(self.state())
            }
            "upgrade" => {
                let id = a.get("id").and_then(|v| v.as_str()).unwrap_or("");
                let sv = &mut self.save;
                let lvl = match id {
                    "lens" => &mut sv.lens,
                    "horn" => &mut sv.horn,
                    "tank" => &mut sv.tank,
                    _ => return Err("Unknown upgrade".into()),
                };
                let cost = *COSTS.get(*lvl as usize).ok_or("Already at the top level")?;
                if sv.wages < cost {
                    return Err(format!("You need {cost} in wages"));
                }
                sv.wages -= cost;
                *lvl += 1;
                self.dirty = true;
                Ok(self.state())
            }
            "postcards" => Ok(json!(POSTCARDS
                .iter()
                .enumerate()
                .map(|(i, (f, t))| {
                    let found = self.save.postcards.contains(&(i as u32));
                    json!({ "found": found, "from": if found { *f } else { "" }, "text": if found { *t } else { "" } })
                })
                .collect::<Vec<_>>())),
            "reset" => {
                self.save = Save { night: 1, version: 1, ..Default::default() };
                self.dirty = true;
                Ok(self.state())
            }
            _ => Err(format!("Unknown command {cmd}")),
        }
    }
}

fn cap(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dist(a: &P, b: &P) -> f64 {
        ((a.x - b.x).powi(2) + (a.y - b.y).powi(2)).sqrt()
    }

    #[test]
    fn nights_are_deterministic_and_grow() {
        let sv = Save::default();
        let a = make_night(1, 5, &sv);
        let b = make_night(1, 5, &sv);
        assert_eq!(serde_json::to_string(&a).unwrap(), serde_json::to_string(&b).unwrap());
        let c = make_night(10, 5, &sv);
        assert!(c.ships.len() > a.ships.len());
        assert!(c.rocks.len() >= a.rocks.len());
        assert!(!c.fog.is_empty());
        assert!(c.grace < a.grace);
    }

    #[test]
    fn every_ship_passes_near_a_reef_but_not_through_it() {
        for n in 1..15 {
            let night = make_night(n, 99 + n as u64, &Save::default());
            for s in &night.ships {
                let near = night.rocks.iter().any(|r| dist(&s.path[1], &P { x: r.x, y: r.y }) < r.r + 0.06);
                assert!(near, "night {n} ship {} misses every reef", s.id);
                for r in &night.rocks {
                    assert!(dist(&s.path[1], &P { x: r.x, y: r.y }) > r.r, "night {n}: course goes through a rock");
                }
            }
            // reefs never sit on the lighthouse
            for r in &night.rocks {
                assert!(dist(&P { x: r.x, y: r.y }, &night.lighthouse) > 0.2);
            }
            assert!(night.oil > 0.0);
        }
    }

    #[test]
    fn a_good_night_moves_on_and_pays() {
        let mut g = Game::load(None);
        let n = g.dispatch("start", &json!({})).unwrap();
        let ids: Vec<u64> = n["ships"].as_array().unwrap().iter().map(|s| s["id"].as_u64().unwrap()).collect();
        let r = g.dispatch("finish", &json!({"safe": ids, "lost": [], "oil_left": 10.0})).unwrap();
        assert_eq!(r["passed"], true);
        assert!(r["wages"].as_u64().unwrap() > 40);
        assert!(!r["entries"].as_array().unwrap().is_empty());
        assert_eq!(g.save.night, 2);
        assert_eq!(g.save.log.len(), 1);
        assert!(g.take_dirty());
    }

    #[test]
    fn a_bad_night_repeats() {
        let mut g = Game::load(None);
        g.dispatch("start", &json!({})).unwrap();
        let r = g.dispatch("finish", &json!({"safe": [0], "lost": [1, 2, 3, 4, 5], "oil_left": 0})).unwrap();
        assert_eq!(r["passed"], false);
        assert_eq!(g.save.night, 1);
        // made-up ship ids are ignored
        g.dispatch("start", &json!({})).unwrap();
        let r = g.dispatch("finish", &json!({"safe": [0, 0, 999, 1000], "lost": []})).unwrap();
        assert_eq!(r["safe"], 1);
    }

    #[test]
    fn full_tank_and_upgrades() {
        let mut g = Game::load(None);
        let plain = g.dispatch("start", &json!({})).unwrap()["oil"].as_f64().unwrap();
        g.dispatch("full_tank", &json!({})).unwrap();
        assert!(g.dispatch("full_tank", &json!({})).is_err());
        let full = g.dispatch("start", &json!({})).unwrap()["oil"].as_f64().unwrap();
        assert!(full > plain * 1.2);
        g.save.wages = 1000;
        g.dispatch("upgrade", &json!({"id": "lens"})).unwrap();
        let wide = g.dispatch("start", &json!({})).unwrap()["beam_half"].as_f64().unwrap();
        assert!(wide > 0.2);
        assert!(g.dispatch("upgrade", &json!({"id": "nope"})).is_err());
    }

    #[test]
    fn save_round_trips() {
        let mut g = Game::load(None);
        g.save.night = 6;
        g.save.postcards = vec![2];
        let h = Game::load(Some(&g.to_json()));
        assert_eq!(h.save.night, 6);
        assert_eq!(Game::load(Some("?")).save.night, 1);
    }
}
