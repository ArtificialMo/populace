/**
 * Convert CMU motion capture (ASF/AMC) into a looping gait table for the robot (walk style 5).
 *
 *   node scripts/dev/mocap-to-gait.ts --asf 35.asf --walk 35_01.amc --run 35_17.amc --out src/robot/mocapGait.data.ts
 *
 * Source: CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), subject 35.
 * "The motion capture data may be copied, modified, or redistributed without permission."
 *
 * Pipeline: parse skeleton + joint angles -> forward kinematics (world joint positions per frame)
 * -> heading frame (right, up, forward) -> one steady gait cycle starting at right heel strike,
 * made periodic -> retarget to the robot's proportions -> resample to N samples.
 * The robot's right side is +x (leg 0 / arm 0), matching the human's right.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

type V3 = [number, number, number];
type M3 = number[]; // row-major 3x3, column-vector convention (v' = M v)

const { values } = parseArgs({
  options: {
    asf: { type: "string" },
    walk: { type: "string" },
    run: { type: "string" },
    out: { type: "string", default: "src/robot/mocapGait.data.ts" },
    samples: { type: "string", default: "48" },
  },
});
if (!values.asf || !values.walk || !values.run) throw new Error("need --asf, --walk and --run");

// ---------- tiny linear algebra ----------
const deg = Math.PI / 180;
const mul = (a: M3, b: M3): M3 => {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k]! * b[k * 3 + j]!;
  return r;
};
const tr = (a: M3): M3 => [a[0]!, a[3]!, a[6]!, a[1]!, a[4]!, a[7]!, a[2]!, a[5]!, a[8]!];
const apply = (m: M3, v: V3): V3 => [
  m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2],
  m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2],
  m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2],
];
const rx = (a: number): M3 => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)];
const ry = (a: number): M3 => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const rz = (a: number): M3 => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
/** ASF/AMC Euler (static XYZ): R = Rz * Ry * Rx. */
const euler = (x: number, y: number, z: number): M3 => mul(rz(z * deg), mul(ry(y * deg), rx(x * deg)));
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => scale(a, 1 / (len(a) || 1));
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// ---------- ASF ----------
interface Bone {
  name: string;
  dir: V3;
  length: number;
  C: M3;
  Cinv: M3;
  dofs: string[];
  children: string[];
}
function parseAsf(text: string): { bones: Map<string, Bone>; unit: number } {
  const lines = text.split(/\r?\n/);
  let lengthScale = 1;
  const bones = new Map<string, Bone>();
  bones.set("root", { name: "root", dir: [0, 0, 0], length: 0, C: euler(0, 0, 0), Cinv: euler(0, 0, 0), dofs: [], children: [] });
  let section = "";
  let cur: Partial<Bone> & { axis?: V3 } = {};
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith(":")) {
      section = line.split(/\s+/)[0]!;
      continue;
    }
    const tok = line.split(/\s+/);
    if (section === ":units" && tok[0] === "length") lengthScale = Number(tok[1]);
    if (section === ":bonedata") {
      if (tok[0] === "begin") cur = {};
      else if (tok[0] === "name") cur.name = tok[1];
      else if (tok[0] === "direction") cur.dir = [Number(tok[1]), Number(tok[2]), Number(tok[3])];
      else if (tok[0] === "length") cur.length = Number(tok[1]);
      else if (tok[0] === "axis") cur.axis = [Number(tok[1]), Number(tok[2]), Number(tok[3])];
      else if (tok[0] === "dof") cur.dofs = tok.slice(1);
      else if (tok[0] === "end") {
        const C = euler(...(cur.axis ?? [0, 0, 0]));
        bones.set(cur.name!, { name: cur.name!, dir: cur.dir!, length: cur.length!, C, Cinv: tr(C), dofs: cur.dofs ?? [], children: [] });
      }
    }
    if (section === ":hierarchy" && tok[0] !== "begin" && tok[0] !== "end") {
      const parent = bones.get(tok[0]!);
      if (parent) parent.children.push(...tok.slice(1));
    }
  }
  // Lengths (and root positions) to metres: (1 / length scale) inches -> metres.
  return { bones, unit: (1 / lengthScale) * 0.0254 };
}

// ---------- AMC + forward kinematics ----------
type Frame = Map<string, number[]>;
function parseAmc(text: string): Frame[] {
  const frames: Frame[] = [];
  let f: Frame | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(":")) continue;
    if (/^\d+$/.test(line)) {
      f = new Map();
      frames.push(f);
      continue;
    }
    const tok = line.split(/\s+/);
    f?.set(tok[0]!, tok.slice(1).map(Number));
  }
  return frames;
}

function fk(bones: Map<string, Bone>, unit: number, frame: Frame): Map<string, V3> {
  const pos = new Map<string, V3>();
  const r = frame.get("root")!;
  const rootM = euler(r[3]!, r[4]!, r[5]!);
  pos.set("root", [r[0]! * unit, r[1]! * unit, r[2]! * unit]);
  const visit = (name: string, parentM: M3, parentEnd: V3) => {
    const b = bones.get(name)!;
    const vals = frame.get(name) ?? [];
    const e = [0, 0, 0];
    b.dofs.forEach((d, i) => (e["xyz".indexOf(d[1]!)] = vals[i] ?? 0));
    const M = mul(parentM, mul(b.C, mul(euler(e[0]!, e[1]!, e[2]!), b.Cinv)));
    const end = add(parentEnd, scale(apply(M, b.dir), b.length * unit));
    pos.set(name, end);
    for (const c of b.children) visit(c, M, end);
  };
  for (const c of bones.get("root")!.children) visit(c, rootM, pos.get("root")!);
  return pos;
}

// ---------- gait cycle extraction + retargeting ----------
const RIG = { thigh: 0.18, shin: 0.175, hipHalf: 0.085, ankleHeight: 0.055 };

interface Channels {
  [k: string]: number[];
}

function extract(asf: { bones: Map<string, Bone>; unit: number }, amcPath: string, label: string) {
  const frames = parseAmc(readFileSync(amcPath, "utf8")).map((f) => fk(asf.bones, asf.unit, f));
  const n = frames.length;
  const hipMid = (p: Map<string, V3>) => scale(add(p.get("lhipjoint")!, p.get("rhipjoint")!), 0.5);
  // Heading: overall travel direction (horizontal), CMU is Y-up.
  const travel = sub(hipMid(frames[n - 1]!), hipMid(frames[0]!));
  const up: V3 = [0, 1, 0];
  const fwd = norm([travel[0], 0, travel[2]]);
  const right = cross(fwd, up); // right-handed source: right = forward x up
  const toRobot = (v: V3): V3 => [dot(v, right), dot(v, up), dot(v, fwd)];
  const P = frames.map((f) => {
    const o = new Map<string, V3>();
    for (const [k, v] of f) o.set(k, toRobot(v));
    return o;
  });

  // Right heel strikes ~ right ankle furthest forward relative to the pelvis.
  const rel = P.map((p) => p.get("rtibia")![2] - hipMid(p)[2]);
  const peaks: number[] = [];
  for (let i = 5; i < n - 5; i++) {
    if (rel[i]! >= Math.max(...rel.slice(i - 5, i + 6)) && rel[i]! > 0) {
      if (!peaks.length || i - peaks[peaks.length - 1]! > 20) peaks.push(i);
    }
  }
  if (peaks.length < 2) throw new Error(`${label}: could not find two right heel strikes`);
  // Steadiest cycle: the middle one.
  const k = Math.max(0, Math.floor((peaks.length - 2) / 2));
  const i0 = peaks[k]!;
  const i1 = peaks[k + 1]!;
  const frameCount = i1 - i0;
  const hz = 120;
  const cycleTime = frameCount / hz;
  const p0 = hipMid(P[i0]!);
  const p1 = hipMid(P[i1]!);
  const stride = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);

  // Human dimensions (from this skeleton).
  const bl = (name: string) => asf.bones.get(name)!.length * asf.unit;
  const humanLeg = bl("rfemur") + bl("rtibia");
  const legScale = (RIG.thigh + RIG.shin) / humanLeg;
  const hipHalfHuman = len(sub(P[i0]!.get("rhipjoint")!, P[i0]!.get("lhipjoint")!)) / 2;
  const widthScale = RIG.hipHalf / hipHalfHuman;

  // Raw channels per frame of the cycle (robot coordinates: x right, y up, z forward).
  const raw: Channels = {};
  const push = (k2: string, v: number) => (raw[k2] ??= []).push(v);
  for (let i = i0; i <= i1; i++) {
    const p = P[i]!;
    const t = (i - i0) / frameCount;
    // Constant-velocity reference point (what the robot root does).
    const ref = add(p0, scale(sub(p1, p0), t));
    const hm = hipMid(p);
    push("pelvisDY", hm[1]);
    push("pelvisX", (hm[0] - ref[0]) * widthScale);
    const lat = sub(p.get("rhipjoint")!, p.get("lhipjoint")!);
    push("pelvisYaw", Math.atan2(-lat[2], lat[0]));
    push("pelvisRoll", Math.atan2(lat[1], Math.hypot(lat[0], lat[2])));
    // Thorax: shoulder line (clavicle ends) and spine vector.
    const sl = sub(p.get("rclavicle")!, p.get("lclavicle")!);
    const thYaw = Math.atan2(-sl[2], sl[0]);
    const thRoll = Math.atan2(sl[1], Math.hypot(sl[0], sl[2]));
    const sp = sub(p.get("thorax")!, hm);
    push("thoraxYaw", thYaw);
    push("thoraxRoll", thRoll);
    push("spinePitch", Math.atan2(sp[2], sp[1]));
    // Thorax frame for the arms.
    const tRight = norm(sl);
    const tUp = norm(sub(sp, scale(tRight, dot(sp, tRight))));
    const tFwd = cross(tRight, tUp); // robot frame is left-handed (x right, y up, z forward): z = x * y with the standard formula
    for (const [side, s] of [
      ["r", 1],
      ["l", -1],
    ] as const) {
      // Legs: ankle relative to the reference, foot vector ankle -> ball.
      const ankle = p.get(`${side}tibia`)!;
      const ball = p.get(`${side}foot`)!;
      const hip = p.get(`${side}hipjoint`)!;
      const fv = sub(ball, ankle);
      push(`${side}AnkleZ`, (ankle[2] - ref[2]) * legScale);
      push(`${side}AnkleY`, ankle[1]);
      push(`${side}AnkleX`, ankle[0] - hip[0]);
      push(`${side}FootPitch`, Math.atan2(-fv[1], fv[2]));
      push(`${side}FootYaw`, Math.atan2(s * fv[0], fv[2]));
      // Arms in the thorax frame.
      const sh = p.get(`${side}clavicle`)!;
      const el = p.get(`${side}humerus`)!;
      const wr = p.get(`${side}radius`)!;
      const ua = norm(sub(el, sh));
      const fa = norm(sub(wr, el));
      const ax = dot(ua, tRight);
      const ay = dot(ua, tUp);
      const az = dot(ua, tFwd);
      push(`${side}ArmPitch`, Math.atan2(-az, -ay));
      push(`${side}ArmRoll`, Math.asin(Math.max(-1, Math.min(1, ax))));
      push(`${side}Elbow`, Math.acos(Math.max(-1, Math.min(1, dot(ua, fa)))));
    }
  }

  // Make every channel periodic: remove the linear drift between the first and last frame.
  for (const k2 of Object.keys(raw)) {
    const c = raw[k2]!;
    const d = c[c.length - 1]! - c[0]!;
    for (let i = 0; i < c.length; i++) c[i] = c[i]! - (d * i) / (c.length - 1);
    c.pop(); // last == first now
  }

  // Ground/rest references.
  const minOf = (c: number[]) => Math.min(...c);
  const meanOf = (c: number[]) => c.reduce((a, b) => a + b, 0) / c.length;
  const groundR = minOf(raw.rAnkleY!);
  const groundL = minOf(raw.lAnkleY!);
  // Foot pitch at rest = while the ankle is lowest (flat stance).
  const restPitch = (side: "r" | "l", ground: number) => {
    const y = raw[`${side}AnkleY`]!;
    const pp = raw[`${side}FootPitch`]!;
    const flat = pp.filter((_, i) => y[i]! < ground + 0.005);
    return meanOf(flat.length ? flat : pp);
  };
  const restR = restPitch("r", groundR);
  const restL = restPitch("l", groundL);
  const meanHipAboveAnkle = meanOf(raw.pelvisDY!) - (groundR + groundL) / 2;
  const robotPelvisMean = meanHipAboveAnkle * legScale + RIG.ankleHeight + 0.02; // pelvis node is 2 cm above the hips
  const meanPelvisY = meanOf(raw.pelvisDY!);

  const N = Number(values.samples);
  const sample = (c: number[], s: number) => {
    // Periodic linear resample (the source is 120 Hz, much denser than N).
    const x = s * c.length;
    const i = Math.floor(x) % c.length;
    const f = x - Math.floor(x);
    return c[i]! * (1 - f) + c[(i + 1) % c.length]! * f;
  };
  const out: Record<string, number[]> = {};
  const put = (k2: string, fn: (s: number) => number) => (out[k2] = Array.from({ length: N }, (_, i) => +fn(i / N).toFixed(4)));
  put("pelvisY", (s) => robotPelvisMean + (sample(raw.pelvisDY!, s) - meanPelvisY) * legScale);
  put("pelvisX", (s) => sample(raw.pelvisX!, s));
  put("pelvisYaw", (s) => sample(raw.pelvisYaw!, s));
  put("pelvisRoll", (s) => sample(raw.pelvisRoll!, s));
  put("thoraxYaw", (s) => sample(raw.thoraxYaw!, s));
  put("thoraxRoll", (s) => sample(raw.thoraxRoll!, s));
  put("spinePitch", (s) => sample(raw.spinePitch!, s));
  for (const [side, ground, rest] of [
    ["r", groundR, restR],
    ["l", groundL, restL],
  ] as const) {
    put(`${side}AnkleZ`, (s) => sample(raw[`${side}AnkleZ`]!, s));
    put(`${side}AnkleY`, (s) => RIG.ankleHeight + (sample(raw[`${side}AnkleY`]!, s) - ground) * legScale);
    put(`${side}AnkleX`, (s) => (sample(raw[`${side}AnkleX`]!, s) - meanOf(raw[`${side}AnkleX`]!)) * legScale);
    put(`${side}FootPitch`, (s) => sample(raw[`${side}FootPitch`]!, s) - rest);
    put(`${side}FootYaw`, (s) => sample(raw[`${side}FootYaw`]!, s));
    put(`${side}ArmPitch`, (s) => sample(raw[`${side}ArmPitch`]!, s));
    put(`${side}ArmRoll`, (s) => sample(raw[`${side}ArmRoll`]!, s));
    put(`${side}Elbow`, (s) => sample(raw[`${side}Elbow`]!, s));
  }

  const range = (c: number[]) => `${minOf(c).toFixed(3)}..${Math.max(...c).toFixed(3)}`;
  console.log(
    `${label}: frames ${i0}-${i1} (${cycleTime.toFixed(3)} s/cycle), human stride ${stride.toFixed(3)} m, speed ${(stride / cycleTime).toFixed(2)} m/s, ` +
      `human leg ${humanLeg.toFixed(3)} m, legScale ${legScale.toFixed(3)}, widthScale ${widthScale.toFixed(3)}`,
  );
  for (const key of ["pelvisY", "pelvisX", "pelvisYaw", "pelvisRoll", "thoraxYaw", "thoraxRoll", "spinePitch", "rAnkleZ", "rAnkleY", "rFootPitch", "rArmPitch", "rArmRoll", "rElbow"]) {
    console.log(`  ${key.padEnd(11)} ${range(out[key]!)}`);
  }
  return { stride: +(stride * legScale).toFixed(4), humanSpeed: +(stride / cycleTime).toFixed(3), channels: out };
}

const asf = parseAsf(readFileSync(values.asf, "utf8"));
const walk = extract(asf, values.walk, "walk");
const run = extract(asf, values.run, "run");
const body = `// GENERATED by scripts/dev/mocap-to-gait.ts. Do not edit by hand.
// Source: CMU Graphics Lab Motion Capture Database, mocap.cs.cmu.edu (subject 35: trials 01 walk, 17 jog).
// One gait cycle per clip, starting at right heel strike, retargeted to the robot's proportions.
// Robot units (metres, radians); x right, y up, z forward. r = right side (+x), l = left side.
export const mocapGait = ${JSON.stringify({ samples: Number(values.samples), walk, run })} as const;
`;
writeFileSync(values.out!, body);
console.log(`wrote ${values.out} (${(body.length / 1024).toFixed(1)} KB)`);
