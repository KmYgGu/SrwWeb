/**
 * 스프라이트 이펙트 표. 그림(시트)은 fx-src/<이름>/make.jsx 를 After Effects 로 렌더해 만든다
 * (fx-src/build.ps1). 시트의 모양(장 수·칸 크기)은 build.ps1 이 sheets.json 에 적고,
 * 여기서는 게임에서 어떻게 쓰는지(재생 속도·크기·합성·기준점)만 정한다.
 *
 * 새 이펙트: fx-src 에 make.jsx 를 만들고 build.ps1 로 렌더한 뒤 이 표에 한 줄 넣는다.
 * 연출 편집기의 '이펙트' 부품 선택지에 자동으로 나온다.
 */
import sheets from './sheets.json';

export interface SpriteDef {
  /** 편집기에 보일 이름 */
  label: string;
  fps: number;
  /** 기본으로 그릴 가로 크기(논리 px, 화면 폭 400 기준). 세로는 칸 비율을 따른다 */
  size: number;
  /** add: 검은 배경 위의 빛(더하기 합성). normal: 투명 배경 위의 물체·연기 */
  blend: 'add' | 'normal';
  /** 날아가는 탄처럼 정해진 시간 동안 반복 재생한다 */
  loop?: boolean;
  /** 그림 안의 기준점(0~1). 그리라는 위치에 이 점이 온다. 기본은 가운데 */
  ax?: number;
  ay?: number;
}

export interface SheetInfo {
  file: string;
  frames: number;
  cols: number;
  /** 칸 하나의 크기(px) */
  cw: number;
  ch: number;
  alpha: boolean;
}

export const SPRITES = {
  hit_spark: { label: '실탄 피격', fps: 24, size: 72, blend: 'add' },
  hit_energy: { label: '에너지 피격', fps: 24, size: 150, blend: 'add' },
  explosion_s: { label: '작은 폭발', fps: 24, size: 104, blend: 'normal' },
  explosion_m: { label: '중간 폭발', fps: 24, size: 160, blend: 'normal' },
  explosion_l: { label: '큰 폭발', fps: 24, size: 270, blend: 'normal' },
  smoke: { label: '연기', fps: 20, size: 120, blend: 'normal' },
  muzzle: { label: '총구 섬광', fps: 24, size: 64, blend: 'add', ax: 24 / 128 },
  tracer: { label: '예광탄', fps: 24, size: 48, blend: 'add', loop: true },
  bolt: { label: '빔 탄', fps: 24, size: 64, blend: 'add', loop: true },
  missile: { label: '미사일', fps: 24, size: 46, blend: 'normal', loop: true },
  charge: { label: '에너지 모으기', fps: 24, size: 120, blend: 'add' },
  beam_start: { label: '굵은 빔 시작', fps: 24, size: 112, blend: 'add', loop: true },
  beam_body: { label: '굵은 빔 몸통', fps: 24, size: 64, blend: 'add', loop: true },
  beam_end: { label: '굵은 빔 끝', fps: 24, size: 124, blend: 'add', loop: true },
  slash: { label: '베기 궤적', fps: 24, size: 170, blend: 'add' },
  slash_finish: { label: '마무리 일섬', fps: 24, size: 440, blend: 'add' },
  punch: { label: '주먹 충격', fps: 24, size: 124, blend: 'add' },
  barrier: { label: '배리어', fps: 24, size: 156, blend: 'normal' },
  guard: { label: '막기 불꽃', fps: 24, size: 84, blend: 'add' },
  speed_lines: { label: '가로 유선', fps: 24, size: 400, blend: 'add', loop: true },
  focus_lines: { label: '집중선', fps: 24, size: 440, blend: 'add', loop: true },
} satisfies Record<string, SpriteDef>;

export type SpriteId = keyof typeof SPRITES;
export const SPRITE_IDS = Object.keys(SPRITES) as SpriteId[];
export const isSprite = (id: string): id is SpriteId => id in SPRITES;
export const SHEETS = sheets as Partial<Record<string, SheetInfo>>;

const def = (id: SpriteId): SpriteDef => SPRITES[id];

/** 한 번 재생하는 데 걸리는 시간(ms). 시트가 없으면 0 */
export function spriteMs(id: SpriteId) {
  const sheet = SHEETS[id];
  return sheet ? (sheet.frames / def(id).fps) * 1000 : 0;
}

// ---- 불러오기: 한 번 불러 온 그림은 계속 쓴다 ----

const images = new Map<SpriteId, HTMLImageElement>();
let loading: Promise<void> | null = null;

/** 모든 시트를 불러온다. 몇 번을 불러도 한 번만 받는다. 실패한 그림은 그리지 않을 뿐 멈추지 않는다 */
export function loadSprites(): Promise<void> {
  return (loading ??= Promise.all(
    SPRITE_IDS.map(async (id) => {
      const sheet = SHEETS[id];
      if (!sheet) return;
      const img = new Image();
      img.src = `${import.meta.env.BASE_URL}${sheet.file}`;
      try {
        // 처음 그릴 때 끊기지 않게 미리 풀어 둔다
        await img.decode();
        images.set(id, img);
      } catch {
        // 없는 그림은 건너뛴다
      }
    }),
  ).then(() => undefined));
}

export interface SpriteDraw {
  /** 그릴 가로 크기(논리 px). 없으면 표의 size */
  w?: number;
  /** 그릴 세로 크기. 없으면 칸 비율대로 */
  h?: number;
  /** 회전(라디안) */
  rot?: number;
  /** 좌우로 뒤집는다(오른쪽을 향해 그려진 그림을 왼쪽으로) */
  flip?: boolean;
  alpha?: number;
}

/**
 * 재생을 시작한 지 t(ms) 지난 장면을 (x, y)에 그린다. 반복 이펙트가 아니면 끝난 뒤에는 그리지 않는다.
 * 시트가 없거나 아직 못 불러왔으면 아무것도 그리지 않는다.
 */
export function drawSprite(g: CanvasRenderingContext2D, id: SpriteId, t: number, x: number, y: number, o: SpriteDraw = {}) {
  const d = def(id);
  const sheet = SHEETS[id];
  const img = images.get(id);
  if (!sheet || !img) return;
  let f = Math.floor((Math.max(0, t) / 1000) * d.fps);
  if (d.loop) f %= sheet.frames;
  else if (f >= sheet.frames) return;
  const w = o.w ?? d.size;
  const h = o.h ?? (w * sheet.ch) / sheet.cw;
  g.save();
  g.translate(x, y);
  if (o.rot) g.rotate(o.rot);
  if (o.flip) g.scale(-1, 1);
  g.globalAlpha *= o.alpha ?? 1;
  g.globalCompositeOperation = d.blend === 'add' ? 'lighter' : 'source-over';
  g.drawImage(img, (f % sheet.cols) * sheet.cw, Math.floor(f / sheet.cols) * sheet.ch, sheet.cw, sheet.ch, -w * (d.ax ?? 0.5), -h * (d.ay ?? 0.5), w, h);
  g.restore();
}
