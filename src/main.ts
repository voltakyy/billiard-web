import "./style.css";
import {
  TABLE,
  PHYSICS,
  createWorld,
  stepWorld,
  allStopped,
  anyBallMoving,
  cueBall,
  strikeCue,
  respawnCue,
  type WorldState,
  type ShotInput,
} from "./game/physics";
import { predictShot, type Prediction } from "./game/predict";
import {
  createRules,
  applyShot,
  remainingCount,
  PLAYER_NAMES,
  type Group,
  type PlayerId,
  type RulesState,
} from "./game/rules";
import { chooseAiShot, chooseBallInHandSpot } from "./game/ai";
import { renderScene, type AimView, type SceneUi } from "./render/table";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const ctxOrNull = canvas.getContext("2d");
if (!ctxOrNull) throw new Error("Canvas 2D tidak tersedia");
const ctx: CanvasRenderingContext2D = ctxOrNull;

const el = {
  powerWrap: document.getElementById("power-wrap")!,
  powerFill: document.getElementById("power-fill")!,
  powerPct: document.getElementById("power-pct")!,
  spinWidget: document.getElementById("spin-widget")!,
  spinBall: document.getElementById("spin-ball")!,
  spinDot: document.getElementById("spin-dot")!,
  chipHuman: document.getElementById("chip-human")!,
  chipAi: document.getElementById("chip-ai")!,
  groupHuman: document.getElementById("group-human")!,
  groupAi: document.getElementById("group-ai")!,
  modeChip: document.getElementById("mode-chip")!,
  hint: document.getElementById("hint")!,
  toast: document.getElementById("toast")!,
  modal: document.getElementById("modal")!,
  modalKicker: document.getElementById("modal-kicker")!,
  modalTitle: document.getElementById("modal-title")!,
  modalText: document.getElementById("modal-text")!,
  modalBtn: document.getElementById("modal-btn")!,
};

type Phase = "aim" | "placing" | "moving" | "ai-think" | "over";

const HINTS: Record<Phase, string> = {
  aim: 'Tarik ke belakang lalu lepas untuk memukul <span class="sep">·</span> Geser titik merah untuk spin <span class="sep">·</span> <kbd>R</kbd> reset',
  placing: 'Ball in hand — geser bola putih ke posisi bebas, lalu lepas <span class="sep">·</span> <kbd>R</kbd> reset',
  moving: "Bola sedang bergerak…",
  "ai-think": "AI sedang berpikir…",
  over: "Permainan selesai — tekan Main lagi",
};

const view = { dpr: 1, scale: 1 };

let world: WorldState = createWorld();
let rules: RulesState = createRules();
let phase: Phase = "aim";
let accumulator = 0;
let lastTime = performance.now();
let generation = 0;

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
}
let drag: DragState | null = null;

interface PlaceDrag {
  pointerId: number;
  offsetX: number;
  offsetY: number;
  origX: number;
  origY: number;
}
let placeDrag: PlaceDrag | null = null;

/** Titik sodok pada bola putih: x kanan (+), y atas (+ = follow/topspin). */
const contact = { x: 0, y: 0 };

let prediction: Prediction | null = null;
let predictionKey = "";
let toastTimer = 0;

/** Tarikan minimal (px CSS) sebelum power mulai naik. */
const DEADZONE_PX = 10;
/** Tarikan (px CSS) untuk power 100%. */
const MAX_PULL_PX = 170;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function resize(): void {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const padX = 10;
  const padTop = 54;
  const padBottom = 86;

  const totalW = TABLE.W + 2 * TABLE.RAIL;
  const totalH = TABLE.H + 2 * TABLE.RAIL;
  const availW = Math.max(120, vw - padX * 2);
  const availH = Math.max(100, vh - padTop - padBottom);

  const scale = Math.min(availW / totalW, availH / totalH);
  const cssW = totalW * scale;
  const cssH = totalH * scale;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));

  view.dpr = canvas.width / cssW;
  view.scale = scale;

  updateSpinUi();
}

function clientToWorld(clientX: number, clientY: number): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left) / view.scale - TABLE.RAIL,
    y: (clientY - rect.top) / view.scale - TABLE.RAIL,
  };
}

function shotFromAim(aim: AimView): ShotInput {
  return {
    angle: aim.angle,
    power: aim.power,
    contactX: contact.x,
    contactY: contact.y,
  };
}

function computeAim(): AimView | null {
  if (!drag) return null;
  const dx = drag.x - drag.startX;
  const dy = drag.y - drag.startY;
  const dist = Math.hypot(dx, dy);
  if (dist < 6) return null;

  return {
    // Tarik ke belakang -> bola meluncur ke arah sebaliknya.
    angle: Math.atan2(-dy, -dx),
    power: clamp01((dist - DEADZONE_PX) / MAX_PULL_PX),
    valid: true,
  };
}

function updatePowerUi(aim: AimView | null): void {
  if (!aim) {
    el.powerWrap.classList.remove("visible");
    return;
  }
  const pct = Math.round(aim.power * 100);
  el.powerWrap.classList.add("visible");
  el.powerFill.style.width = `${pct}%`;
  el.powerPct.textContent = `${pct}%`;
}

function updateSpinUi(): void {
  const half = el.spinBall.clientWidth / 2 || 32;
  const maxOffset = Math.max(0, half - 9);
  const tx = contact.x * maxOffset;
  const ty = -contact.y * maxOffset;
  el.spinDot.style.transform = `translate(calc(-50% + ${tx.toFixed(2)}px), calc(-50% + ${ty.toFixed(2)}px))`;
}

function setContactFromPointer(e: PointerEvent): void {
  const rect = el.spinBall.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const radius = rect.width / 2 - 9;
  if (radius <= 0) return;

  let dx = (e.clientX - cx) / radius;
  let dy = (e.clientY - cy) / radius;
  const len = Math.hypot(dx, dy);
  if (len > 1) {
    dx /= len;
    dy /= len;
  }

  contact.x = dx;
  contact.y = -dy;
  updateSpinUi();
}

let spinPointerId: number | null = null;

el.spinWidget.addEventListener("pointerdown", (e) => {
  if (el.spinWidget.classList.contains("disabled")) return;
  spinPointerId = e.pointerId;
  el.spinWidget.setPointerCapture(e.pointerId);
  setContactFromPointer(e);
  e.preventDefault();
});

el.spinWidget.addEventListener("pointermove", (e) => {
  if (spinPointerId !== e.pointerId) return;
  setContactFromPointer(e);
});

function endSpin(e: PointerEvent): void {
  if (spinPointerId !== e.pointerId) return;
  if (el.spinWidget.hasPointerCapture(e.pointerId)) {
    el.spinWidget.releasePointerCapture(e.pointerId);
  }
  spinPointerId = null;
}

el.spinWidget.addEventListener("pointerup", endSpin);
el.spinWidget.addEventListener("pointercancel", endSpin);
el.spinWidget.addEventListener("dblclick", () => {
  contact.x = 0;
  contact.y = 0;
  updateSpinUi();
});

function isValidCueSpot(x: number, y: number): boolean {
  const R = TABLE.R;
  if (x < R + 0.5 || x > TABLE.W - R - 0.5 || y < R + 0.5 || y > TABLE.H - R - 0.5) {
    return false;
  }
  for (const b of world.balls) {
    if (!b.onTable || b.id === 0) continue;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy < (2 * R + 0.6) * (2 * R + 0.6)) return false;
  }
  return true;
}

function setGroupChip(node: HTMLElement, player: PlayerId): void {
  const g: Group | null = rules.groups[player];
  node.classList.remove("solid", "stripe");
  if (!g) {
    node.textContent = "—";
    return;
  }
  node.classList.add(g);
  const left = remainingCount(world, g);
  node.textContent =
    left === 0 ? "BOLA 8" : `${g === "solid" ? "SOLID" : "STRIPE"} · ${left}`;
}

function syncHud(): void {
  setGroupChip(el.groupHuman, 0);
  setGroupChip(el.groupAi, 1);
  const playing = rules.winner === null;
  el.chipHuman.classList.toggle("active", playing && rules.turn === 0);
  el.chipAi.classList.toggle("active", playing && rules.turn === 1);
  el.modeChip.textContent = !playing
    ? "SELESAI"
    : !rules.breakDone
      ? "BREAK"
      : rules.open
        ? "MEJA TERBUKA"
        : "8-BALL";
  el.hint.innerHTML = HINTS[phase];
}

function showToast(msg: string): void {
  if (!msg) return;
  el.toast.textContent = msg;
  el.toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.toast.classList.remove("show"), 3000);
}

function showModal(winner: PlayerId, detail: string): void {
  el.modalKicker.textContent = winner === 0 ? "KAMU MENANG" : "AI MENANG";
  el.modalTitle.textContent = winner === 0 ? "Bola 8 masuk! 🎉" : "Kamu kalah";
  el.modalText.textContent = detail;
  el.modal.classList.add("show");
}

function takeShot(shot: ShotInput): void {
  strikeCue(world, shot);
  accumulator = 0;
  phase = "moving";
  prediction = null;
  predictionKey = "";
  drag = null;
  placeDrag = null;
  canvas.classList.remove("dragging");
  syncHud();
}

function scheduleAi(): void {
  const gen = generation;
  phase = "ai-think";
  syncHud();

  window.setTimeout(() => {
    if (gen !== generation) return;
    if (rules.winner !== null || rules.turn !== 1) return;

    if (rules.ballInHand) {
      const spot = chooseBallInHandSpot(world, rules);
      const cue = cueBall(world);
      cue.onTable = true;
      cue.pottedAt = null;
      cue.x = spot.x;
      cue.y = spot.y;
      cue.vx = 0;
      cue.vy = 0;
      cue.spinSide = 0;
      cue.spinFollow = 0;
      rules.ballInHand = false;
      showToast("AI menempatkan bola putih (ball in hand)");
    }

    const shot = chooseAiShot(world, rules);
    if (gen !== generation) return;
    takeShot(shot);
  }, 520);
}

function resolveShot(): void {
  accumulator = 0;
  const cueWasPotted = world.events.some((e) => e.type === "potted" && e.ball === 0);
  const applied = applyShot(rules, world, world.events, PLAYER_NAMES);

  if (applied.rerack) {
    world = createWorld();
  } else if (cueWasPotted || !cueBall(world).onTable) {
    respawnCue(world);
  }

  showToast(rules.message);

  if (rules.winner !== null) {
    phase = "over";
    syncHud();
    showModal(rules.winner, rules.message);
    return;
  }

  if (rules.turn === 1) {
    scheduleAi();
    return;
  }

  if (rules.ballInHand) {
    if (!cueBall(world).onTable) respawnCue(world);
    phase = "placing";
  } else {
    phase = "aim";
  }
  syncHud();
}

function resetGame(): void {
  generation++;
  world = createWorld();
  rules = createRules();
  phase = "aim";
  accumulator = 0;
  drag = null;
  placeDrag = null;
  contact.x = 0;
  contact.y = 0;
  prediction = null;
  predictionKey = "";
  canvas.classList.remove("dragging");
  el.modal.classList.remove("show");
  el.toast.classList.remove("show");
  updateSpinUi();
  syncHud();
  if (rules.turn === 1) scheduleAi();
}

el.modalBtn.addEventListener("click", resetGame);

canvas.addEventListener("pointerdown", (e) => {
  if (phase === "placing") {
    if (placeDrag) return;
    const cue = cueBall(world);
    if (!cue.onTable) return;
    const p = clientToWorld(e.clientX, e.clientY);
    const nearCue = Math.hypot(p.x - cue.x, p.y - cue.y) <= TABLE.R * 2.2;
    placeDrag = {
      pointerId: e.pointerId,
      origX: cue.x,
      origY: cue.y,
      offsetX: nearCue ? cue.x - p.x : 0,
      offsetY: nearCue ? cue.y - p.y : 0,
    };
    if (!nearCue) {
      cue.x = clamp(p.x, TABLE.R + 0.5, TABLE.W - TABLE.R - 0.5);
      cue.y = clamp(p.y, TABLE.R + 0.5, TABLE.H - TABLE.R - 0.5);
    }
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("dragging");
    e.preventDefault();
    return;
  }

  if (phase !== "aim" || drag) return;
  if (!allStopped(world) || !cueBall(world).onTable) return;

  drag = {
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    x: e.clientX,
    y: e.clientY,
  };
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add("dragging");
  e.preventDefault();
});

canvas.addEventListener("pointermove", (e) => {
  if (placeDrag && e.pointerId === placeDrag.pointerId) {
    const cue = cueBall(world);
    const p = clientToWorld(e.clientX, e.clientY);
    cue.x = clamp(p.x + placeDrag.offsetX, TABLE.R + 0.5, TABLE.W - TABLE.R - 0.5);
    cue.y = clamp(p.y + placeDrag.offsetY, TABLE.R + 0.5, TABLE.H - TABLE.R - 0.5);
    return;
  }
  if (!drag || e.pointerId !== drag.pointerId) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
});

function endPointer(e: PointerEvent, shoot: boolean): void {
  if (placeDrag && e.pointerId === placeDrag.pointerId) {
    const cue = cueBall(world);
    const valid = isValidCueSpot(cue.x, cue.y);
    if (!valid) {
      cue.x = placeDrag.origX;
      cue.y = placeDrag.origY;
    }
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    placeDrag = null;
    canvas.classList.remove("dragging");
    if (valid) {
      rules.ballInHand = false;
      phase = "aim";
      syncHud();
    }
    return;
  }

  if (!drag || e.pointerId !== drag.pointerId) return;
  const aim = shoot ? computeAim() : null;
  if (canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }
  drag = null;
  canvas.classList.remove("dragging");

  if (
    aim &&
    aim.power > 0.02 &&
    phase === "aim" &&
    allStopped(world) &&
    cueBall(world).onTable
  ) {
    takeShot(shotFromAim(aim));
  }
}

canvas.addEventListener("pointerup", (e) => endPointer(e, true));
canvas.addEventListener("pointercancel", (e) => endPointer(e, false));

window.addEventListener("blur", () => {
  if (placeDrag) {
    const cue = cueBall(world);
    cue.x = placeDrag.origX;
    cue.y = placeDrag.origY;
    placeDrag = null;
  }
  drag = null;
  canvas.classList.remove("dragging");
});

window.addEventListener("keydown", (e) => {
  if (e.key === "r" || e.key === "R") resetGame();
  if (e.key === "Escape") {
    drag = null;
    if (placeDrag) {
      const cue = cueBall(world);
      cue.x = placeDrag.origX;
      cue.y = placeDrag.origY;
      placeDrag = null;
    }
    canvas.classList.remove("dragging");
  }
});

window.addEventListener("resize", resize);

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  if (anyBallMoving(world)) {
    accumulator += dt;
    let guard = 0;
    while (accumulator >= PHYSICS.DT && guard < 80) {
      stepWorld(world);
      accumulator -= PHYSICS.DT;
      guard++;
      if (!anyBallMoving(world)) break;
    }
    if (!anyBallMoving(world)) {
      accumulator = 0;
      if (phase === "moving") resolveShot();
    }
  } else {
    accumulator = 0;
  }

  const aim = phase === "aim" && drag ? computeAim() : null;
  updatePowerUi(aim);
  el.spinWidget.classList.toggle("disabled", phase !== "aim");

  if (aim) {
    const shot = shotFromAim(aim);
    const key = `${shot.angle.toFixed(4)}|${shot.power.toFixed(3)}|${shot.contactX.toFixed(3)}|${shot.contactY.toFixed(3)}`;
    if (!prediction || key !== predictionKey) {
      prediction = predictShot(world, shot);
      predictionKey = key;
    }
  } else {
    prediction = null;
    predictionKey = "";
  }

  const placing = phase === "placing";
  const cue = cueBall(world);
  const ui: SceneUi = {
    placing,
    placingInvalid: placing && cue.onTable && !isValidCueSpot(cue.x, cue.y),
  };

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  renderScene(ctx, world, view, aim, prediction, ui);

  requestAnimationFrame(frame);
}

resize();
syncHud();
requestAnimationFrame((t) => {
  lastTime = t;
  frame(t);
});
