// Mesin fisika billiard 8-ball.
// Deterministik: game loop dan prediksi memakai fungsi stepWorld() yang sama.

export type BallKind = "cue" | "solid" | "stripe" | "eight";

export interface Ball {
  id: number;
  kind: BallKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  onTable: boolean;
  pottedAt: number | null;
  /** Side spin (R * omega_z), satuan kecepatan, bertanda. */
  spinSide: number;
  /** Follow (+) / draw (-) dalam satuan kecepatan. */
  spinFollow: number;
}

export interface Pocket {
  x: number;
  y: number;
  kind: "corner" | "side";
  /** Radius lubang untuk gambar. */
  hole: number;
  /** Radius tangkap bola (jarak pusat bola ke pusat lubang). */
  capture: number;
}

export type SimEvent =
  | { type: "ballHit"; a: number; b: number }
  | { type: "cushion"; ball: number }
  | { type: "potted"; ball: number; pocket: number };

export interface WorldState {
  balls: Ball[];
  events: SimEvent[];
}

export const TABLE = {
  W: 1000,
  H: 500,
  R: 11.5,
  RAIL: 46,
  CUSHION: 13,
} as const;

export const PHYSICS = {
  /** Fixed timestep (detik). */
  DT: 1 / 240,
  /** Perlambatan gulir (unit world / s^2). */
  ROLL_DECEL: 430,
  /** Kecepatan di bawah ini dianggap berhenti. */
  STOP_SPEED: 6,
  BALL_RESTITUTION: 0.94,
  CUSHION_RESTITUTION: 0.82,
  MIN_SHOT_SPEED: 170,
  MAX_SHOT_SPEED: 2600,

  CORNER_MOUTH: 26,
  SIDE_MOUTH: 26,

  /** Faktor spin dari titik sodok (0..1) terhadap kecepatan pukulan. */
  SPIN_FOLLOW_FACTOR: 0.42,
  SPIN_FOLLOW_TRANSFER: 0.85,
  SPIN_SIDE_FACTOR: 0.42,
  SPIN_FOLLOW_DECAY: 1.25,
  SPIN_SIDE_DECAY: 0.75,
  SPIN_CUSHION_GRIP: 0.32,
  SPIN_CUSHION_KEEP: 0.7,
} as const;

export const POCKETS: Pocket[] = [
  { x: 0, y: 0, kind: "corner", hole: 29, capture: 30 },
  { x: TABLE.W / 2, y: 0, kind: "side", hole: 26, capture: 24 },
  { x: TABLE.W, y: 0, kind: "corner", hole: 29, capture: 30 },
  { x: 0, y: TABLE.H, kind: "corner", hole: 29, capture: 30 },
  { x: TABLE.W / 2, y: TABLE.H, kind: "side", hole: 26, capture: 24 },
  { x: TABLE.W, y: TABLE.H, kind: "corner", hole: 29, capture: 30 },
];

function kindOf(id: number): BallKind {
  if (id === 0) return "cue";
  if (id === 8) return "eight";
  return id < 8 ? "solid" : "stripe";
}

function makeBall(id: number, x: number, y: number): Ball {
  return {
    id,
    kind: kindOf(id),
    x,
    y,
    vx: 0,
    vy: 0,
    onTable: true,
    pottedAt: null,
    spinSide: 0,
    spinFollow: 0,
  };
}

/** Posisi rak 8-ball standar (8 di tengah baris 3, sudut belakang solid & stripe). */
const RACK_ROWS: number[][] = [
  [1],
  [9, 2],
  [10, 8, 3],
  [11, 4, 12, 5],
  [13, 6, 14, 15, 7],
];

export function createWorld(): WorldState {
  // Index array = id bola, jadi balls[id] selalu bola bernomor id.
  const balls: Ball[] = new Array(16);

  // Bola putih di belakang head string (x = W/4) untuk break.
  balls[0] = makeBall(0, TABLE.W * 0.2, TABLE.H / 2);

  const s = TABLE.R * 2 + 0.5;
  const dx = (s * Math.sqrt(3)) / 2;
  const apexX = TABLE.W * 0.72;
  for (let r = 0; r < RACK_ROWS.length; r++) {
    const row = RACK_ROWS[r]!;
    for (let k = 0; k < row.length; k++) {
      const id = row[k]!;
      balls[id] = makeBall(id, apexX + r * dx, TABLE.H / 2 + (k - r / 2) * s);
    }
  }

  return { balls, events: [] };
}

export function cloneWorld(world: WorldState): WorldState {
  return {
    balls: world.balls.map((b) => ({ ...b })),
    events: [],
  };
}

export function cueBall(world: WorldState): Ball {
  return world.balls[0]!;
}

export function anyBallMoving(world: WorldState): boolean {
  for (const b of world.balls) {
    if (b.onTable && (b.vx !== 0 || b.vy !== 0)) return true;
  }
  return false;
}

export function allStopped(world: WorldState): boolean {
  return !anyBallMoving(world);
}

export interface ShotInput {
  /** Arah pukulan (radian). */
  angle: number;
  /** Kekuatan 0..1. */
  power: number;
  /** Titik sodok pada bola putih: -1..1 (kanan +, atas + = follow). */
  contactX: number;
  contactY: number;
}

export function strikeCue(world: WorldState, shot: ShotInput): void {
  const cue = cueBall(world);
  if (!cue.onTable) return;

  const power = Math.min(1, Math.max(0, shot.power));
  const speed =
    PHYSICS.MIN_SHOT_SPEED + power * (PHYSICS.MAX_SHOT_SPEED - PHYSICS.MIN_SHOT_SPEED);

  const cx = Math.max(-1, Math.min(1, shot.contactX));
  const cy = Math.max(-1, Math.min(1, shot.contactY));

  cue.vx = Math.cos(shot.angle) * speed;
  cue.vy = Math.sin(shot.angle) * speed;
  // Kanan (+) => omega_z negatif.
  cue.spinSide = -cx * PHYSICS.SPIN_SIDE_FACTOR * speed;
  // Atas (+) => follow, bawah (-) => draw.
  cue.spinFollow = cy * PHYSICS.SPIN_FOLLOW_FACTOR * speed;
  world.events.length = 0;
}

function potBall(world: WorldState, b: Ball, pocketIndex: number, record: boolean): void {
  b.onTable = false;
  b.pottedAt = pocketIndex;
  b.vx = 0;
  b.vy = 0;
  b.spinSide = 0;
  b.spinFollow = 0;
  if (record) world.events.push({ type: "potted", ball: b.id, pocket: pocketIndex });
}

function nearestPocketIndex(b: Ball): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < POCKETS.length; i++) {
    const p = POCKETS[i]!;
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Terapkan follow/draw bola yang punya spinFollow setelah tumbukan. */
function applyFollow(b: Ball, preVx: number, preVy: number): void {
  if (Math.abs(b.spinFollow) < 0.5) {
    b.spinFollow = 0;
    return;
  }
  const sp = Math.hypot(preVx, preVy);
  if (sp > 1e-6) {
    const k = b.spinFollow * PHYSICS.SPIN_FOLLOW_TRANSFER;
    b.vx += (preVx / sp) * k;
    b.vy += (preVy / sp) * k;
  }
  b.spinFollow = 0;
}

/**
 * Pantulan bantalan.
 * @param nx,ny normal ke dalam meja.
 */
function bounceCushion(
  world: WorldState,
  b: Ball,
  nx: number,
  ny: number,
  record: boolean,
): void {
  const vn = b.vx * nx + b.vy * ny;
  if (vn >= 0) return; // sudah menjauh dari bantalan

  const tx = ny;
  const ty = -nx;
  const vt = b.vx * tx + b.vy * ty;
  const vnNew = -vn * PHYSICS.CUSHION_RESTITUTION;

  // Side spin mengubah komponen tangensial.
  let vtNew = vt;
  if (Math.abs(b.spinSide) > 0.5) {
    vtNew = vt - PHYSICS.SPIN_CUSHION_GRIP * b.spinSide;
    b.spinSide *= PHYSICS.SPIN_CUSHION_KEEP;
  }

  b.vx = nx * vnNew + tx * vtNew;
  b.vy = ny * vnNew + ty * vtNew;
  if (record) world.events.push({ type: "cushion", ball: b.id });
}

function collideBalls(
  world: WorldState,
  a: Ball,
  b: Ball,
  record: boolean,
): void {
  const minD = TABLE.R * 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minD * minD || d2 < 1e-9) return;

  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  const overlap = minD - d;

  // Pisahkan posisi agar tidak tetap bertumpuk.
  a.x -= nx * overlap * 0.5;
  a.y -= ny * overlap * 0.5;
  b.x += nx * overlap * 0.5;
  b.y += ny * overlap * 0.5;

  const preAx = a.vx;
  const preAy = a.vy;
  const preBx = b.vx;
  const preBy = b.vy;

  const rvx = preBx - preAx;
  const rvy = preBy - preAy;
  const vn = rvx * nx + rvy * ny;
  if (vn >= -1e-6) return;

  const j = (-(1 + PHYSICS.BALL_RESTITUTION) * vn) / 2;
  a.vx = preAx - j * nx;
  a.vy = preAy - j * ny;
  b.vx = preBx + j * nx;
  b.vy = preBy + j * ny;

  applyFollow(a, preAx, preAy);
  applyFollow(b, preBx, preBy);

  if (record) world.events.push({ type: "ballHit", a: a.id, b: b.id });
}

/** Satu langkah fisika fixed-timestep. */
export function stepWorld(world: WorldState, record = true): void {
  const { W, H, R } = TABLE;
  const dt = PHYSICS.DT;
  const balls = world.balls;

  // 1. Integrasi gerak + gesekan gulir + peluruhan spin.
  for (const b of balls) {
    if (!b.onTable) continue;

    const sp = Math.hypot(b.vx, b.vy);
    if (sp === 0) {
      b.spinSide = 0;
      b.spinFollow = 0;
      continue;
    }

    const ns = sp - PHYSICS.ROLL_DECEL * dt;
    if (ns <= PHYSICS.STOP_SPEED) {
      b.vx = 0;
      b.vy = 0;
      b.spinSide = 0;
      b.spinFollow = 0;
      continue;
    }

    const k = ns / sp;
    b.vx *= k;
    b.vy *= k;

    b.spinFollow *= Math.exp(-PHYSICS.SPIN_FOLLOW_DECAY * dt);
    if (Math.abs(b.spinFollow) < 0.5) b.spinFollow = 0;
    b.spinSide *= Math.exp(-PHYSICS.SPIN_SIDE_DECAY * dt);
    if (Math.abs(b.spinSide) < 0.5) b.spinSide = 0;

    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }

  // 2. Lubang.
  for (const b of balls) {
    if (!b.onTable) continue;
    for (let pi = 0; pi < POCKETS.length; pi++) {
      const p = POCKETS[pi]!;
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (dx * dx + dy * dy <= p.capture * p.capture) {
        potBall(world, b, pi, record);
        break;
      }
    }
  }

  // 3. Bantalan.
  const inCornerMouthY = (y: number) =>
    y < PHYSICS.CORNER_MOUTH || y > H - PHYSICS.CORNER_MOUTH;
  const inMouthX = (x: number) =>
    x < PHYSICS.CORNER_MOUTH ||
    x > W - PHYSICS.CORNER_MOUTH ||
    Math.abs(x - W / 2) < PHYSICS.SIDE_MOUTH;

  for (const b of balls) {
    if (!b.onTable) continue;

    // Pengaman: bola lolos keluar meja -> anggap masuk lubang terdekat.
    if (b.x < -3 * R || b.x > W + 3 * R || b.y < -3 * R || b.y > H + 3 * R) {
      potBall(world, b, nearestPocketIndex(b), record);
      continue;
    }

    if (b.x < R && !inCornerMouthY(b.y)) {
      b.x = R;
      bounceCushion(world, b, 1, 0, record);
    } else if (b.x > W - R && !inCornerMouthY(b.y)) {
      b.x = W - R;
      bounceCushion(world, b, -1, 0, record);
    }

    if (b.y < R && !inMouthX(b.x)) {
      b.y = R;
      bounceCushion(world, b, 0, 1, record);
    } else if (b.y > H - R && !inMouthX(b.x)) {
      b.y = H - R;
      bounceCushion(world, b, 0, -1, record);
    }
  }

  // 4. Tumbukan bola-bola.
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i]!;
    if (!a.onTable) continue;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j]!;
      if (!b.onTable) continue;
      collideBalls(world, a, b, record);
    }
  }
}

/** Sandbox: tempatkan bola putih di head spot / posisi bebas terdekat. */
export function respawnCue(world: WorldState): void {
  const cue = cueBall(world);
  const { W, H, R } = TABLE;
  const candidates: Array<[number, number]> = [
    [W * 0.25, H / 2],
    [W * 0.25, H / 2 - 40],
    [W * 0.25, H / 2 + 40],
    [W * 0.2, H / 2],
    [W * 0.3, H / 2],
  ];

  const isFree = (x: number, y: number) => {
    if (x < R || x > W - R || y < R || y > H - R) return false;
    for (const b of world.balls) {
      if (b.id === 0 || !b.onTable) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      if (dx * dx + dy * dy < (2 * R + 1) * (2 * R + 1)) return false;
    }
    return true;
  };

  let spot = candidates[0]!;
  for (const c of candidates) {
    if (isFree(c[0], c[1])) {
      spot = c;
      break;
    }
  }

  cue.onTable = true;
  cue.pottedAt = null;
  cue.x = spot[0];
  cue.y = spot[1];
  cue.vx = 0;
  cue.vy = 0;
  cue.spinSide = 0;
  cue.spinFollow = 0;
}
