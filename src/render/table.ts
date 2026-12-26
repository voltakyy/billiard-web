import { TABLE, POCKETS, type Ball, type WorldState } from "../game/physics";
import type { Prediction } from "../game/predict";

export interface ViewTransform {
  dpr: number;
  /** CSS px per world unit. */
  scale: number;
}

export interface AimView {
  /** Arah pukulan (radian). */
  angle: number;
  /** Power 0..1. */
  power: number;
  valid: boolean;
}

const TAU = Math.PI * 2;

const BALL_COLORS: Record<number, string> = {
  1: "#efc130",
  2: "#2563c9",
  3: "#d23c31",
  4: "#6d31a2",
  5: "#e77b1f",
  6: "#1c8a4e",
  7: "#8c2424",
  8: "#181a1d",
  9: "#efc130",
  10: "#2563c9",
  11: "#d23c31",
  12: "#6d31a2",
  13: "#e77b1f",
  14: "#1c8a4e",
  15: "#8c2424",
};

export interface SceneUi {
  /** Fase ball-in-hand: bola putih bisa digeser. */
  placing: boolean;
  /** Posisi bola putih saat digeser tidak valid (menumpuk / di luar meja). */
  placingInvalid: boolean;
}

export function renderScene(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  view: ViewTransform,
  aim: AimView | null,
  prediction: Prediction | null,
  ui: SceneUi = { placing: false, placingInvalid: false },
): void {
  const s = view.dpr * view.scale;
  ctx.setTransform(s, 0, 0, s, s * TABLE.RAIL, s * TABLE.RAIL);

  drawTable(ctx);

  if (prediction) drawPrediction(ctx, prediction);

  for (const b of world.balls) drawBall(ctx, b);

  if (ui.placing) drawPlacingCue(ctx, world, ui.placingInvalid);

  if (prediction) drawGhostBall(ctx, prediction);

  if (aim && aim.valid) drawCueStick(ctx, world, aim);
}

function drawPlacingCue(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  invalid: boolean,
): void {
  const cue = world.balls[0];
  if (!cue || !cue.onTable) return;
  const R = TABLE.R;
  const color = invalid ? "255, 107, 94" : "61, 220, 151";

  ctx.save();
  ctx.beginPath();
  ctx.arc(cue.x, cue.y, R + 7, 0, TAU);
  ctx.setLineDash([5, 4.5]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = `rgba(${color}, 0.95)`;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cue.x, cue.y, R + 12, 0, TAU);
  ctx.setLineDash([]);
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = `rgba(${color}, 0.3)`;
  ctx.stroke();
  ctx.restore();
}

function drawTable(ctx: CanvasRenderingContext2D): void {
  const { W, H, RAIL, CUSHION } = TABLE;

  // Bayangan lembut di bawah meja.
  for (let i = 6; i >= 1; i--) {
    ctx.beginPath();
    ctx.roundRect(
      -RAIL - i * 4,
      -RAIL - i * 4 + 14,
      W + 2 * (RAIL + i * 4),
      H + 2 * (RAIL + i * 4),
      48 + i * 3,
    );
    ctx.fillStyle = `rgba(0, 0, 0, ${0.035 + i * 0.008})`;
    ctx.fill();
  }

  // Rel kayu.
  const railG = ctx.createLinearGradient(-RAIL, -RAIL, W + RAIL, H + RAIL);
  railG.addColorStop(0, "#6d4d33");
  railG.addColorStop(0.42, "#563b27");
  railG.addColorStop(1, "#33231a");
  ctx.beginPath();
  ctx.roundRect(-RAIL, -RAIL, W + 2 * RAIL, H + 2 * RAIL, 46);
  ctx.fillStyle = railG;
  ctx.fill();

  // Kilau atas rel.
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-RAIL, -RAIL, W + 2 * RAIL, H + 2 * RAIL, 46);
  ctx.clip();
  const sheen = ctx.createLinearGradient(0, -RAIL, 0, 12);
  sheen.addColorStop(0, "rgba(255, 224, 184, 0.16)");
  sheen.addColorStop(0.5, "rgba(255, 224, 184, 0.03)");
  sheen.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(-RAIL, -RAIL, W + 2 * RAIL, RAIL + 14);
  ctx.restore();

  // Garis tepi luar rel.
  ctx.beginPath();
  ctx.roundRect(-RAIL + 1, -RAIL + 1, W + 2 * RAIL - 2, H + 2 * RAIL - 2, 45);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Bantalan (cushion) kain.
  ctx.beginPath();
  ctx.roundRect(-CUSHION, -CUSHION, W + 2 * CUSHION, H + 2 * CUSHION, 14);
  ctx.fillStyle = "#0d3f33";
  ctx.fill();

  // Felt.
  const felt = ctx.createRadialGradient(
    W * 0.46,
    H * 0.42,
    30,
    W * 0.5,
    H * 0.5,
    W * 0.62,
  );
  felt.addColorStop(0, "#218065");
  felt.addColorStop(0.55, "#18654f");
  felt.addColorStop(1, "#0f4737");
  ctx.fillStyle = felt;
  ctx.fillRect(0, 0, W, H);

  // Vignette felt dekat bantalan.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();

  const edge = 30;
  const topShade = ctx.createLinearGradient(0, 0, 0, edge);
  topShade.addColorStop(0, "rgba(0, 0, 0, 0.28)");
  topShade.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = topShade;
  ctx.fillRect(0, 0, W, edge);

  const bottomShade = ctx.createLinearGradient(0, H, 0, H - edge);
  bottomShade.addColorStop(0, "rgba(0, 0, 0, 0.28)");
  bottomShade.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = bottomShade;
  ctx.fillRect(0, H - edge, W, edge);

  const leftShade = ctx.createLinearGradient(0, 0, edge, 0);
  leftShade.addColorStop(0, "rgba(0, 0, 0, 0.24)");
  leftShade.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = leftShade;
  ctx.fillRect(0, 0, edge, H);

  const rightShade = ctx.createLinearGradient(W, 0, W - edge, 0);
  rightShade.addColorStop(0, "rgba(0, 0, 0, 0.24)");
  rightShade.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = rightShade;
  ctx.fillRect(W - edge, 0, edge, H);

  // Head string tipis + spot.
  ctx.beginPath();
  ctx.moveTo(W * 0.25, 0);
  ctx.lineTo(W * 0.25, H);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  for (const spot of [
    [W * 0.25, H * 0.5],
    [W * 0.75, H * 0.5],
  ] as const) {
    ctx.beginPath();
    ctx.arc(spot[0], spot[1], 2.4, 0, TAU);
    ctx.fillStyle = "rgba(236, 226, 204, 0.5)";
    ctx.fill();
  }

  // Nose cushion.
  ctx.strokeStyle = "rgba(0, 0, 0, 0.3)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, W - 2, H - 2);

  ctx.restore();

  // Diamond sights di rel.
  const dCenter = -(RAIL + CUSHION) / 2;
  for (const f of [1 / 8, 2 / 8, 3 / 8, 5 / 8, 6 / 8, 7 / 8]) {
    drawDiamond(ctx, W * f, dCenter, 4.0, 5.6);
    drawDiamond(ctx, W * f, H - dCenter, 4.0, 5.6);
  }
  for (const f of [0.25, 0.5, 0.75]) {
    drawDiamond(ctx, dCenter, H * f, 5.6, 4.0);
    drawDiamond(ctx, W - dCenter, H * f, 5.6, 4.0);
  }

  // Lubang (pockets).
  for (const p of POCKETS) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.hole + 3.5, 0, TAU);
    ctx.fillStyle = "rgba(12, 10, 8, 0.9)";
    ctx.fill();

    const pg = ctx.createRadialGradient(
      p.x - p.hole * 0.2,
      p.y + p.hole * 0.25,
      p.hole * 0.05,
      p.x,
      p.y,
      p.hole,
    );
    pg.addColorStop(0, "#000000");
    pg.addColorStop(0.6, "#030506");
    pg.addColorStop(1, "#121a1c");
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.hole, 0, TAU);
    ctx.fillStyle = pg;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(p.x, p.y, p.hole - 0.9, 0, TAU);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  hw: number,
  hh: number,
): void {
  ctx.save();
  ctx.translate(x + 0.7, y + 1.1);
  ctx.beginPath();
  ctx.moveTo(0, -hh);
  ctx.lineTo(hw, 0);
  ctx.lineTo(0, hh);
  ctx.lineTo(-hw, 0);
  ctx.closePath();
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(x, y - hh);
  ctx.lineTo(x + hw, y);
  ctx.lineTo(x, y + hh);
  ctx.lineTo(x - hw, y);
  ctx.closePath();
  ctx.fillStyle = "rgba(236, 226, 204, 0.88)";
  ctx.fill();
}

function drawBall(ctx: CanvasRenderingContext2D, b: Ball): void {
  if (!b.onTable) return;
  const R = TABLE.R;

  // Bayangan bola.
  const sh = ctx.createRadialGradient(
    b.x + 3.2,
    b.y + 4.6,
    R * 0.15,
    b.x + 3.2,
    b.y + 4.6,
    R * 1.32,
  );
  sh.addColorStop(0, "rgba(0, 0, 0, 0.42)");
  sh.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.arc(b.x + 3.2, b.y + 4.6, R * 1.32, 0, TAU);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(b.x, b.y, R, 0, TAU);
  ctx.clip();

  const color = BALL_COLORS[b.id] ?? "#dddddd";

  if (b.kind === "cue") {
    ctx.fillStyle = "#f3efe4";
    ctx.fillRect(b.x - R, b.y - R, R * 2, R * 2);
  } else if (b.kind === "stripe") {
    ctx.fillStyle = "#f4f0e6";
    ctx.fillRect(b.x - R, b.y - R, R * 2, R * 2);
    ctx.fillStyle = color;
    ctx.fillRect(b.x - R, b.y - R * 0.54, R * 2, R * 1.08);
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(b.x - R, b.y - R, R * 2, R * 2);
  }

  // Shading sphere.
  const shade = ctx.createRadialGradient(
    b.x - R * 0.36,
    b.y - R * 0.42,
    R * 0.08,
    b.x,
    b.y,
    R * 1.05,
  );
  shade.addColorStop(0, "rgba(255, 255, 255, 0.42)");
  shade.addColorStop(0.3, "rgba(255, 255, 255, 0.06)");
  shade.addColorStop(0.62, "rgba(0, 0, 0, 0)");
  shade.addColorStop(1, "rgba(0, 0, 0, 0.42)");
  ctx.fillStyle = shade;
  ctx.fillRect(b.x - R, b.y - R, R * 2, R * 2);

  // Nomor.
  if (b.kind !== "cue") {
    ctx.beginPath();
    ctx.arc(b.x, b.y, R * 0.52, 0, TAU);
    ctx.fillStyle = "#f8f4ea";
    ctx.fill();

    const twoDigit = b.id >= 10;
    ctx.fillStyle = "#191b1e";
    ctx.font = `700 ${twoDigit ? R * 0.74 : R * 0.88}px Inter, "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(b.id), b.x, b.y + R * 0.06);
  }

  // Specular highlight.
  ctx.beginPath();
  ctx.ellipse(b.x - R * 0.36, b.y - R * 0.42, R * 0.3, R * 0.18, -0.6, 0, TAU);
  ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
  ctx.fill();

  ctx.restore();

  // Rim gelap tipis.
  ctx.beginPath();
  ctx.arc(b.x, b.y, R - 0.35, 0, TAU);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
  ctx.lineWidth = 0.9;
  ctx.stroke();
}

function tracePath(
  ctx: CanvasRenderingContext2D,
  points: Array<{ x: number; y: number }>,
): void {
  const first = points[0]!;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!;
    ctx.lineTo(p.x, p.y);
  }
}

function drawPrediction(ctx: CanvasRenderingContext2D, pred: Prediction): void {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // Jalur biasa dulu, jalur yang berakhir di lubang (hijau) di atasnya.
  for (const pass of [0, 1] as const) {
    for (const path of pred.paths) {
      const isPot = path.pottedPocket !== null;
      if ((pass === 1) !== isPot) continue;

      const isCue = path.ballId === 0;
      tracePath(ctx, path.points);

      if (isPot) {
        ctx.strokeStyle = "rgba(61, 220, 151, 0.95)";
        ctx.lineWidth = isCue ? 2.8 : 2.4;
        ctx.stroke();
        ctx.save();
        ctx.strokeStyle = "rgba(61, 220, 151, 0.16)";
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.restore();
      } else if (isCue) {
        ctx.strokeStyle = "rgba(240, 246, 248, 0.86)";
        ctx.lineWidth = 2.1;
        ctx.stroke();
      } else {
        ctx.strokeStyle = "rgba(208, 218, 222, 0.5)";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
  }

  // Titik pembantu di setiap pantulan / tumbukan / ujung lintasan.
  for (const path of pred.paths) {
    const isPot = path.pottedPocket !== null;
    const isCue = path.ballId === 0;
    const last = path.points.length - 1;

    for (let i = 0; i <= last; i++) {
      const p = path.points[i]!;
      const isEnd = i === last;

      ctx.beginPath();
      if (isPot) {
        ctx.arc(p.x, p.y, isEnd ? 4.0 : 2.6, 0, TAU);
        ctx.fillStyle = isEnd ? "#3ddc97" : "rgba(61, 220, 151, 0.9)";
      } else if (isCue) {
        ctx.arc(p.x, p.y, isEnd ? 3.2 : 2.4, 0, TAU);
        ctx.fillStyle = isEnd ? "rgba(240, 246, 248, 0.95)" : "rgba(240, 246, 248, 0.8)";
      } else {
        ctx.arc(p.x, p.y, isEnd ? 2.8 : 2.0, 0, TAU);
        ctx.fillStyle = isEnd ? "rgba(214, 223, 226, 0.8)" : "rgba(214, 223, 226, 0.55)";
      }
      ctx.fill();

      if (isEnd && !isPot) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, isCue ? 4.6 : 3.8, 0, TAU);
        ctx.strokeStyle = isCue
          ? "rgba(240, 246, 248, 0.45)"
          : "rgba(214, 223, 226, 0.3)";
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

function drawGhostBall(ctx: CanvasRenderingContext2D, pred: Prediction): void {
  if (!pred.ghostBall) return;

  ctx.save();
  ctx.beginPath();
  ctx.arc(pred.ghostBall.x, pred.ghostBall.y, TABLE.R, 0, TAU);
  ctx.setLineDash([4, 3.5]);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = "rgba(240, 246, 248, 0.8)";
  ctx.stroke();
  ctx.restore();
}

function drawCueStick(
  ctx: CanvasRenderingContext2D,
  world: WorldState,
  aim: AimView,
): void {
  const cue = world.balls[0];
  if (!cue || !cue.onTable) return;

  const gap = TABLE.R + 5 + aim.power * 62;
  const tipX = -gap;
  const buttX = -gap - 430;

  ctx.save();
  ctx.translate(cue.x, cue.y);
  ctx.rotate(aim.angle);

  // Bayangan stik.
  ctx.save();
  ctx.translate(2.5, 5);
  ctx.beginPath();
  ctx.moveTo(tipX, -1.9);
  ctx.lineTo(buttX, -4.6);
  ctx.lineTo(buttX, 4.6);
  ctx.lineTo(tipX, 1.9);
  ctx.closePath();
  ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
  ctx.fill();
  ctx.restore();

  // Batang stik.
  const g = ctx.createLinearGradient(tipX, 0, buttX, 0);
  g.addColorStop(0, "#ecd6b1");
  g.addColorStop(0.62, "#c9985c");
  g.addColorStop(0.66, "#3c2c20");
  g.addColorStop(1, "#1c1512");
  ctx.beginPath();
  ctx.moveTo(tipX, -1.9);
  ctx.lineTo(buttX, -4.6);
  ctx.lineTo(buttX, 4.6);
  ctx.lineTo(tipX, 1.9);
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();

  // Ferrule.
  ctx.beginPath();
  ctx.moveTo(tipX, -1.9);
  ctx.lineTo(tipX - 10, -2.05);
  ctx.lineTo(tipX - 10, 2.05);
  ctx.lineTo(tipX, 1.9);
  ctx.closePath();
  ctx.fillStyle = "#efe6d2";
  ctx.fill();

  // Ujung kapur.
  ctx.fillStyle = "#3f8090";
  ctx.fillRect(tipX - 2.4, -1.95, 2.4, 3.9);

  // Highlight garis stik.
  ctx.beginPath();
  ctx.moveTo(tipX - 12, -1.0);
  ctx.lineTo(buttX + 6, -2.3);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
}
