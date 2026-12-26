// AI lawan (kesulitan sedang): cari kandidat pukulan, nilai dengan simulasi fisika
// yang sama dengan prediksi, lalu pilih yang terbaik + sedikit variasi.
import {
  TABLE,
  POCKETS,
  PHYSICS,
  cloneWorld,
  strikeCue,
  stepWorld,
  anyBallMoving,
  cueBall,
  type WorldState,
  type ShotInput,
} from "./physics";
import { evaluateShot, groupOf, type RulesState } from "./rules";

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Bola target yang sah untuk dipukul lebih dulu. */
export function eligibleTargets(world: WorldState, rules: RulesState): number[] {
  const group = rules.groups[rules.turn];
  const ids: number[] = [];
  if (group === null) {
    for (const b of world.balls) {
      if (b.onTable && b.id !== 0 && b.id !== 8) ids.push(b.id);
    }
    return ids;
  }
  for (const b of world.balls) {
    if (b.onTable && groupOf(b.id) === group) ids.push(b.id);
  }
  if (ids.length === 0) {
    const eight = world.balls[8]!;
    if (eight.onTable) ids.push(8);
  }
  return ids;
}

/** Apakah lintasan lurus x0,y0 -> x1,y1 bebas dari bola lain (selain `ignore`). */
function segmentClear(
  world: WorldState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  ignore: number[],
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  const minDist = TABLE.R * 2 - 0.25;
  for (const b of world.balls) {
    if (!b.onTable || ignore.includes(b.id)) continue;
    let t = ((b.x - x0) * dx + (b.y - y0) * dy) / len2;
    t = clamp(t, 0, 1);
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    if (Math.hypot(b.x - px, b.y - py) < minDist) return false;
  }
  return true;
}

const EVAL_SECONDS = 6;

/** Simulasikan satu kandidat pukulan lalu beri skor. */
function scoreShot(world: WorldState, rules: RulesState, shot: ShotInput): number {
  const sim = cloneWorld(world);
  strikeCue(sim, shot);
  const maxSteps = Math.ceil(EVAL_SECONDS / PHYSICS.DT);
  for (let i = 0; i < maxSteps && anyBallMoving(sim); i++) {
    stepWorld(sim, true);
  }

  const result = evaluateShot(rules, sim, sim.events);
  const shooter = rules.turn;

  let score = 0;
  if (result.winner !== null) score += result.winner === shooter ? 1000 : -1000;
  if (result.foul) score -= 280;
  if (result.rerack) score -= 10;
  score += result.pottedOwn * 120;
  score -= result.pottedOpp * 80;
  if (result.continueTurn) score += 50;
  if (result.firstContact !== null) score += 10;
  else score -= 120;

  const cue = sim.balls[0]!;
  if (cue.onTable) {
    // Lebih suka meninggalkan bola putih dekat tengah meja (tidak mepet bantalan).
    const dc = Math.hypot(cue.x - TABLE.W / 2, cue.y - TABLE.H / 2);
    score -= dc * 0.012;
    const edge = Math.min(cue.x, TABLE.W - cue.x, cue.y, TABLE.H - cue.y);
    if (edge < 55) score -= 12;
  }

  return score;
}

function breakShot(world: WorldState, rand: () => number): ShotInput {
  const cue = cueBall(world);
  const apex = world.balls[1]!;
  const target = apex.onTable
    ? apex
    : world.balls.find((b) => b.onTable && b.id !== 0 && b.id !== 8);
  if (!target) return { angle: 0, power: 1, contactX: 0, contactY: 0 };
  const angle = Math.atan2(target.y - cue.y, target.x - cue.x) + (rand() - 0.5) * 0.018;
  return { angle, power: 0.9 + rand() * 0.1, contactX: 0, contactY: 0 };
}

/** Pilih pukulan AI. */
export function chooseAiShot(
  world: WorldState,
  rules: RulesState,
  rand: () => number = Math.random,
): ShotInput {
  if (!rules.breakDone) return breakShot(world, rand);

  const cue = cueBall(world);
  if (!cue.onTable) return { angle: 0, power: 0.5, contactX: 0, contactY: 0 };

  const targets = eligibleTargets(world, rules);
  const candidates: ShotInput[] = [];
  const R = TABLE.R;

  // 1. Percobaan pot: untuk setiap bola target x setiap lubang, hitung ghost ball.
  for (const id of targets) {
    const t = world.balls[id]!;
    if (!t.onTable) continue;

    for (const pocket of POCKETS) {
      const dxp = pocket.x - t.x;
      const dyp = pocket.y - t.y;
      const dp = Math.hypot(dxp, dyp);
      if (dp < 1) continue;
      const ux = dxp / dp;
      const uy = dyp / dp;

      // Posisi bola putih saat kontak (ghost ball).
      const gx = t.x - ux * R * 2;
      const gy = t.y - uy * R * 2;
      if (gx < R * 0.5 || gx > TABLE.W - R * 0.5 || gy < R * 0.5 || gy > TABLE.H - R * 0.5) {
        continue;
      }

      const cdx = gx - cue.x;
      const cdy = gy - cue.y;
      const distCue = Math.hypot(cdx, cdy);
      if (distCue < 1) continue;
      const dirX = cdx / distCue;
      const dirY = cdy / distCue;
      const cosCut = dirX * ux + dirY * uy;
      if (cosCut < 0.32) continue; // sudut terlalu miring

      if (!segmentClear(world, cue.x, cue.y, gx, gy, [0, id])) continue;
      if (!segmentClear(world, t.x, t.y, pocket.x, pocket.y, [id])) continue;

      const baseAngle = Math.atan2(dirY, dirX);
      const cut = 1 / Math.max(0.4, cosCut);
      const basePower = clamp(0.26 + ((distCue + dp * cut) / 2100) * cut, 0.24, 0.9);

      for (const da of [-0.028, 0, 0.028]) {
        for (const dpw of [-0.1, 0, 0.1]) {
          candidates.push({
            angle: baseAngle + da,
            power: clamp(basePower + dpw, 0.16, 0.95),
            contactX: 0,
            contactY: 0,
          });
        }
      }
      // Variasi spin follow/draw untuk posisi bola putih setelah pot.
      candidates.push({
        angle: baseAngle,
        power: clamp(basePower + 0.05, 0.16, 0.95),
        contactX: 0,
        contactY: 0.35,
      });
      candidates.push({
        angle: baseAngle,
        power: clamp(basePower + 0.05, 0.16, 0.95),
        contactX: 0,
        contactY: -0.35,
      });
    }
  }

  // 2. Pukulan aman: tabrak bola target langsung (paling tidak sah kontak).
  for (const id of targets) {
    const t = world.balls[id]!;
    if (!t.onTable) continue;
    const ang = Math.atan2(t.y - cue.y, t.x - cue.x);
    for (const da of [-0.035, 0, 0.035]) {
      candidates.push({ angle: ang + da, power: 0.36, contactX: 0, contactY: 0 });
    }
  }

  let best: ShotInput | null = null;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const s = scoreShot(world, rules, c);
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }

  if (!best) {
    best = { angle: rand() * Math.PI * 2, power: 0.45, contactX: 0, contactY: 0 };
  }

  // Kesulitan sedang: sedikit ketidaktepatan supaya AI tidak sempurna.
  return {
    angle: best.angle + (rand() - 0.5) * 0.018,
    power: clamp(best.power + (rand() - 0.5) * 0.05, 0.12, 1),
    contactX: best.contactX,
    contactY: best.contactY,
  };
}

/** Pilih titik penempatan bola putih saat ball-in-hand (AI). */
export function chooseBallInHandSpot(
  world: WorldState,
  rules: RulesState,
): { x: number; y: number } {
  const R = TABLE.R;
  const targets = eligibleTargets(world, rules);

  const isValidSpot = (x: number, y: number): boolean => {
    if (x < R + 6 || x > TABLE.W - R - 6 || y < R + 6 || y > TABLE.H - R - 6) return false;
    for (const b of world.balls) {
      if (!b.onTable || b.id === 0) continue;
      if (Math.hypot(b.x - x, b.y - y) < 2 * R + 1.5) return false;
    }
    return true;
  };

  let best: { x: number; y: number } | null = null;
  let bestScore = -Infinity;

  for (const id of targets) {
    const t = world.balls[id]!;
    if (!t.onTable) continue;
    for (const pocket of POCKETS) {
      const dxp = pocket.x - t.x;
      const dyp = pocket.y - t.y;
      const dp = Math.hypot(dxp, dyp) || 1;
      const ux = dxp / dp;
      const uy = dyp / dp;
      // Bola putih diletakkan segaris di belakang bola target menjauhi lubang.
      for (const dist of [110, 170, 240]) {
        const x = t.x - ux * dist;
        const y = t.y - uy * dist;
        if (!isValidSpot(x, y)) continue;
        if (!segmentClear(world, x, y, t.x, t.y, [0, id])) continue;
        if (!segmentClear(world, t.x, t.y, pocket.x, pocket.y, [id])) continue;
        const dc = Math.hypot(x - TABLE.W / 2, y - TABLE.H / 2);
        const score = 1000 - dist * 0.8 - dc * 0.4 + dp * 0.1;
        if (score > bestScore) {
          bestScore = score;
          best = { x, y };
        }
      }
    }
  }
  if (best) return best;

  const fallback: Array<[number, number]> = [
    [TABLE.W * 0.25, TABLE.H / 2],
    [TABLE.W * 0.25, TABLE.H / 2 - 40],
    [TABLE.W * 0.25, TABLE.H / 2 + 40],
    [TABLE.W * 0.4, TABLE.H / 2],
    [TABLE.W * 0.5, TABLE.H / 2],
  ];
  for (const [x, y] of fallback) {
    if (isValidSpot(x, y)) return { x, y };
  }
  return { x: TABLE.W * 0.25, y: TABLE.H / 2 };
}
