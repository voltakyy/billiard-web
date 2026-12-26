import {
  PHYSICS,
  POCKETS,
  anyBallMoving,
  cloneWorld,
  stepWorld,
  strikeCue,
  type ShotInput,
  type WorldState,
} from "./physics";

export interface PathPoint {
  x: number;
  y: number;
}

export interface PredictedPath {
  ballId: number;
  points: PathPoint[];
  /** Index lubang jika lintasan berakhir di lubang. */
  pottedPocket: number | null;
}

export interface Prediction {
  paths: PredictedPath[];
  /** Pusat bola putih saat kontak pertama dengan bola sasaran (ghost ball). */
  ghostBall: PathPoint | null;
  /** Id bola yang diprediksi masuk lubang. */
  potted: number[];
}

const MAX_STEPS = Math.ceil(14 / PHYSICS.DT);
const DIR_CHANGE_DOT = 1 - 1e-4;

interface Track {
  points: PathPoint[];
  dirX: number;
  dirY: number;
  moving: boolean;
  pottedPocket: number | null;
  done: boolean;
}

function pushPoint(points: PathPoint[], x: number, y: number): void {
  const last = points[points.length - 1];
  if (last && Math.hypot(last.x - x, last.y - y) < 0.05) return;
  points.push({ x, y });
}

function simplify(points: PathPoint[]): PathPoint[] {
  const out: PathPoint[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.5) continue;
    out.push(p);
  }
  return out;
}

/**
 * Simulasikan pukulan pada salinan state memakai mesin fisika yang sama.
 * Hasilnya lintasan penuh semua bola yang bergerak sampai semuanya berhenti.
 */
export function predictShot(world: WorldState, shot: ShotInput): Prediction {
  const sim = cloneWorld(world);
  strikeCue(sim, shot);

  const tracks: Track[] = sim.balls.map((b) => {
    const t: Track = {
      points: [],
      dirX: 0,
      dirY: 0,
      moving: false,
      pottedPocket: null,
      done: !b.onTable,
    };
    if (b.id === 0 && b.onTable) {
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 1e-6) {
        t.points.push({ x: b.x, y: b.y });
        t.dirX = b.vx / sp;
        t.dirY = b.vy / sp;
        t.moving = true;
      }
    }
    return t;
  });

  let ghostBall: PathPoint | null = null;

  for (let step = 0; step < MAX_STEPS; step++) {
    if (!anyBallMoving(sim)) break;
    stepWorld(sim, false);

    for (let i = 0; i < sim.balls.length; i++) {
      const b = sim.balls[i]!;
      const t = tracks[i]!;
      if (t.done) continue;

      if (!b.onTable) {
        const p = POCKETS[b.pottedAt ?? 0]!;
        pushPoint(t.points, p.x, p.y);
        t.pottedPocket = b.pottedAt;
        t.moving = false;
        t.done = true;
        continue;
      }

      const speed = Math.hypot(b.vx, b.vy);
      if (speed > 1e-6) {
        const nx = b.vx / speed;
        const ny = b.vy / speed;

        if (!t.moving) {
          // Mulai bergerak (dari diam karena ditabrak / berhenti lalu ditabrak).
          pushPoint(t.points, b.x, b.y);
          if (i !== 0 && !ghostBall) {
            const cue = sim.balls[0]!;
            ghostBall = { x: cue.x, y: cue.y };
          }
          t.moving = true;
          t.dirX = nx;
          t.dirY = ny;
        } else if (nx * t.dirX + ny * t.dirY < DIR_CHANGE_DOT) {
          // Arah berubah di langkah ini -> posisi sekarang = titik tumbukan/pantulan.
          pushPoint(t.points, b.x, b.y);
          t.dirX = nx;
          t.dirY = ny;
        }
      } else if (t.moving) {
        // Berhenti.
        pushPoint(t.points, b.x, b.y);
        t.moving = false;
      }
    }
  }

  // Tutup lintasan yang masih bergerak saat batas waktu simulasi tercapai.
  for (let i = 0; i < sim.balls.length; i++) {
    const b = sim.balls[i]!;
    const t = tracks[i]!;
    if (t.moving && b.onTable) pushPoint(t.points, b.x, b.y);
  }

  const paths: PredictedPath[] = [];
  const potted: number[] = [];

  for (let i = 0; i < sim.balls.length; i++) {
    const t = tracks[i]!;
    const points = simplify(t.points);
    if (points.length >= 2) {
      paths.push({ ballId: i, points, pottedPocket: t.pottedPocket });
    }
    if (t.pottedPocket !== null) potted.push(i);
  }

  return { paths, ghostBall, potted };
}
