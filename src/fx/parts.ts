/**
 * 연출 부품 표. 부품 하나 = 편집기에 보일 이름·칸(fields) + 무대에서 하는 일(run).
 * 편집기 화면은 fields 만 보고 입력칸을 만들므로, 새 부품은 이 표에 항목 하나만 넣으면 편집기에도 나온다.
 *
 * 맞는 쪽의 반응(명중·회피·분신…)은 부품이 아니다. 전투 결과가 정하고 reactions.ts 가 보여 준다.
 * 부품은 "타격 판정" 시점(ctx.impact)만 알려 준다.
 */
import { drawSprite, SPRITE_IDS, SPRITES, isSprite, type SpriteId } from './sprites';
import { Actor, EASES, FIG, H, Stage, W, type CutStyle } from './stage';
import { decodePath, pathAt, type MotionPath } from './path';
import { isSeq, type Field, type FxItem, type FxStep, type ParamValue } from './types';

export interface FxCtx {
  stage: Stage;
  atk: Actor;
  def: Actor;
  /** 대사의 {weapon} 자리에 들어갈 무기 이름 */
  weapon: string;
  /** 맞는 쪽의 반응을 재생한다. 몇 번을 불러도 한 번만 재생된다 */
  impact: () => Promise<void>;
  /** 명중했을 때 맞는 쪽에 터질 이펙트. 공격 부품이 무기에 맞게 정하고, '타격 판정' 부품으로 바꿀 수 있다 */
  hitFx: SpriteId;
  /** 연타의 한 타(베기 한 번)가 닿는 순간 알린다. 명중이면 체력바가 그 타의 몫만큼 깎이고 숫자가 뜬다(마지막 타 포함). 연타가 아니면 아무 일도 없다 */
  stroke: () => void;
  /** 맞는 쪽이 이번 공격에 맞는가(명중이고 피해가 있음). 빗나가면 타마다의 피격 이펙트를 보이지 않는다 */
  hits?: () => boolean;
  /** 연타인가(맞는 타가 2 이상). 연타일 때만 탄마다 피격 이펙트를 보인다 */
  multi?: () => boolean;
  cutinArt?: HTMLImageElement | null;
  /** 그래프 편집기용: 이 공격의 번호. 있으면 부품마다 시작 자리를 적어 둔다 */
  poseStrike?: number;
}

/** 이 연출에서 맞는 타(베기)가 모두 몇 번인지. 2 이상이면 체력바를 타마다 나눠 깎는다 */
export function strokeCount(steps: readonly FxItem[]): number {
  let n = 0;
  for (const step of steps) {
    if (isSeq(step)) {
      n += strokeCount(step.steps);
      continue;
    }
    if (step.part === 'stroke') {
      n += 1;
      continue;
    }
    if (step.part !== 'slash') continue;
    const p = withDefaults(step);
    n += str(p, 'style') === 'finish' ? 1 : Math.max(1, Math.floor(num(p, 'count')));
  }
  return n;
}

type Params = Record<string, ParamValue>;

/** 편집기의 부품 고르기 묶음. 적은 순서대로 보인다 */
export type PartGroup = '대사·컷인' | '화면 효과' | '카메라' | '대기' | '이동' | '모습 변화' | '사격' | '근접' | '타격·이펙트' | '특수';
export const PART_GROUPS: PartGroup[] = ['대사·컷인', '화면 효과', '카메라', '대기', '이동', '모습 변화', '사격', '근접', '타격·이펙트', '특수'];

export interface PartDef {
  label: string;
  /** 편집기에서 이 부품을 알아보게 하는 색 */
  tint: string;
  group: PartGroup;
  desc: string;
  fields: Field[];
  run: (c: FxCtx, p: Params) => Promise<void>;
}

const num = (p: Params, k: string) => Number(p[k]);
const str = (p: Params, k: string) => String(p[k]);
const bool = (p: Params, k: string) => p[k] === true;
const fill = (text: string, c: FxCtx) => text.replaceAll('{weapon}', c.weapon).replaceAll('{name}', c.atk.setup.name);

const EASE_OPTIONS: [string, string][] = [
  ['out', '빠르게 시작'],
  ['in', '빠르게 끝'],
  ['inOut', '부드럽게'],
  ['linear', '일정하게'],
];

const ms = (def: number, label = '시간(ms)'): Field => ({ key: 'ms', label, type: 'number', default: def, min: 0, max: 5000, step: 50 });
const color = (def: string, label = '색'): Field => ({ key: 'color', label, type: 'color', default: def });
const cameraField: Field = {
  key: 'camera',
  label: '카메라',
  type: 'select',
  default: 'cut',
  options: [
    ['cut', '화면 밖으로 나가면 전환'],
    ['follow', '탄을 따라 이동'],
    ['stay', '그대로'],
  ],
};

/**
 * 공격이 날아가는 동안의 카메라. 탄의 앞머리 위치(lead, 0~1)를 받아 움직인다.
 * cut: 탄이 화면 밖으로 나가는 순간 맞는 쪽으로 전환, follow: 탄을 따라가다 맞는 쪽에서 멈춤.
 */
function cameraFor(c: FxCtx, mode: string) {
  const { stage, def } = c;
  const from = stage.camX;
  const to = stage.shotOf(def);
  let cut = false;
  return (x: number) => {
    if (mode === 'follow') {
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      stage.camX = Math.min(hi, Math.max(lo, x));
    } else if (mode === 'cut' && !cut && !stage.sees(def) && Math.abs(x - stage.camX) > W / 2) {
      cut = true;
      stage.camX = to;
    }
  };
}


const pathField: Field = { key: 'path', label: '그래프 궤적', type: 'path', default: '' };

/** 그래프 궤적이 있으면 그것을 읽는다 */
const customPath = (p: Params): MotionPath | null => decodePath(p.path);

/**
 * 부품이 시작될 때의 자리. 그래프 편집기가 돌진·뛰어들기·화면 밖으로·복귀의 기본 움직임을 실제 거리로 그릴 때 쓴다.
 * 공격(strike)마다 부품 번호(펼친 순서)로 적어 둔다.
 */
export interface StepPose {
  ax: number;
  ay: number;
  hx: number;
  hy: number;
  dx: number;
  dy: number;
  camX: number;
}
const poseLog = new Map<string, StepPose>();
export const poseKey = (strike: number, i: number) => strike + ':' + i;
export function stepPose(strike: number, i: number): StepPose | null {
  return poseLog.get(poseKey(strike, i)) ?? null;
}
export function clearStepPoses() {
  poseLog.clear();
}

/** 이 부품들은 그래프 궤적을 실제 이동 거리에 대한 비율로 저장한다(1 = 기본 이동 거리) */
export const REL_PATH_PARTS = new Set(['dash', 'enter', 'exit', 'back']);

type Pose = StepPose & { dir: number };
const poseOf = (c: FxCtx): Pose => ({ ax: c.atk.x, ay: c.atk.y, hx: c.atk.homeX, hy: c.atk.homeY, dx: c.def.x, dy: c.def.y, camX: c.stage.camX, dir: c.atk.dir });

/** 부품의 기본 이동이 끝나는 자리(시작점에서의 차이, 앞으로·위로) */
export function relEnd(part: string, p: Params, b: Pose): { x: number; y: number } {
  const n = (k: string, fb: number) => (typeof p[k] === 'number' ? (p[k] as number) : fb);
  switch (part) {
    case 'dash': {
      const stopX = b.dx - b.dir * FIG * 0.6;
      const d = n('dist', 0.8);
      return { x: (stopX - b.ax) * d * b.dir, y: -(b.dy - b.ay) * d };
    }
    case 'enter': {
      const x0 = b.camX - b.dir * (W / 2 + FIG * 0.5);
      const stopX = b.dx - b.dir * FIG * 0.6;
      const x1 = x0 + (stopX - x0) * n('dist', 1);
      return { x: (x1 - x0) * b.dir, y: 0 };
    }
    case 'exit': {
      const way = typeof p.way === 'string' ? p.way : 'forward';
      const edge = W / 2 + FIG;
      const x = way === 'up' ? b.ax : b.camX + (way === 'forward' ? b.dir : -b.dir) * edge;
      const y = way === 'up' ? -FIG : b.ay;
      return { x: (x - b.ax) * b.dir, y: -(y - b.ay) };
    }
    case 'back':
      return { x: (b.hx - b.ax) * b.dir, y: -(b.hy - b.ay) };
  }
  return { x: 1, y: 0 };
}

/** 비율 1 에 해당하는 거리 */
export function relLen(part: string, p: Params, b: Pose): number {
  const e = relEnd(part, p, b);
  return Math.hypot(e.x, e.y) || 1;
}

/** 기본 움직임을 시간 k 에서(시작점에서의 차이, 앞으로·위로, 비율 단위). 그래프 편집기의 기본 궤적 */
export function relDefaultAt(part: string, p: Params, pose: StepPose | null, dir: number, k: number): { x: number; y: number } {
  const b: Pose = { ...(pose ?? { ax: 0, ay: 0, hx: 0, hy: 0, dx: dir * 190, dy: 0, camX: 0 }), dir };
  const n = (key: string, fb: number) => (typeof p[key] === 'number' ? (p[key] as number) : fb);
  const easeName = (fb: string) => EASES[String(p.ease ?? fb)] ?? EASES.linear;
  const L = relLen(part, p, b);
  if (part === 'enter') {
    const e = relEnd(part, p, b);
    return { x: (e.x / L) * EASES.out(k), y: (n('height', 50) * 4 * k * (1 - k)) / L };
  }
  const e = relEnd(part, p, b);
  const f = part === 'back' ? EASES.out(k) : easeName(part === 'dash' ? 'in' : 'in')(k);
  return { x: (e.x / L) * f, y: (e.y / L) * f };
}

/** 비율로 저장된 그래프 궤적을 실제 거리에 맞춰 따라간다 */
function followRel(c: FxCtx, part: string, p: Params, path: MotionPath, ms: number) {
  const L = relLen(part, p, poseOf(c));
  return followPath(c, c.atk, path, ms, (q) => ({ x: q.x * L * c.atk.dir, y: -q.y * L }));
}

/**
 * 시작점에서 그래프 궤적을 따라 움직인다. 궤적의 x 는 앞으로(+), y 는 위로(+).
 * end 가 있으면 시작점에서 끝점까지의 움직임에 궤적을 비율로 맞춘다(끝점이 궤적의 마지막 점).
 */
async function followPath(c: FxCtx, a: Actor, path: MotionPath, ms: number, map?: (q: { x: number; y: number }) => { x: number; y: number }) {
  const x0 = a.x;
  const y0 = a.y;
  await c.stage.tween(ms, (k) => {
    const q = pathAt(path, k);
    const m = map ? map(q) : { x: q.x * a.dir, y: -q.y };
    a.x = x0 + m.x;
    a.y = y0 + m.y;
  });
}

/** 연타 중 한 발이 닿았을 때의 피격 이펙트(명중일 때만). 살짝 흔들린다 */
function hitMark(c: FxCtx, fx: SpriteId) {
  if (!c.hits?.() || c.stage.fastForward) return;
  void c.stage.sprite(fx, c.def.x, c.def.cy, { w: 72 });
  c.stage.shake(2, 100);
}


/** 컷인 상반신 그림: public/cutins/<유닛 id>.png 가 빌드에 들어 있을 때만 불러온다(없으면 요청하지 않아 404 가 나지 않는다) */
// public 폴더는 import.meta.glob 으로 찾을 수 없어서, vite.config.ts 의 플러그인이 있는 파일 이름 목록을 넣어 준다
const CUTIN_ART = new Set<string>(typeof __CUTIN_ART__ === 'undefined' ? [] : __CUTIN_ART__);
const CUTIN_BASE = (import.meta.env && import.meta.env.BASE_URL) || '/';
const cutinImages = new Map<string, HTMLImageElement>();
export function cutinArtFor(unitId: string | undefined): HTMLImageElement | null {
  if (!unitId) return null;
  if (!CUTIN_ART.has(unitId)) return null;
  let img = cutinImages.get(unitId);
  if (!img) {
    img = new Image();
    img.src = CUTIN_BASE + 'cutins/' + unitId + '.png';
    cutinImages.set(unitId, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

const impactField: Field = { key: 'impact', label: '여기서 타격 판정', type: 'bool', default: true, hint: '끄면 이 부품 뒤의 "타격 판정"이나 연출 끝에서 맞는다' };

/** 이펙트 표(sprites.ts)에서 만든 선택지. 표에 한 줄 넣으면 여기에도 나온다 */
const SPRITE_OPTIONS: [string, string][] = SPRITE_IDS.map((id) => [id, SPRITES[id].label]);

/** 발사체 종류: 날아가는 그림, 맞았을 때 이펙트, 총구 섬광 여부, 휘어 날아가는 높이 */
const PROJECTILES = {
  bullet: { label: '실탄', sprite: 'tracer', hit: 'hit_spark', muzzle: true, arc: 0 },
  bolt: { label: '빔 탄', sprite: 'bolt', hit: 'hit_energy', muzzle: true, arc: 0 },
  missile: { label: '미사일', sprite: 'missile', hit: 'explosion_s', muzzle: false, arc: 46 },
} satisfies Record<string, { label: string; sprite: SpriteId; hit: SpriteId; muzzle: boolean; arc: number }>;
type ProjectileKind = keyof typeof PROJECTILES;
const isProjectile = (k: string): k is ProjectileKind => k in PROJECTILES;

/** 미사일 꼬리 연기가 남는 간격(ms) */
const TRAIL_GAP = 70;

type Cam = (x: number) => void;
type ProjKind = (typeof PROJECTILES)[ProjectileKind];

/** 바로 앞에서 쏜 탄이 닿는(빔이 다 뻗는) 약속. "닿을 때까지" 부품이 기다린다 */
let flightEnd: Promise<void> = Promise.resolve();

/** 탄 한 발: 총구 섬광(미사일은 연기)과 날아가는 탄. 탄이 닿으면 끝나는 약속을 돌려준다 */
function fireShot(c: FxCtx, kind: ProjKind, i: number, dur: number, cam: Cam, lead = i === 0): Promise<void> {
  const { atk, def, stage } = c;
  const sx = atk.fireX;
  const sy = atk.fireY;
  const ty = def.cy + (Math.random() - 0.5) * 16;
  // 미사일은 위아래로 번갈아 휘어 날아간다
  const bend = kind.arc * (0.3 + Math.random() * 0.7) * (i % 2 ? -0.6 : 1);
  const at = (k: number) => ({ x: sx + (def.x - sx) * k, y: sy + (ty - sy) * k - bend * Math.sin(Math.PI * k) });
  if (kind.muzzle) void stage.sprite('muzzle', sx, sy, { flip: atk.dir < 0 });
  else void stage.sprite('smoke', sx, sy, { w: 46, alpha: 0.8 });
  const last = stage.effect(dur, (g, k) => {
    const a = at(k);
    const b = at(Math.min(1, k + 0.02));
    const back = at(Math.max(0, k - 0.02));
    const rot = Math.atan2(b.y - back.y, b.x - back.x);
    if (lead) cam(a.x);
    drawSprite(g, kind.sprite, k * dur, a.x, a.y, { rot });
  });
  if (!kind.muzzle) {
    void (async () => {
      for (let t = TRAIL_GAP; t < dur; t += TRAIL_GAP) {
        await stage.wait(TRAIL_GAP);
        const a = at(t / dur);
        void stage.sprite('smoke', a.x, a.y, { w: 30, alpha: 0.6 });
      }
    })();
  }
  return last;
}

/** 빔을 쏘기 시작한다(기다리지 않는다) */
function startBeam(c: FxCtx, scale: number, total: number, cam: Cam) {
  const { atk, def, stage } = c;
  const sx = atk.fireX;
  const sy = atk.fireY;
  const tile = SPRITES.beam_body.size * scale;
  flightEnd = stage.effect(total, (g, k) => {
    const t = k * total;
    const reach = Math.min(1, k / 0.3);
    const ex = sx + (def.x - sx) * reach;
    const ey = sy + (def.cy - sy) * reach;
    cam(ex);
    // 끝날 때는 가늘어지며 사라진다
    const thin = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
    const len = Math.hypot(ex - sx, ey - sy);
    const th = tile * 0.75 * thin;
    g.translate(sx, sy);
    g.rotate(Math.atan2(ey - sy, ex - sx));
    g.save();
    g.beginPath();
    g.rect(0, -th, len, th * 2);
    g.clip();
    for (let x = 0; x < len; x += tile) drawSprite(g, 'beam_body', t, x + tile / 2, 0, { w: tile + 1, h: th });
    g.restore();
    drawSprite(g, 'beam_start', t, 0, 0, { w: SPRITES.beam_start.size * scale * (0.5 + 0.5 * thin) });
    drawSprite(g, 'beam_end', t, len, 0, { w: SPRITES.beam_end.size * scale * thin });
  });
}

/** 베기 궤적 하나(i 번째: 한 번은 내려 베고 다음은 올려 벤다) */
/** 마지막으로 끝난(끝날 예정인) 번쩍임의 반올림 전 끝 시각. 이어지는 번쩍임 한 번이 박자를 맞추는 데 쓴다 */
let glowChain: { stage: unknown; end: number } | null = null;

function slashStroke(c: FxCtx, i: number) {
  const { atk, def, stage } = c;
  c.hitFx = 'hit_spark';
  const rot = (i % 2 ? 0.35 : -0.25) + (Math.random() - 0.5) * 0.35;
  void stage.sprite('slash', def.x, def.cy, { rot, flip: (i % 2 === 1) !== atk.dir < 0 });
  c.stroke();
}

/** 마무리 일섬 궤적 */
function finishStroke(c: FxCtx) {
  const { atk, def, stage } = c;
  c.hitFx = 'explosion_m';
  const x = def.x - stage.camX + W / 2;
  void stage.sprite('slash_finish', x, def.cy, { screen: true, rot: -0.18 * atk.dir });
  c.stroke();
}

export const PARTS = {
  line: {
    label: '대사',
    tint: '#e0b84a',
    group: '대사·컷인',
    desc: '공격하는 쪽이 대사를 말한다. {weapon} 은 무기 이름, {name} 은 공격하는 유닛 이름으로 바뀐다.',
    fields: [{ key: 'text', label: '대사', type: 'text', default: '{weapon}!' }, ms(900, '보여 주는 시간(ms)')],
    run: async (c, p) => {
      c.stage.say(c.atk.side, fill(str(p, 'text'), c));
      await c.stage.wait(num(p, 'ms'));
    },
  },
  cutin: {
    label: '컷인',
    tint: '#ff5240',
    group: '대사·컷인',
    desc: '캐릭터 상반신을 담은 띠가 화면을 가로지른다. 필살기 앞에 쓴다. 상반신 그림은 public/cutins/<유닛 id>.png 에 넣으면 나오고, 없으면 빈 틀이 보인다. 작은 글씨의 {weapon} 은 무기 이름, {name} 은 유닛 이름으로 바뀐다.',
    fields: [
      { key: 'text', label: '작은 글씨', type: 'text', default: '{weapon}' },
      color('#ff5240', '틀 색'),
      ms(1000),
      pathField,
    ],
    run: async (c, p) => {
      const text = fill(str(p, 'text'), c);
      const col = str(p, 'color');
      const a = c.atk;
      const total = num(p, 'ms');
      const path = customPath(p);
      cutinArtFor(a.setup.unitId); // 미리 불러오기 시작
      await c.stage.effect(total, (g, k) => {
        // 그림은 늦게 다 불러와질 수 있어 장마다 다시 확인한다(다 불러와지면 그때부터 보인다)
        const art = cutinArtFor(a.setup.unitId);
        // 들어옴(0~.2) → 머묾 → 나감(.85~1)
        let sx: number;
        let sy = 0;
        if (path) {
          const q = pathAt(path, k);
          sx = q.x;
          sy = -q.y;
        } else {
          const inK = Math.min(1, k / 0.2);
          const outK = Math.max(0, (k - 0.85) / 0.15);
          sx = (1 - EASES.out(inK)) * W * a.dir * -1 + EASES.in(outK) * W * a.dir;
        }
        g.translate(sx, sy);
        // 상반신 칸: 공격하는 쪽 가장자리 가까이에 세운 비스듬한 틀
        const pw = 104;
        const ph = 124;
        const cx = a.side === 'L' ? 96 : W - 96;
        const cy = 132;
        const slant = 10;
        const frame = () => {
          g.beginPath();
          g.moveTo(cx - pw / 2 + slant, cy - ph / 2);
          g.lineTo(cx + pw / 2 + slant, cy - ph / 2);
          g.lineTo(cx + pw / 2 - slant, cy + ph / 2);
          g.lineTo(cx - pw / 2 - slant, cy + ph / 2);
          g.closePath();
        };
        g.save();
        frame();
        g.fillStyle = 'rgba(8,10,20,0.78)';
        g.fill();
        g.clip();
        if (art) {
          const sc = Math.max((pw + slant * 2) / art.naturalWidth, ph / art.naturalHeight);
          const flip = (a.setup.facing === 'right' ? 1 : -1) * a.dir;
          g.translate(cx, cy - ph / 2);
          g.scale(flip, 1);
          g.drawImage(art, (-art.naturalWidth * sc) / 2, 0, art.naturalWidth * sc, art.naturalHeight * sc);
        } else {
          // 그림이 아직 없으면 옅은 사람 윤곽만
          g.fillStyle = 'rgba(255,255,255,0.16)';
          g.beginPath();
          g.arc(cx, cy - 22, 20, 0, Math.PI * 2);
          g.fill();
          g.beginPath();
          g.moveTo(cx - 40, cy + ph / 2);
          g.quadraticCurveTo(cx - 36, cy + 6, cx, cy + 4);
          g.quadraticCurveTo(cx + 36, cy + 6, cx + 40, cy + ph / 2);
          g.closePath();
          g.fill();
          g.fillStyle = 'rgba(255,255,255,0.75)';
          g.font = 'bold 12px sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(a.setup.name, cx, cy + 36);
        }
        g.restore();
        frame();
        g.globalAlpha = 1;
        g.lineWidth = 6;
        g.strokeStyle = 'rgba(255,255,255,0.9)';
        g.stroke();
        g.lineWidth = 3;
        g.strokeStyle = col;
        g.stroke();
        // 작은 글씨(무기 이름)
        if (text) {
          g.globalAlpha = 1;
          g.font = 'bold 22px sans-serif';
          g.textAlign = a.side === 'L' ? 'right' : 'left';
          g.textBaseline = 'middle';
          const tx = a.side === 'L' ? W - 24 : 24;
          g.lineWidth = 5;
          g.strokeStyle = 'rgba(0,0,0,0.8)';
          g.strokeText(text, tx, 136);
          g.fillStyle = '#fff';
          g.fillText(text, tx, 136);
        }
      }, true);
    },
  },
  glowPulse: {
    label: '번쩍임 한 번',
    tint: '#fff07a',
    group: '모습 변화',
    desc: '자기 그림이 하얗게 한 번 번쩍인다. 바로 앞에 "번쩍임"이나 "번쩍임 한 번"이 이어져 있으면 그 박자를 이어서 세므로, 여러 번 나눠도 원래 여러 번 번쩍임과 박자가 같다.',
    fields: [ms(200, '한 번 번쩍이는 시간(ms)'), { key: 'more', label: '바로 뒤에 번쩍임이 이어짐', type: 'bool', default: false }],
    run: async (c, p) => {
      const a = c.atk;
      const st = c.stage;
      const ms1 = num(p, 'ms');
      // 앞 번쩍임이 끝나는 순간(반올림 전)에서 이어서 센다
      const chained = glowChain && glowChain.stage === st && st.now >= glowChain.end && st.now - glowChain.end < 50;
      const begin = chained ? glowChain!.end : st.now;
      const end = begin + ms1;
      glowChain = { stage: st, end };
      await st.tween(Math.max(0, end - st.now), () => {
        const k = ms1 > 0 ? Math.max(0, (st.now - begin) / ms1) : 1;
        // 뒤에 번쩍임이 이어지면, 끝나는 프레임(다음 부품이 시작되기 전)에도 이어서 그린다
        a.flash = k >= 1 && !bool(p, 'more') ? 0 : Math.abs(Math.sin(k * Math.PI));
      });
    },
  },
  wait: {
    label: '대기',
    tint: '#8d97b3',
    group: '대기',
    desc: '아무것도 하지 않고 기다린다.',
    fields: [ms(300)],
    run: (c, p) => c.stage.wait(num(p, 'ms')),
  },
  screenFlash: {
    label: '화면 섬광',
    tint: '#e8e8e8',
    group: '화면 효과',
    desc: '화면 전체가 번쩍인다.',
    fields: [color('#ffffff'), ms(250), { key: 'wait', label: '끝날 때까지 기다림', type: 'bool', default: false }],
    run: async (c, p) => {
      const col = str(p, 'color');
      const done = c.stage.effect(num(p, 'ms'), (g, k) => {
        g.globalAlpha = 1 - k;
        g.fillStyle = col;
        g.fillRect(-20, -20, W + 40, H + 40);
      }, true);
      if (bool(p, 'wait')) await done;
    },
  },
  shake: {
    label: '화면 흔들림',
    tint: '#c08a5a',
    group: '화면 효과',
    desc: '화면이 흔들린다. 기다리지 않고 바로 다음 부품으로 간다.',
    fields: [{ key: 'strength', label: '세기', type: 'number', default: 4, min: 1, max: 12, step: 1 }, ms(300)],
    run: async (c, p) => c.stage.shake(num(p, 'strength'), num(p, 'ms')),
  },
  scroll: {
    label: '배경 흐르기',
    tint: '#6ab0c9',
    group: '화면 효과',
    desc: '배경이 흘러 날아가거나 달리는 느낌을 준다. 속도 0 이면 멈춘다.',
    fields: [{ key: 'speed', label: '속도', type: 'number', default: 600, min: 0, max: 3000, step: 50, hint: '공격하는 쪽이 나아가는 방향으로 흐른다' }],
    run: async (c, p) => {
      c.stage.scrollSpeed = num(p, 'speed') * c.atk.dir;
    },
  },

  camera: {
    label: '화면 전환',
    tint: '#b48cff',
    group: '카메라',
    desc: '카메라를 맞는 쪽(또는 공격하는 쪽)으로 옮긴다. 컷은 즉시, 쓸기·섬광은 덮었다 걷고, 이동은 미끄러지듯 따라간다.',
    fields: [
      { key: 'to', label: '비출 쪽', type: 'select', default: 'def', options: [['def', '맞는 쪽'], ['atk', '공격하는 쪽']] },
      { key: 'style', label: '방식', type: 'select', default: 'wipe', options: [['cut', '컷'], ['wipe', '쓸기'], ['flash', '섬광'], ['pan', '카메라 이동']] },
      ms(300),
    ],
    run: async (c, p) => {
      const target = str(p, 'to') === 'atk' ? c.atk : c.def;
      await c.stage.cutTo(c.stage.shotOf(target), str(p, 'style') as CutStyle, num(p, 'ms'));
    },
  },

  dash: {
    label: '돌진',
    tint: '#4aa3ff',
    group: '이동',
    desc: '상대를 향해 달려든다. 거리 1 이면 상대 바로 앞까지.',
    fields: [
      { key: 'dist', label: '거리(0~1)', type: 'number', default: 0.8, min: 0, max: 1, step: 0.05 },
      ms(320),
      { key: 'ease', label: '속도 변화', type: 'select', default: 'in', options: EASE_OPTIONS },
      { key: 'trail', label: '잔상', type: 'bool', default: true },
      pathField,
    ],
    run: async (c, p) => {
      const { atk, def } = c;
      // 상대 앞(그림이 겹치지 않는 곳)을 1 로 본다
      const stopX = def.x - atk.dir * FIG * 0.6;
      const d = num(p, 'dist');
      atk.trail = bool(p, 'trail');
      const path = customPath(p);
      if (path) return followRel(c, 'dash', p, path, num(p, 'ms'));
      await c.stage.moveTo(atk, atk.x + (stopX - atk.x) * d, atk.y + (def.y - atk.y) * d, num(p, 'ms'), EASES[str(p, 'ease')] ?? EASES.in);
    },
  },
  exit: {
    label: '화면 밖으로',
    tint: '#3d7fe0',
    group: '이동',
    desc: '지금 화면 밖으로 빠져나간다. 근접 공격에서 화면 전환 전에 쓴다.',
    fields: [
      { key: 'way', label: '방향', type: 'select', default: 'forward', options: [['forward', '앞으로'], ['back', '뒤로'], ['up', '위로']] },
      ms(260),
      { key: 'ease', label: '속도 변화', type: 'select', default: 'in', options: EASE_OPTIONS },
      { key: 'trail', label: '잔상', type: 'bool', default: true },
      pathField,
    ],
    run: async (c, p) => {
      const { atk, stage } = c;
      const way = str(p, 'way');
      atk.trail = bool(p, 'trail');
      const edge = W / 2 + FIG;
      const x = way === 'up' ? atk.x : stage.camX + (way === 'forward' ? atk.dir : -atk.dir) * edge;
      const y = way === 'up' ? -FIG : atk.y;
      const path = customPath(p);
      if (path) return followRel(c, 'exit', p, path, num(p, 'ms'));
      await stage.moveTo(atk, x, y, num(p, 'ms'), EASES[str(p, 'ease')] ?? EASES.in);
    },
  },
  enter: {
    label: '뛰어들기',
    tint: '#2fc6e6',
    group: '이동',
    desc: '지금 화면의 가장자리(자기 쪽)에서 나타나 상대 앞까지 뛰어든다. 근접 공격에서 화면 전환 뒤에 쓴다.',
    fields: [
      { key: 'dist', label: '거리(0~1)', type: 'number', default: 1, min: 0, max: 1, step: 0.05, hint: '1 이면 상대 바로 앞' },
      { key: 'height', label: '높이', type: 'number', default: 50, min: 0, max: 200, step: 5 },
      ms(320),
      { key: 'trail', label: '잔상', type: 'bool', default: true },
      pathField,
    ],
    run: async (c, p) => {
      const { atk, def, stage } = c;
      const x0 = stage.camX - atk.dir * (W / 2 + FIG * 0.5);
      const y0 = def.y;
      const stopX = def.x - atk.dir * FIG * 0.6;
      const x1 = x0 + (stopX - x0) * num(p, 'dist');
      const h = num(p, 'height');
      atk.x = x0;
      atk.y = y0;
      atk.trail = bool(p, 'trail');
      const path = customPath(p);
      if (path) return followRel(c, 'enter', p, path, num(p, 'ms'));
      await stage.tween(num(p, 'ms'), (k) => {
        const e = EASES.out(k);
        atk.x = x0 + (x1 - x0) * e;
        atk.y = y0 - h * 4 * k * (1 - k);
      });
    },
  },

  back: {
    label: '복귀',
    tint: '#6c8cb8',
    group: '이동',
    desc: '제자리로 돌아간다(위치·회전·크기·투명도 모두).',
    fields: [ms(300), pathField],
    run: async (c, p) => {
      const path = customPath(p);
      if (path) {
        c.atk.trail = false;
        return followRel(c, 'back', p, path, num(p, 'ms'));
      }
      await c.stage.home(c.atk, num(p, 'ms'));
    },
  },
  move: {
    label: '이동',
    tint: '#58b0a8',
    group: '이동',
    desc: '지금 자리에서 앞(+)/뒤(-), 위(+)/아래(-)로 움직인다.',
    fields: [
      { key: 'dx', label: '앞으로', type: 'number', default: 40, min: -300, max: 300, step: 5 },
      { key: 'dy', label: '위로', type: 'number', default: 0, min: -200, max: 200, step: 5 },
      ms(250),
      { key: 'ease', label: '속도 변화', type: 'select', default: 'out', options: EASE_OPTIONS },
      { key: 'trail', label: '잔상', type: 'bool', default: false },
      pathField,
    ],
    run: async (c, p) => {
      const a = c.atk;
      a.trail = bool(p, 'trail');
      const path = customPath(p);
      if (path) return followPath(c, a, path, num(p, 'ms'));
      await c.stage.moveTo(a, a.x + num(p, 'dx') * a.dir, a.y - num(p, 'dy'), num(p, 'ms'), EASES[str(p, 'ease')] ?? EASES.out);
    },
  },
  hop: {
    label: '도약',
    tint: '#3fc98f',
    group: '이동',
    desc: '포물선을 그리며 뛰어오른다(제자리 기준 앞으로 dx).',
    fields: [
      { key: 'height', label: '높이', type: 'number', default: 60, min: 0, max: 200, step: 5 },
      { key: 'dx', label: '앞으로', type: 'number', default: 0, min: -300, max: 300, step: 5 },
      ms(450),
      pathField,
    ],
    run: async (c, p) => {
      const a = c.atk;
      const x0 = a.x;
      const y0 = a.y;
      const h = num(p, 'height');
      const dx = num(p, 'dx') * a.dir;
      const path = customPath(p);
      if (path) return followPath(c, a, path, num(p, 'ms'));
      await c.stage.tween(num(p, 'ms'), (k) => {
        a.x = x0 + dx * k;
        a.y = y0 - h * 4 * k * (1 - k);
      });
    },
  },
  spin: {
    label: '회전',
    tint: '#7bd66a',
    group: '모습 변화',
    desc: '그림을 돌린다. 바퀴 수가 0.5 면 반 바퀴.',
    fields: [{ key: 'turns', label: '바퀴', type: 'number', default: 1, min: -5, max: 5, step: 0.25 }, ms(400)],
    run: async (c, p) => {
      const a = c.atk;
      const r0 = a.rot;
      const r1 = r0 + num(p, 'turns') * Math.PI * 2;
      await c.stage.tween(num(p, 'ms'), (k) => {
        a.rot = r0 + (r1 - r0) * EASES.inOut(k);
      });
      // 한 바퀴 단위로 돈 것은 원래 각도와 같으므로 정리한다
      if (Math.abs(a.rot % (Math.PI * 2)) < 1e-6) a.rot = 0;
    },
  },
  scale: {
    label: '크기',
    tint: '#b4d64a',
    group: '모습 변화',
    desc: '그림 크기를 바꾼다. 1 이 원래 크기.',
    fields: [{ key: 'to', label: '배율', type: 'number', default: 1.3, min: 0.2, max: 3, step: 0.05 }, ms(250)],
    run: async (c, p) => {
      const a = c.atk;
      const s0 = a.scale;
      const s1 = num(p, 'to');
      await c.stage.tween(num(p, 'ms'), (k) => {
        a.scale = s0 + (s1 - s0) * EASES.out(k);
      });
    },
  },
  fade: {
    label: '투명도',
    tint: '#9aa3b8',
    group: '모습 변화',
    desc: '그림을 흐리게 하거나 다시 보이게 한다. 0 이면 사라진다.',
    fields: [{ key: 'to', label: '불투명도(0~1)', type: 'number', default: 0, min: 0, max: 1, step: 0.05 }, ms(200)],
    run: async (c, p) => {
      const a = c.atk;
      const a0 = a.alpha;
      const a1 = num(p, 'to');
      await c.stage.tween(num(p, 'ms'), (k) => {
        a.alpha = a0 + (a1 - a0) * k;
      });
    },
  },
  glow: {
    label: '번쩍임',
    tint: '#fff07a',
    group: '모습 변화',
    desc: '자기 그림이 하얗게 번쩍인다(힘을 모으는 느낌).',
    fields: [{ key: 'times', label: '횟수', type: 'number', default: 2, min: 1, max: 8, step: 1 }, ms(400)],
    run: async (c, p) => {
      const a = c.atk;
      const n = num(p, 'times');
      const begin = c.stage.now;
      await c.stage.tween(num(p, 'ms'), (k) => {
        a.flash = k >= 1 ? 0 : Math.abs(Math.sin(k * Math.PI * n));
      });
      glowChain = { stage: c.stage, end: begin + num(p, 'ms') };
    },
  },

  projectile: {
    label: '발사체',
    tint: '#ffb347',
    group: '사격',
    desc: '발사 지점(유닛마다 편집기에서 정한다)에서 상대에게 탄을 쏜다. 실탄·빔 탄은 총구가 번쩍이고, 미사일은 휘어 날아가며 연기를 남긴다. 마지막 탄이 닿을 때 타격 판정.',
    fields: [
      { key: 'kind', label: '종류', type: 'select', default: 'bullet', options: Object.entries(PROJECTILES).map(([k, v]) => [k, v.label]) },
      { key: 'count', label: '발 수', type: 'number', default: 3, min: 1, max: 30, step: 1 },
      { key: 'gap', label: '발사 간격(ms)', type: 'number', default: 90, min: 0, max: 1000, step: 10 },
      ms(700, '날아가는 시간(ms)'),
      cameraField,
      impactField,
    ],
    run: async (c, p) => {
      const { def, stage } = c;
      const kindId = str(p, 'kind');
      const kind = PROJECTILES[isProjectile(kindId) ? kindId : 'bullet'];
      c.hitFx = kind.hit;
      const n = num(p, 'count');
      const dur = num(p, 'ms');
      const cam = cameraFor(c, str(p, 'camera'));
      let last: Promise<void> = Promise.resolve();
      for (let i = 0; i < n; i++) {
        last = fireShot(c, kind, i, dur, cam);
        // 연타 사격: 마지막 탄이 아닌 탄도 닿는 순간 피격 이펙트를 보인다(마지막 탄은 타격 판정의 반응이 보인다)
        if (n >= 2 && i < n - 1) void last.then(() => hitMark(c, kind.hit));
        if (i < n - 1) await stage.wait(num(p, 'gap'));
      }
      await last;
      cam(def.x);
      if (bool(p, 'impact')) await c.impact();
    },
  },
  shot: {
    label: '탄 한 발',
    tint: '#ffb347',
    group: '사격',
    desc: '발사 지점에서 탄 한 발을 쏜다(총구 섬광 포함). 기다리지 않고 바로 다음 부품으로 가므로, 탄이 날아가는 동안 다른 부품을 넣을 수 있다. 탄이 닿을 때까지 기다리려면 뒤에 "닿을 때까지"를 둔다.',
    fields: [
      { key: 'kind', label: '종류', type: 'select', default: 'bullet', options: Object.entries(PROJECTILES).map(([k, v]) => [k, v.label]) },
      ms(700, '날아가는 시간(ms)'),
      { key: 'odd', label: '두 번째·네 번째… 탄(미사일이 반대로 휨)', type: 'bool', default: false },
      { key: 'lead', label: '카메라를 이 탄에 맞춤', type: 'bool', default: true },
      cameraField,
      { key: 'hit', label: '닿을 때 피격 이펙트', type: 'bool', default: false, hint: '연타 사격을 나눴을 때 마지막이 아닌 탄에 켜져 있다' },
    ],
    run: async (c, p) => {
      const kindId = str(p, 'kind');
      const kind = PROJECTILES[isProjectile(kindId) ? kindId : 'bullet'];
      c.hitFx = kind.hit;
      flightEnd = fireShot(c, kind, bool(p, 'odd') ? 1 : 0, num(p, 'ms'), cameraFor(c, str(p, 'camera')), bool(p, 'lead'));
      if (bool(p, 'hit')) void flightEnd.then(() => hitMark(c, kind.hit));
    },
  },
  flight: {
    label: '닿을 때까지',
    tint: '#ffb347',
    group: '사격',
    desc: '바로 앞에서 쏜 탄이 닿을 때까지(또는 바로 앞에서 쏜 빔이 다 뻗을 때까지) 기다린다.',
    fields: [],
    run: async () => {
      await flightEnd;
    },
  },
  beamStart: {
    label: '빔 쏘기',
    tint: '#7fe0ff',
    group: '사격',
    desc: '발사 지점에서 빔을 쏘기 시작한다. 기다리지 않고 바로 다음 부품으로 간다.',
    fields: [
      { key: 'scale', label: '굵기 배율', type: 'number', default: 1, min: 0.3, max: 3, step: 0.05 },
      ms(1100, '지속 시간(ms)'),
      cameraField,
    ],
    run: async (c, p) => {
      c.hitFx = 'explosion_m';
      startBeam(c, num(p, 'scale'), num(p, 'ms'), cameraFor(c, str(p, 'camera')));
    },
  },
  camTarget: {
    label: '맞는 쪽 비추기',
    tint: '#b48cff',
    group: '카메라',
    desc: '카메라를 맞는 쪽에 맞춘다(사격이 닿는 순간 카메라가 맞는 쪽으로 가는 것과 같다). "그대로"면 아무것도 하지 않는다.',
    fields: [cameraField],
    run: async (c, p) => {
      cameraFor(c, str(p, 'camera'))(c.def.x);
    },
  },
  say: {
    label: '대사 표시',
    tint: '#e0b84a',
    group: '대사·컷인',
    desc: '공격하는 쪽의 대사를 띄우기만 한다(기다리지 않는다). {weapon} 은 무기 이름, {name} 은 공격하는 유닛 이름으로 바뀐다.',
    fields: [{ key: 'text', label: '대사', type: 'text', default: '{weapon}!' }],
    run: async (c, p) => {
      c.stage.say(c.atk.side, fill(str(p, 'text'), c));
    },
  },
  stroke: {
    label: '베기 한 번',
    tint: '#ff7aa8',
    group: '근접',
    desc: '상대 몸에 베는 궤적 하나를 긋는다(기다리지 않는다). 연타 체력바 감소에서 한 타로 센다.',
    fields: [
      { key: 'style', label: '모양', type: 'select', default: 'normal', options: [['normal', '베기 궤적'], ['finish', '마무리 일섬']] },
      { key: 'odd', label: '두 번째·네 번째… 베기(반대로 벤다)', type: 'bool', default: false },
    ],
    run: async (c, p) => {
      if (str(p, 'style') === 'finish') finishStroke(c);
      else slashStroke(c, bool(p, 'odd') ? 1 : 0);
    },
  },

  beam: {
    label: '빔',
    tint: '#7fe0ff',
    group: '사격',
    desc: '발사 지점에서 상대까지 굵은 빛줄기가 뻗는다. 총구와 빔 끝이 계속 번쩍인다. 닿는 순간 타격 판정.',
    fields: [
      { key: 'scale', label: '굵기 배율', type: 'number', default: 1, min: 0.3, max: 3, step: 0.05 },
      ms(1100, '지속 시간(ms)'),
      cameraField,
      impactField,
    ],
    run: async (c, p) => {
      const { def, stage } = c;
      const total = num(p, 'ms');
      const cam = cameraFor(c, str(p, 'camera'));
      c.hitFx = 'explosion_m';
      startBeam(c, num(p, 'scale'), total, cam);
      await stage.wait(total * 0.3);
      cam(def.x);
      if (bool(p, 'impact')) await c.impact();
    },
  },
  slash: {
    label: '베기',
    tint: '#ff7aa8',
    group: '근접',
    desc: '상대 몸에 베는 궤적이 그어진다. 일섬은 화면을 가로로 가르는 마무리 한 줄. 마지막 궤적 뒤 타격 판정.',
    fields: [
      { key: 'style', label: '모양', type: 'select', default: 'normal', options: [['normal', '베기 궤적'], ['finish', '마무리 일섬']] },
      { key: 'count', label: '횟수', type: 'number', default: 1, min: 1, max: 8, step: 1, hint: '일섬은 한 번' },
      ms(180, '다음 베기까지(ms)'),
      impactField,
    ],
    run: async (c, p) => {
      const { stage } = c;
      if (str(p, 'style') === 'finish') {
        finishStroke(c);
        stage.shake(4, 220);
        await stage.wait(Math.max(num(p, 'ms'), 260));
      } else {
        const n = num(p, 'count');
        for (let i = 0; i < n; i++) {
          slashStroke(c, i);
          await stage.wait(num(p, 'ms'));
        }
      }
      if (bool(p, 'impact')) await c.impact();
    },
  },
  impact: {
    label: '타격 판정',
    tint: '#ff4d4d',
    group: '타격·이펙트',
    desc: '여기서 맞는 쪽의 반응(명중·회피·분신…)을 재생한다. 없으면 연출 끝에서 재생한다. 명중 이펙트를 바꿀 수 있다.',
    fields: [{ key: 'fx', label: '명중 이펙트', type: 'select', default: 'auto', options: [['auto', '앞 공격에 맞게'], ...SPRITE_OPTIONS] }],
    run: (c, p) => {
      const fx = str(p, 'fx');
      if (isSprite(fx)) c.hitFx = fx;
      return c.impact();
    },
  },
  effect: {
    label: '이펙트',
    tint: '#ffd86b',
    group: '타격·이펙트',
    desc: '이펙트 표의 그림 하나를 재생한다(에너지 모으기·주먹 충격·연기…). "발사 지점"은 유닛마다 정한 총구 자리다. 앞으로(+)는 상대 쪽이다.',
    fields: [
      { key: 'sprite', label: '이펙트', type: 'select', default: 'charge', options: SPRITE_OPTIONS },
      {
        key: 'at',
        label: '자리',
        type: 'select',
        default: 'front',
        options: [['front', '공격하는 쪽 발사 지점'], ['atk', '공격하는 쪽 몸'], ['def', '맞는 쪽 몸'], ['screen', '화면 가운데']],
      },
      { key: 'scale', label: '크기 배율', type: 'number', default: 1, min: 0.2, max: 4, step: 0.05 },
      { key: 'dx', label: '앞으로', type: 'number', default: 0, min: -300, max: 300, step: 5 },
      { key: 'dy', label: '위로', type: 'number', default: 0, min: -200, max: 200, step: 5 },
      ms(600, '반복 이펙트의 재생 시간(ms)'),
      { key: 'wait', label: '끝날 때까지 기다림', type: 'bool', default: true },
    ],
    run: async (c, p) => {
      const { atk, def, stage } = c;
      const id = str(p, 'sprite');
      if (!isSprite(id)) return;
      const at = str(p, 'at');
      const base =
        at === 'def' ? { x: def.x, y: def.cy } : at === 'atk' ? { x: atk.x, y: atk.cy } : at === 'screen' ? { x: W / 2, y: H / 2 } : { x: atk.fireX, y: atk.fireY };
      const sp: { w: number; flip: boolean; screen: boolean; ms?: number } = {
        w: SPRITES[id].size * num(p, 'scale'),
        flip: atk.dir < 0,
        screen: at === 'screen',
      };
      if ('loop' in SPRITES[id]) sp.ms = num(p, 'ms');
      const done = stage.sprite(id, base.x + num(p, 'dx') * atk.dir, base.y - num(p, 'dy'), sp);
      if (bool(p, 'wait')) await done;
    },
  },

  hitFx: {
    label: '피격 이펙트',
    tint: '#ff9f43',
    group: '타격·이펙트',
    desc: '맞는 쪽에 맞는 이펙트를 한 번 터뜨린다(기다리지 않는다). 연속 공격의 한 발·한 타마다 맞는 모습을 따로 넣고 싶을 때 쓴다. 체력바와 반응은 바꾸지 않는다.',
    fields: [
      { key: 'fx', label: '이펙트', type: 'select', default: 'auto', options: [['auto', '앞 공격에 맞게'], ...SPRITE_OPTIONS] },
      { key: 'scale', label: '크기 배율', type: 'number', default: 1, min: 0.2, max: 4, step: 0.05 },
    ],
    run: async (c, p) => {
      const fx = str(p, 'fx');
      const id = isSprite(fx) ? fx : c.hitFx;
      if (c.stage.fastForward) return;
      void c.stage.sprite(id, c.def.x, c.def.cy, { w: 72 * num(p, 'scale') });
    },
  },
  special: {
    label: '특수 연출(요청)',
    tint: '#c79bff',
    group: '특수',
    desc: '공통 부품으로 안 되는 연출. 원하는 모습을 메모로 적으면 그대로 만들어 공통 부품으로 추가한다. 편집기에서만 자리표시 상자가 보이고, 게임에서는 아무것도 그리지 않고 자리 차지 시간만 기다린다.',
    fields: [{ key: 'memo', label: '원하는 연출', type: 'text', default: '' }, ms(1000, '자리 차지 시간(ms)')],
    run: async (c, p) => {
      // 게임에서는 자리표시 상자를 보이지 않는다(시간만 차지해 편집기와 박자를 맞춘다)
      if (!c.stage.preview) {
        await c.stage.wait(num(p, 'ms'));
        return;
      }
      const memo = str(p, 'memo');
      const text = memo ? `특수 연출: ${memo}` : '특수 연출';
      await c.stage.effect(num(p, 'ms'), (g, k) => {
        g.globalAlpha = k < 0.85 ? 0.9 : (1 - k) / 0.15;
        g.fillStyle = 'rgba(40,20,60,0.85)';
        g.fillRect(20, 110, W - 40, 44);
        g.strokeStyle = '#c79bff';
        g.setLineDash([6, 4]);
        g.strokeRect(20, 110, W - 40, 44);
        g.fillStyle = '#e9dbff';
        g.font = 'bold 14px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text.length > 34 ? `${text.slice(0, 33)}…` : text, W / 2, 132);
      }, true);
    },
  },
} satisfies Record<string, PartDef>;

export type PartId = keyof typeof PARTS;
export const PART_IDS = Object.keys(PARTS) as PartId[];
export const isPart = (id: string): id is PartId => id in PARTS;

/** 부품의 기본값만으로 만든 단계. over 로 일부 값을 바꾼다 */
export function newStep(part: PartId, over: Params = {}): FxStep {
  const step: FxStep = { part };
  for (const f of (PARTS[part] as PartDef).fields) step[f.key] = f.default;
  return { ...step, ...over };
}

/** 저장된 단계에 빠진 값(나중에 추가된 칸)을 기본값으로 채운다 */
export function withDefaults(step: FxStep): Params {
  const out: Params = {};
  if (isPart(step.part)) for (const f of (PARTS[step.part] as PartDef).fields) out[f.key] = f.default;
  return { ...out, ...step };
}

/**
 * 단계 목록을 차례로 재생한다. 모르는 부품은 건너뛴다. onStep 은 지금 재생하는 단계 번호를 받는다.
 * from 이 있으면 그 앞 단계들은 빨리 감기로 끝 상태만 만들고(위치·카메라·대사가 이어지게) from 부터 보여 준다.
 */
export async function runSteps(c: FxCtx, steps: FxStep[], onStep?: (i: number) => void, from = 0) {
  for (const [i, step] of steps.entries()) {
    if (!isPart(step.part)) continue;
    c.stage.fastForward = i < from;
    if (i >= from) onStep?.(i);
    if (c.poseStrike !== undefined) poseLog.set(poseKey(c.poseStrike, i), { ax: c.atk.x, ay: c.atk.y, hx: c.atk.homeX, hy: c.atk.homeY, dx: c.def.x, dy: c.def.y, camX: c.stage.camX });
    await (PARTS[step.part] as PartDef).run(c, withDefaults(step));
  }
  c.stage.fastForward = false;
}
