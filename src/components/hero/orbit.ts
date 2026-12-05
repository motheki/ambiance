/**
 * The arithmetic of the home hero, kept apart from WebGL and the DOM so it can
 * be tested: the football's outline, where a card sits on its orbit, and which
 * chapter of the page the scene is showing.
 */

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 below `a`, 1 above `b`, an eased curve between. */
export function smoothstep(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a || 1));
  return t * t * (3 - 2 * t);
}
/** The share of a remaining distance covered in `dt` seconds, whatever the frame rate. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Half the ball's length, in units of its widest radius: a regulation ball
 * is about 11 inches long and 6.7 across. */
export const BALL_HALF_LENGTH = 1.66;
/**
 * The ball's radius at `y` along its long axis. Two circular arcs meeting in
 * a point give the outline; a little ellipse rounds the very tips, which on a
 * real ball are blunt.
 */
export function ballRadius(y: number): number {
  const t = Math.abs(y) / BALL_HALF_LENGTH;
  if (t >= 1) return 0;
  const arcRadius = (BALL_HALF_LENGTH ** 2 + 1) / 2;
  const arc = Math.sqrt(arcRadius ** 2 - y * y) - (arcRadius - 1);
  return 0.86 * arc + 0.14 * Math.sqrt(1 - t * t);
}

/** The ball's canvas is this many ball lengths across: room to turn, and for its shadow. */
export const CANVAS_PER_LENGTH = 1.5;

/** One place on the ring. Every seat turns at the same rate, evenly spaced, so no two trade places. */
export type OrbitSeat = {
  /** Distance from the ball, as a share of the ring's radius. */
  reach: number;
  /** Height above or below the ball, as a share of the room there is. */
  lift: number;
  /** How fast and from where the seat bobs. */
  bob: [rate: number, offset: number];
};
/** Neighbours alternate above and below the ball, whether four or six are in use. */
export const ORBIT_SEATS: OrbitSeat[] = [
  { reach: 1, lift: -1, bob: [0.7, 0.4] },
  { reach: 0.9, lift: 0.8, bob: [0.55, 2.1] },
  { reach: 0.96, lift: -0.5, bob: [0.62, 3.7] },
  { reach: 0.86, lift: 1, bob: [0.5, 5.2] },
  { reach: 1, lift: -0.75, bob: [0.66, 1.3] },
  { reach: 0.92, lift: 0.55, bob: [0.58, 4.4] },
];

export type OrbitRing = {
  /** Half the ring's width, and how far a seat's lift moves it, in pixels. */
  rx: number;
  ry: number;
  /** How far the ring leans toward the viewer and rolls, in radians. */
  incline: number;
  roll: number;
  /** How far below the ball's centre the ring's centre hangs, in pixels. */
  drop: number;
  /** Distance from the viewer to the ball, in pixels. */
  perspective: number;
};
export type OrbitPose = {
  /** Offset from the ball's centre, in pixels, after perspective. */
  x: number;
  y: number;
  /** Depth: positive is nearer than the ball. */
  z: number;
  scale: number;
};

/** Where a seat is at `angle` radians round the ring: 0 is to the right, a quarter turn is nearest. */
export function orbitPose(seat: OrbitSeat, angle: number, ring: OrbitRing): OrbitPose {
  const radius = ring.rx * seat.reach;
  const flatX = Math.cos(angle) * radius;
  const depth = Math.sin(angle) * radius;
  // Leaning the ring toward the viewer drops its near side and lifts its far side.
  const flatY = seat.lift * ring.ry + depth * Math.sin(ring.incline);
  const z = depth * Math.cos(ring.incline);
  const scale = ring.perspective / (ring.perspective - z);
  const cos = Math.cos(ring.roll);
  const sin = Math.sin(ring.roll);
  return {
    x: (flatX * cos - flatY * sin) * scale,
    y: (flatX * sin + flatY * cos) * scale + ring.drop,
    z,
    scale,
  };
}

/** How many times a seat has gone round the back of the ring, the far point being three quarters of a turn. */
export function lapsBehind(angle: number): number {
  return Math.floor((angle - Math.PI * 1.5) / (Math.PI * 2));
}

export const CHAPTERS = ["all", "nfl", "college"] as const;
export type Chapter = (typeof CHAPTERS)[number];
/** How far the page has moved from the opening to the NFL, and from the NFL to college (0–1 each). */
export type ChapterProgress = { nfl: number; college: number };

export function chapterOf(progress: ChapterProgress): Chapter {
  return progress.college > 0.5 ? "college" : progress.nfl > 0.5 ? "nfl" : "all";
}
/** White stripes mark a college ball; the professional one is plain. The opening shows them. */
export function stripesFor(chapter: Chapter): number {
  return chapter === "nfl" ? 0 : 1;
}

export type Rect = { left: number; top: number; width: number; height: number };
export type Layout = {
  /** The ball's centre and length, and the ring around it (see `OrbitRing`). */
  x: number;
  y: number;
  length: number;
  rx: number;
  ry: number;
  incline: number;
  drop: number;
  /** Cards shrink with the room they have. */
  cardScale: number;
};

/**
 * The ball and its ring fitted inside a slot of the stage. The ring is as wide
 * as the slot allows and leans so that a card at the back passes behind the
 * upper half of the ball, and one at the front passes just under it: the ball
 * hides cards, and cards rarely hide the ball.
 */
export function layoutIn(slot: Rect): Layout {
  const length = clamp(Math.min(slot.width * 0.44, slot.height * 0.64), 120, 420);
  const cardScale = clamp(Math.min(slot.width, slot.height * 1.4) / 700, 0.72, 1);
  const rx = clamp(slot.width / 2 - 60 * cardScale, length * 0.62, length * 2.1);
  const back = -0.2 * length;
  const front = 0.36 * length + 64 * cardScale;
  const drop = (front + back) / 2;
  const tilt = (front - back) / 2;
  const ry = tilt * 0.35;
  // The ring reaches further below the ball than the ball does above, so the
  // ball sits above the slot's middle by half the difference.
  const above = 0.45 * length;
  const below = front + ry + 62 * cardScale;
  return {
    x: slot.left + slot.width / 2,
    y: slot.top + slot.height / 2 - (below - above) / 2,
    length,
    rx,
    ry,
    incline: Math.asin(Math.min(0.95, tilt / rx)),
    drop,
    cardScale,
  };
}
export function mixLayout(a: Layout, b: Layout, t: number): Layout {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    length: lerp(a.length, b.length, t),
    rx: lerp(a.rx, b.rx, t),
    ry: lerp(a.ry, b.ry, t),
    incline: lerp(a.incline, b.incline, t),
    drop: lerp(a.drop, b.drop, t),
    cardScale: lerp(a.cardScale, b.cardScale, t),
  };
}

/**
 * Chapter progress from scroll position. Where the stage stays pinned beside
 * the page, the league panels arriving drive it; where it scrolls away with
 * the page (phones), its own passage does.
 */
export function scrollProgress(input: {
  pinned: boolean;
  /** The stage's box and each league panel's top edge, in viewport pixels. */
  stageTop: number;
  stageHeight: number;
  nflTop: number | null;
  collegeTop: number | null;
  scrollY: number;
}): ChapterProgress {
  const { stageTop, stageHeight: h, scrollY } = input;
  if (!input.pinned) {
    const gone = clamp(scrollY / (h * 0.8 || 1));
    return { nfl: smoothstep(0.1, 0.42, gone), college: smoothstep(0.5, 0.82, gone) };
  }
  // The opening hands over as soon as the page moves: by the time the NFL
  // panel is a third of the way up the stage, the ball has reached its side.
  const nflEnd = input.nflTop === null ? 0 : input.nflTop + scrollY - (stageTop + h * 0.3);
  return {
    nfl: input.nflTop === null ? 0 : clamp(scrollY / Math.max(1, nflEnd)),
    // College takes over as its panel climbs from the foot of the stage to its middle.
    college:
      input.collegeTop === null
        ? 0
        : clamp((stageTop + h * 0.8 - input.collegeTop) / (h * 0.4 || 1)),
  };
}
