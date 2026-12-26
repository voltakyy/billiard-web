// Tes logika headless: aturan 8-ball (event buatan) + simulasi AI vs AI penuh.
import {
  createWorld,
  cloneWorld,
  strikeCue,
  stepWorld,
  anyBallMoving,
  cueBall,
  respawnCue,
  type SimEvent,
  type ShotInput,
  type WorldState,
} from "../src/game/physics";
import { createRules, applyShot, evaluateShot, type RulesState } from "../src/game/rules";
import { chooseAiShot, chooseBallInHandSpot } from "../src/game/ai";

let failures = 0;
function check(name: string, cond: boolean, extra = ""): void {
  if (cond) console.log(`  ok  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name} ${extra}`);
  }
}

function withoutBalls(world: WorldState, ids: number[]): WorldState {
  for (const id of ids) world.balls[id]!.onTable = false;
  return world;
}

console.log("== Aturan 8-ball ==");
{
  const w = createWorld();
  const r: RulesState = createRules();

  let res = evaluateShot(r, w, []);
  check("tanpa kontak = foul", res.foul && res.firstContact === null);

  res = evaluateShot(r, w, [
    { type: "ballHit", a: 0, b: 1 },
    { type: "cushion", ball: 1 },
  ]);
  check("kontak sah + bantalan = bukan foul", !res.foul && !res.continueTurn && res.winner === null);

  res = evaluateShot(r, w, [{ type: "ballHit", a: 0, b: 1 }]);
  check("tanpa bantalan/lubang setelah kontak = foul", res.foul);

  // Break pot bola 1 -> lanjut, meja tetap terbuka.
  const wb = createWorld();
  wb.balls[1]!.onTable = false;
  res = evaluateShot(r, wb, [
    { type: "ballHit", a: 0, b: 1 },
    { type: "potted", ball: 1, pocket: 0 },
  ]);
  check("break pot = lanjut & grup belum ditentukan", res.continueTurn && res.assignedGroup === null);

  // Meja terbuka setelah break: pot 9 -> stripe.
  const w2 = createWorld();
  w2.balls[9]!.onTable = false;
  const r2: RulesState = { ...createRules(), breakDone: true };
  res = evaluateShot(r2, w2, [
    { type: "ballHit", a: 0, b: 9 },
    { type: "potted", ball: 9, pocket: 0 },
  ]);
  check("meja terbuka: pot pertama tentukan grup", res.assignedGroup === "stripe" && res.continueTurn && !res.foul);

  // Grup sudah ditentukan, bola putih kena bola lawan dulu -> foul.
  const r3: RulesState = { ...createRules(), breakDone: true, open: false, groups: ["solid", "stripe"], turn: 0 };
  const w3 = createWorld();
  res = evaluateShot(r3, w3, [
    { type: "ballHit", a: 0, b: 9 },
    { type: "cushion", ball: 9 },
  ]);
  check("salah bola pertama = foul", res.foul);

  // Scratch.
  res = evaluateShot(r3, w3, [
    { type: "ballHit", a: 0, b: 1 },
    { type: "potted", ball: 0, pocket: 2 },
  ]);
  check("scratch = foul", res.foul && res.cuePotted);

  // Bola 8 masuk lebih awal = kalah.
  const w4 = createWorld();
  w4.balls[8]!.onTable = false;
  res = evaluateShot(r3, w4, [
    { type: "ballHit", a: 0, b: 1 },
    { type: "potted", ball: 8, pocket: 0 },
  ]);
  check("8 masuk sebelum waktunya = kalah", res.winner === 1);

  // Semua solid habis, 8 masuk sah = menang.
  const w5 = withoutBalls(createWorld(), [1, 2, 3, 4, 5, 6, 7, 8]);
  res = evaluateShot(r3, w5, [
    { type: "ballHit", a: 0, b: 8 },
    { type: "potted", ball: 8, pocket: 0 },
  ]);
  check("8 masuk di akhir (sah) = menang", res.winner === 0 && !res.foul);

  // 8 masuk saat break = rak ulang.
  const w6 = createWorld();
  w6.balls[8]!.onTable = false;
  res = evaluateShot(createRules(), w6, [
    { type: "ballHit", a: 0, b: 1 },
    { type: "potted", ball: 8, pocket: 0 },
  ]);
  check("8 masuk saat break = rak ulang", res.rerack && res.winner === null);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simulateShot(world: WorldState, shot: ShotInput): WorldState {
  const sim = cloneWorld(world);
  strikeCue(sim, shot);
  let guard = 0;
  const maxSteps = Math.ceil(25 / (1 / 240));
  while (anyBallMoving(sim) && guard < maxSteps) {
    stepWorld(sim);
    guard++;
  }
  return sim;
}

function placeCue(world: WorldState, spot: { x: number; y: number }): void {
  const cue = cueBall(world);
  cue.onTable = true;
  cue.pottedAt = null;
  cue.x = spot.x;
  cue.y = spot.y;
  cue.vx = 0;
  cue.vy = 0;
  cue.spinSide = 0;
  cue.spinFollow = 0;
}

interface GameSummary {
  winner: number;
  shots: number;
  fouls: number;
  pots: number;
  reracks: number;
  reasons: string[];
}

function playGame(seed: number): GameSummary {
  const rand = mulberry32(seed);
  let world = createWorld();
  const rules = createRules();
  let shots = 0;
  let fouls = 0;
  let pots = 0;
  let reracks = 0;
  const reasons: string[] = [];

  while (rules.winner === null && shots < 300) {
    if (rules.ballInHand) {
      if (rules.turn === 0) respawnCue(world);
      else placeCue(world, chooseBallInHandSpot(world, rules));
      rules.ballInHand = false;
    }
    const shot = chooseAiShot(world, rules, rand);
    const sim = simulateShot(world, shot);
    const applied = applyShot(rules, world, sim.events, ["P1", "P2"]);
    shots++;
    for (const e of sim.events) {
      if (e.type === "potted" && e.ball !== 0) pots++;
    }
    if (rules.lastResult?.foul) {
      fouls++;
      reasons.push(rules.lastResult.foulReason ?? "?");
    }
    if (applied.rerack) {
      reracks++;
      world = createWorld();
    } else {
      world = sim;
    }
    if (rules.winner === null && rules.ballInHand && !cueBall(world).onTable) {
      respawnCue(world);
    }
  }
  reasons.push(rules.message);
  return { winner: rules.winner ?? -1, shots, fouls, pots, reracks, reasons };
}

console.log("== Simulasi AI vs AI ==");
const t0 = Date.now();
const games = 12;
let wins = [0, 0, 0];
let totalShots = 0;
let totalFouls = 0;
let totalPots = 0;
for (let g = 0; g < games; g++) {
  const s = playGame(1000 + g * 7);
  wins[s.winner === 0 ? 0 : s.winner === 1 ? 1 : 2]!++;
  totalShots += s.shots;
  totalFouls += s.fouls;
  totalPots += s.pots;
  console.log(
    `  game ${g + 1}: winner=${s.winner} shots=${s.shots} fouls=${s.fouls} pots=${s.pots} reracks=${s.reracks} | ${s.reasons[s.reasons.length - 1]}`,
  );
}
const elapsed = Date.now() - t0;
console.log(`  ${games} game dalam ${elapsed}ms (rata-rata ${(elapsed / games).toFixed(0)}ms/game)`);
console.log(`  menang P1=${wins[0]} P2=${wins[1]} belum selesai=${wins[2]} | avg shots=${(totalShots / games).toFixed(1)} fouls=${(totalFouls / games).toFixed(1)} pots=${(totalPots / games).toFixed(1)}`);
check("semua game selesai dengan pemenang", wins[2] === 0);

console.log(failures === 0 ? "\nSEMUA TES LULUS" : `\n${failures} TES GAGAL`);
process.exit(failures === 0 ? 0 : 1);
