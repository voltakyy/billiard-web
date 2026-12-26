// Aturan 8-ball: giliran, grup solid/stripe, foul, ball-in-hand, menang/kalah.
// evaluateShot() murni (tidak mengubah state) supaya bisa dipakai AI untuk simulasi.
import type { SimEvent, WorldState } from "./physics";

export type Group = "solid" | "stripe";
export type PlayerId = 0 | 1;

export interface ShotResult {
  isBreak: boolean;
  potted: number[];
  cuePotted: boolean;
  eightPotted: boolean;
  firstContact: number | null;
  foul: boolean;
  foulReason: string | null;
  rerack: boolean;
  winner: PlayerId | null;
  continueTurn: boolean;
  assignedGroup: Group | null;
  pottedOwn: number;
  pottedOpp: number;
}

export interface RulesState {
  turn: PlayerId;
  groups: [Group | null, Group | null];
  open: boolean;
  breakDone: boolean;
  ballInHand: boolean;
  winner: PlayerId | null;
  message: string;
  messageId: number;
  lastResult: ShotResult | null;
}

export const PLAYER_NAMES: [string, string] = ["Kamu", "AI"];

export function createRules(): RulesState {
  return {
    turn: 0,
    groups: [null, null],
    open: true,
    breakDone: false,
    ballInHand: false,
    winner: null,
    message: "",
    messageId: 0,
    lastResult: null,
  };
}

export function groupOf(id: number): Group | null {
  if (id >= 1 && id <= 7) return "solid";
  if (id >= 9 && id <= 15) return "stripe";
  return null;
}

export function groupLabel(g: Group): string {
  return g === "solid" ? "SOLID (1–7)" : "STRIPE (9–15)";
}

export function otherPlayer(p: PlayerId): PlayerId {
  return p === 0 ? 1 : 0;
}

/** Jumlah bola grup yang masih di meja. */
export function remainingCount(world: WorldState, group: Group | null): number {
  if (!group) return 0;
  let n = 0;
  for (const b of world.balls) {
    if (b.onTable && groupOf(b.id) === group) n++;
  }
  return n;
}

/**
 * Evaluasi hasil satu pukulan dari daftar event fisika.
 * `world` adalah kondisi SETELAH pukulan selesai.
 */
export function evaluateShot(
  state: RulesState,
  world: WorldState,
  events: SimEvent[],
): ShotResult {
  const isBreak = !state.breakDone;
  const shooter = state.turn;
  const opponent = otherPlayer(shooter);

  const potted: number[] = [];
  let firstContact: number | null = null;
  let railAfterContact = false;
  let potAfterContact = false;

  for (const ev of events) {
    if (ev.type === "ballHit") {
      if (firstContact === null) {
        if (ev.a === 0) firstContact = ev.b;
        else if (ev.b === 0) firstContact = ev.a;
      }
    } else if (ev.type === "cushion") {
      if (firstContact !== null) railAfterContact = true;
    } else if (ev.type === "potted") {
      potted.push(ev.ball);
      if (firstContact !== null) potAfterContact = true;
    }
  }

  const cuePotted = potted.includes(0);
  const eightPotted = potted.includes(8);
  const shooterGroup = state.groups[shooter];

  // Kondisi grup sendiri SEBELUM pukulan ini (bola yang masuk dihitung masih ada).
  const pottedOwnPre = shooterGroup
    ? potted.filter((id) => groupOf(id) === shooterGroup).length
    : 0;
  const ownPreOnTable = shooterGroup
    ? remainingCount(world, shooterGroup) + pottedOwnPre
    : 0;
  const onEight = shooterGroup !== null && ownPreOnTable === 0;

  let foul = false;
  let foulReason: string | null = null;

  if (firstContact === null) {
    foul = true;
    foulReason = "tidak mengenai bola apa pun";
  } else if (!isBreak) {
    if (onEight) {
      if (firstContact !== 8) {
        foul = true;
        foulReason = "harus mengenai bola 8 lebih dulu";
      }
    } else if (shooterGroup === null) {
      if (firstContact === 8) {
        foul = true;
        foulReason = "bola 8 tidak boleh jadi kontak pertama saat meja terbuka";
      }
    } else if (groupOf(firstContact) !== shooterGroup) {
      foul = true;
      foulReason = "salah bola pertama (bukan grup sendiri)";
    }
  }

  if (!foul && firstContact !== null && !railAfterContact && !potAfterContact) {
    foul = true;
    foulReason = "tidak ada bola mengenai bantalan setelah kontak";
  }

  if (cuePotted) {
    foul = true;
    foulReason = "bola putih masuk lubang (scratch)";
  }

  let winner: PlayerId | null = null;
  let rerack = false;
  let continueTurn = false;
  let assignedGroup: Group | null = null;
  let pottedOwn = 0;
  let pottedOpp = 0;

  if (eightPotted) {
    if (isBreak) {
      rerack = true;
    } else if (onEight && !foul && firstContact === 8) {
      winner = shooter;
    } else {
      winner = opponent;
    }
  }

  const pottedNonEight = potted.filter((id) => id !== 0 && id !== 8);

  if (winner === null && !rerack) {
    if (isBreak) {
      // Break: meja tetap terbuka, grup belum ditentukan.
      continueTurn = !foul && pottedNonEight.length > 0;
    } else {
      if (shooterGroup === null && pottedNonEight.length > 0) {
        assignedGroup = groupOf(pottedNonEight[0]!)!;
      }
      const targetGroup = shooterGroup ?? assignedGroup;
      for (const id of pottedNonEight) {
        if (groupOf(id) === targetGroup) pottedOwn++;
        else pottedOpp++;
      }
      continueTurn = !foul && pottedOwn > 0;
    }
  }

  return {
    isBreak,
    potted,
    cuePotted,
    eightPotted,
    firstContact,
    foul,
    foulReason,
    rerack,
    winner,
    continueTurn,
    assignedGroup,
    pottedOwn,
    pottedOpp,
  };
}

/** Terapkan hasil pukulan ke state aturan. `world` hanya dibaca. */
export function applyShot(
  state: RulesState,
  world: WorldState,
  events: SimEvent[],
  names: [string, string] = PLAYER_NAMES,
): { rerack: boolean } {
  const result = evaluateShot(state, world, events);
  const shooter = state.turn;
  const opponent = otherPlayer(shooter);
  state.lastResult = result;

  if (!result.rerack) state.breakDone = true;

  if (result.assignedGroup !== null) {
    state.groups[shooter] = result.assignedGroup;
    state.groups[opponent] = result.assignedGroup === "solid" ? "stripe" : "solid";
    state.open = false;
  }

  const pottedTxt = result.potted
    .filter((id) => id !== 0)
    .map((id) => String(id))
    .join(", ");

  if (result.winner !== null) {
    state.winner = result.winner;
    state.ballInHand = false;
    state.message =
      result.winner === shooter
        ? `${names[shooter]} memasukkan bola 8 dengan sah — menang!`
        : `${names[shooter]} memasukkan bola 8 sebelum waktunya — ${names[opponent]} menang!`;
  } else if (result.rerack) {
    state.breakDone = false;
    state.ballInHand = result.foul;
    if (result.foul) state.turn = opponent;
    state.message = "Bola 8 masuk saat break — rak diulang";
  } else if (result.foul) {
    state.turn = opponent;
    state.ballInHand = true;
    state.message = `Foul ${names[shooter]}: ${result.foulReason} — ball in hand untuk ${names[opponent]}`;
  } else if (result.continueTurn) {
    state.ballInHand = false;
    state.message = result.assignedGroup
      ? `${names[shooter]} dapat ${groupLabel(result.assignedGroup)} dan lanjut menembak`
      : `${names[shooter]} memasukkan bola ${pottedTxt} — lanjut menembak`;
  } else {
    state.turn = opponent;
    state.ballInHand = false;
    state.message =
      result.pottedOpp > 0
        ? `Hanya bola lawan yang masuk — giliran ${names[opponent]}`
        : `Tidak ada bola grup sendiri yang masuk — giliran ${names[opponent]}`;
  }

  state.messageId++;
  return { rerack: result.rerack };
}
