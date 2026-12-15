/**
 * 전투 연출 무대. 유닛 그림 한 장씩을 움직이고(위치·회전·크기·투명도·하얗게 번쩍임·잔상),
 * 그 위에 이펙트를 그린다. 시간은 모두 tween 을 거치므로, 건너뛰기를 누르면 모든 움직임이 즉시 끝 상태가 된다.
 *
 * 좌표는 논리 크기 W×H(400×300) 기준이고 화면에 맞게 늘려 그린다. 기기 해상도와 상관없이 비율이 같다.
 *
 * 두 유닛은 화면 하나보다 훨씬 멀리 떨어진 "월드"에 서 있고, 카메라가 그중 한 곳을 비춘다.
 * 그래서 처음에는 공격하는 쪽만 보이고, 화면 전환이나 카메라 이동으로 맞는 쪽을 비춘다(슈퍼로봇대전식).
 */
import { TERRAINS } from '../core/data';
import type { TerrainId } from '../core/types';
import { DEFAULT_MUZZLE, type Muzzle } from './types';
import { drawSprite, spriteMs, type SpriteDraw, type SpriteId } from './sprites';

export const W = 400;
export const H = 300;
/** 지상 유닛이 서는 높이와 공중 유닛이 떠 있는 높이(그림의 발끝 기준) */
const GROUND_Y = 232;
const AIR_Y = 172;
/** 두 유닛 사이의 빈 거리. 화면 폭(W)보다 넓어서 한 화면에 둘이 함께 들어오지 않는다 */
const GAP = 600;
const HOME_X: Record<SideKey, number> = { L: 105, R: 295 + GAP };
/** 한 유닛만 비출 때 카메라 중심이 그 유닛에서 떨어진 거리. 유닛은 원래 자기 쪽(왼쪽/오른쪽)에 보인다 */
const SHOT_OFFSET = 95;
/** 유닛 그림이 들어가는 정사각 상자 */
export const FIG = 120;
const TRAIL_MAX = 5;

/** 화면 왼쪽(상대)과 오른쪽(아군) */
export type SideKey = 'L' | 'R';
/** 배경. 지형 또는 공중 */
export type Place = TerrainId | 'air';

export interface ActorSetup {
  name: string;
  image: string | null;
  /** 대사창에 나오는 얼굴 그림. 없으면 빈 칸으로 자리만 지킨다 */
  portrait: string | null;
  /** 유닛 id. 컷인 상반신 그림(cutins/<유닛 id>.png)을 찾는 데 쓴다 */
  unitId?: string;
  facing: 'left' | 'right';
  air: boolean;
  /** 발사 지점(이 유닛의 기본). 없으면 DEFAULT_MUZZLE */
  muzzle?: Muzzle;
  hp: number;
  maxHp: number;
  en: number;
  maxEn: number;
}

export class Actor {
  x: number;
  y: number;
  rot = 0;
  scale = 1;
  alpha = 1;
  /** 0~1. 그림을 하얗게 덮는 정도(피격 번쩍임) */
  flash = 0;
  /** 켜져 있는 동안 지나간 자리에 잔상이 남는다 */
  trail = false;
  ghosts: { x: number; y: number; a: number }[] = [];
  readonly homeX: number;
  readonly homeY: number;
  /** 상대를 향하는 방향. 왼쪽 유닛은 오른쪽(+1)을 본다 */
  readonly dir: 1 | -1;
  /** 지금 공격에 쓰는 발사 지점(무기마다 다를 수 있어 공격이 시작될 때 정해진다) */
  muzzle: Muzzle;
  /** 하얗게 번쩍일 때 쓰는 실루엣. 그림이 없으면 null */
  readonly silhouette: HTMLCanvasElement | null;

  constructor(
    readonly side: SideKey,
    readonly setup: ActorSetup,
    readonly img: HTMLImageElement | null,
  ) {
    this.homeX = HOME_X[side];
    this.homeY = setup.air ? AIR_Y : GROUND_Y;
    this.x = this.homeX;
    this.y = this.homeY;
    this.dir = side === 'L' ? 1 : -1;
    this.silhouette = img ? whiteOf(img) : null;
    this.muzzle = setup.muzzle ?? { ...DEFAULT_MUZZLE };
  }

  /** 몸 중심(이펙트가 맞는 자리) */
  get cy() {
    return this.y - FIG * 0.45 * this.scale;
  }
  /** 상대 쪽 앞면 */
  get front() {
    return this.x + this.dir * FIG * 0.32 * this.scale;
  }
  /** 발사 지점의 월드 x. 상대 쪽이 +이고, 몸이 어느 쪽을 보든 상관없다 */
  get fireX() {
    return this.x + this.dir * FIG * this.muzzle.x * this.scale;
  }
  /** 발사 지점의 월드 y(발밑에서 muzzle.y 만큼 위) */
  get fireY() {
    return this.y - FIG * this.muzzle.y * this.scale;
  }
  get displaced() {
    return this.x !== this.homeX || this.y !== this.homeY || this.rot !== 0 || this.scale !== 1 || this.alpha !== 1;
  }
}

function whiteOf(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

interface Tween {
  t0: number;
  ms: number;
  step?: (k: number) => void;
  done: () => void;
}

interface Effect {
  t0: number;
  ms: number;
  draw: (g: CanvasRenderingContext2D, k: number) => void;
  done: () => void;
  /** true 면 카메라와 상관없이 화면에 붙어 있다(컷인·화면 섬광 등) */
  screen: boolean;
}

/** 화면 전환 방식 */
export type CutStyle = 'cut' | 'wipe' | 'flash' | 'pan';

export type Ease = (k: number) => number;
export const EASES: Record<string, Ease> = {
  linear: (k) => k,
  in: (k) => k * k,
  out: (k) => 1 - (1 - k) * (1 - k),
  inOut: (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2),
};

export class Stage {
  readonly root: HTMLElement;
  readonly actors: Record<SideKey, Actor>;
  /** 연출 편집기에서 미리 볼 때 true. 개발용 메모 같은 것을 보여 준다 */
  readonly preview: boolean;
  now = 0;
  skipping = false;
  /** 카메라가 비추는 월드 x(화면 가운데) */
  camX = 0;
  /** 배경이 흐르는 속도(논리 px/초) */
  scrollSpeed = 0;
  /** 재생 속도 배율. 1 이 원래 속도 */
  speed = 1;
  /** 일시 정지: 시간이 흐르지 않는다(그리기는 계속) */
  paused = false;
  /** 빨리 감기: 켜져 있는 동안의 움직임은 곧바로 끝 상태가 된다. 중간 부품부터 재생할 때 앞부분을 건너뛰는 데 쓴다 */
  fastForward = false;
  private scrollX = 0;
  private tweens: Tween[] = [];
  private effects: Effect[] = [];
  private shakeAmp = 0;
  private shakeUntil = 0;
  private frameNo = 0;
  private last = 0;
  private raf = 0;
  private alive = true;
  /** 카메라 화면(실제 연출) */
  private readonly canvas: HTMLCanvasElement;
  /** 화면 나눠 보기: 한 유닛만 계속 비추는 고정 화면들 */
  private readonly fixed: { side: SideKey; canvas: HTMLCanvasElement }[] = [];
  /** 지금 그리고 있는 화면의 그리기 도구 */
  private g!: CanvasRenderingContext2D;

  constructor(
    host: HTMLElement,
    readonly place: Place,
    left: { setup: ActorSetup; img: HTMLImageElement | null },
    right: { setup: ActorSetup; img: HTMLImageElement | null },
    opts: { preview: boolean; split: boolean },
  ) {
    this.preview = opts.preview;
    this.actors = { L: new Actor('L', left.setup, left.img), R: new Actor('R', right.setup, right.img) };
    this.root = document.createElement('div');
    this.root.className = 'fx-scene';
    // 나눠 보기: 왼쪽(적)만 · 카메라 · 오른쪽(자신)만. 고정 화면에는 컷인·전환 같은 화면 효과가 없다.
    const views = opts.split
      ? `<div class="fx-views split">
          <figure data-side="L"><canvas></canvas><figcaption>적: ${left.setup.name}</figcaption></figure>
          <figure class="main"><canvas></canvas><figcaption>카메라</figcaption></figure>
          <figure data-side="R"><canvas></canvas><figcaption>자신: ${right.setup.name}</figcaption></figure>
        </div>`
      : '<div class="fx-views"><figure class="main"><canvas></canvas></figure></div>';
    this.root.innerHTML = `${views}
      <div class="fx-panel">${sidePanel('L', left.setup)}${sidePanel('R', right.setup)}<div class="fx-talk"><div class="fx-face"><img alt="" hidden></div><div class="fx-line"><b></b><span></span></div></div></div>
      <div class="fx-skip">화면을 누르면 건너뜁니다</div>`;
    host.appendChild(this.root);
    this.canvas = this.root.querySelector('.main canvas')!;
    this.root.querySelectorAll<HTMLElement>('figure[data-side]').forEach((f) =>
      this.fixed.push({ side: f.dataset.side as SideKey, canvas: f.querySelector('canvas')! }),
    );
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---- 시간 ----

  /** ms 동안 step(0→1)을 부른다. 건너뛰는 중이면 곧바로 끝 상태로 간다 */
  tween(ms: number, step?: (k: number) => void): Promise<void> {
    if (this.skipping || this.fastForward || ms <= 0) {
      step?.(1);
      return Promise.resolve();
    }
    return new Promise((done) => this.tweens.push({ t0: this.now, ms, step, done }));
  }

  wait(ms: number) {
    return this.tween(ms);
  }

  /** 그림 하나를 ms 동안 그린다. 좌표는 월드 기준(screen 이면 화면 기준). 건너뛰는 중이면 그리지 않는다 */
  effect(ms: number, draw: Effect['draw'], screen = false): Promise<void> {
    if (this.skipping || this.fastForward || ms <= 0) return Promise.resolve();
    return new Promise((done) => this.effects.push({ t0: this.now, ms, draw, done, screen }));
  }

  // ---- 카메라 ----

  /** 이 유닛만 비추는 카메라 위치 */
  shotOf(a: Actor) {
    return a.homeX + (a.side === 'L' ? SHOT_OFFSET : -SHOT_OFFSET);
  }

  /** 지금 화면에 이 유닛이 (조금이라도) 보이는가 */
  sees(a: Actor, camX = this.camX) {
    return Math.abs(a.x - camX) < W / 2 + FIG * 0.4;
  }

  /** 화면의 왼쪽·오른쪽 끝의 월드 x */
  get viewLeft() {
    return this.camX - W / 2;
  }
  get viewRight() {
    return this.camX + W / 2;
  }

  /** 카메라를 x 로 옮긴다. pan 은 미끄러지듯, 나머지는 장면이 바뀌는 순간 옮긴다 */
  async cutTo(x: number, style: CutStyle, ms: number) {
    if (style === 'pan') {
      const x0 = this.camX;
      await this.tween(ms, (k) => {
        this.camX = x0 + (x - x0) * EASES.inOut(k);
      });
      return;
    }
    if (style === 'cut') {
      this.camX = x;
      return;
    }
    // 덮었다가(절반) 옮기고 걷어 낸다
    const half = ms / 2;
    const cover = (g: CanvasRenderingContext2D, k: number, closing: boolean) => {
      if (style === 'flash') {
        g.globalAlpha = closing ? k : 1 - k;
        g.fillStyle = '#ffffff';
        g.fillRect(-20, -20, W + 40, H + 40);
        return;
      }
      // wipe: 검은 띠가 공격 방향으로 쓸고 지나간다
      const dir = x > this.camX ? 1 : -1;
      g.fillStyle = '#05070c';
      const w = (W + 40) * (closing ? k : 1 - k);
      const left = closing === dir > 0 ? -20 : W + 20 - w;
      g.fillRect(left, -20, w, H + 40);
    };
    await this.effect(half, (g, k) => cover(g, EASES.in(k), true), true);
    this.camX = x;
    await this.effect(half, (g, k) => cover(g, EASES.out(k), false), true);
  }

  /** 공격 하나가 시작될 때: 둘 다 제자리, 카메라는 공격하는 쪽만 비춘다 */
  resetFor(atk: Actor) {
    for (const a of Object.values(this.actors)) {
      a.x = a.homeX;
      a.y = a.homeY;
      a.rot = 0;
      a.scale = 1;
      a.alpha = 1;
      a.flash = 0;
      a.trail = false;
      a.ghosts = [];
    }
    this.scrollSpeed = 0;
    this.camX = this.shotOf(atk);
  }

  shake(amp: number, ms: number) {
    if (this.skipping || this.fastForward) return;
    this.shakeAmp = amp;
    this.shakeUntil = this.now + ms;
  }

  /** 남은 연출을 전부 끝 상태로 보낸다 */
  skip() {
    if (this.skipping) return;
    this.skipping = true;
    const tweens = this.tweens;
    const effects = this.effects;
    this.tweens = [];
    this.effects = [];
    for (const t of tweens) {
      t.step?.(1);
      t.done();
    }
    for (const e of effects) e.done();
    this.shakeAmp = 0;
  }

  destroy() {
    this.halt();
    this.root.remove();
  }

  /** 움직임을 멈추고 마지막 장면을 그대로 둔다(화면은 남는다) */
  halt() {
    this.alive = false;
    cancelAnimationFrame(this.raf);
  }

  // ---- 움직임 ----

  moveTo(a: Actor, x: number, y: number, ms: number, ease: Ease = EASES.out) {
    const x0 = a.x;
    const y0 = a.y;
    return this.tween(ms, (k) => {
      const e = ease(k);
      a.x = x0 + (x - x0) * e;
      a.y = y0 + (y - y0) * e;
    });
  }

  /** 제자리로. 위치·회전·크기·투명도를 모두 되돌린다 */
  home(a: Actor, ms: number) {
    const s = { x: a.x, y: a.y, rot: a.rot, scale: a.scale, alpha: a.alpha };
    a.trail = false;
    return this.tween(ms, (k) => {
      const e = EASES.out(k);
      a.x = s.x + (a.homeX - s.x) * e;
      a.y = s.y + (a.homeY - s.y) * e;
      a.rot = s.rot * (1 - e);
      a.scale = s.scale + (1 - s.scale) * e;
      a.alpha = s.alpha + (1 - s.alpha) * e;
    });
  }

  // ---- 아래 정보창 ----

  /** 대사창. 말하는 쪽의 얼굴 칸이 그쪽(왼쪽/오른쪽)으로 간다. 얼굴 칸은 그림이 없어도 자리를 지킨다 */
  say(side: SideKey | null, text: string) {
    const talk = this.root.querySelector<HTMLElement>('.fx-talk')!;
    talk.classList.toggle('R', side === 'R');
    const img = talk.querySelector<HTMLImageElement>('.fx-face img')!;
    const src = side ? this.actors[side].setup.portrait : null;
    if (src) {
      if (img.getAttribute('src') !== src) {
        img.hidden = true;
        img.onload = () => (img.hidden = false);
        img.onerror = () => (img.hidden = true);
        img.src = src;
      }
    } else {
      img.hidden = true;
      img.removeAttribute('src');
    }
    const b = talk.querySelector<HTMLElement>('.fx-line b')!;
    b.className = side ?? '';
    b.textContent = side ? this.actors[side].setup.name : '';
    talk.querySelector<HTMLElement>('.fx-line span')!.textContent = text;
  }

  setGauge(side: SideKey, kind: 'hp' | 'en', to: number, ms = 450) {
    const a = this.actors[side].setup;
    const max = kind === 'hp' ? a.maxHp : a.maxEn;
    const bar = this.root.querySelector<HTMLElement>(`.fx-side.${side} .fx-bar.${kind}`)!;
    const fill = bar.querySelector('i')!;
    const num = bar.querySelector('span')!;
    const from = Number(num.textContent);
    // 같은 막대를 다시 움직이면 앞의 움직임은 멈춘다(연타로 여러 번 깎을 때 서로 덮어쓰지 않게)
    const token = String((Number(bar.dataset.tok) || 0) + 1);
    bar.dataset.tok = token;
    return this.tween(ms, (k) => {
      if (bar.dataset.tok !== token) return;
      const v = Math.round(from + (to - from) * EASES.out(k));
      fill.style.width = `${(Math.max(0, v) / max) * 100}%`;
      num.textContent = String(Math.max(0, v));
    });
  }

  /** 막대에 지금 보이는 수치 */
  gaugeNow(side: SideKey, kind: 'hp' | 'en'): number {
    return Number(this.root.querySelector(`.fx-side.${side} .fx-bar.${kind} span`)!.textContent);
  }

  // ---- 자주 쓰는 이펙트 ----

  /** 떠오르며 사라지는 글자 */
  popText(x: number, y: number, text: string, color: string, size = 22, ms = 800) {
    return this.effect(ms, (g, k) => {
      g.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
      g.font = `bold ${size}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const half = g.measureText(text).width / 2;
      const tx = Math.min(this.viewRight - half - 4, Math.max(this.viewLeft + half + 4, x));
      const ty = y - 18 * EASES.out(Math.min(1, k * 2));
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(text, tx, ty);
      g.fillStyle = color;
      g.fillText(text, tx, ty);
    });
  }

  /**
   * 스프라이트 이펙트를 (x, y)에 재생한다(월드 좌표, screen 이면 화면 좌표).
   * 한 번 재생하는 이펙트는 끝까지, 반복 이펙트는 ms 동안 재생한다.
   */
  sprite(id: SpriteId, x: number, y: number, o: SpriteDraw & { ms?: number; screen?: boolean } = {}) {
    const ms = o.ms ?? spriteMs(id);
    return this.effect(ms, (g, k) => drawSprite(g, id, k * ms, x, y, o), o.screen);
  }

  // ---- 그리기 ----

  private frame = (t: number) => {
    if (!this.alive) return;
    const dt = this.paused ? 0 : (this.last ? Math.min(100, t - this.last) : 16) * this.speed;
    this.last = t;
    this.now += dt;
    this.scrollX += (this.scrollSpeed * dt) / 1000;
    this.frameNo++;
    this.update();
    this.draw();
    this.raf = requestAnimationFrame(this.frame);
  };

  private update() {
    const ending: Tween[] = [];
    for (const tw of this.tweens) {
      const k = Math.min(1, (this.now - tw.t0) / tw.ms);
      tw.step?.(k);
      if (k >= 1) ending.push(tw);
    }
    if (ending.length) {
      this.tweens = this.tweens.filter((tw) => !ending.includes(tw));
      for (const tw of ending) tw.done();
    }
    for (const a of Object.values(this.actors)) {
      if (a.trail && this.frameNo % 2 === 0) {
        a.ghosts.push({ x: a.x, y: a.y, a: 0.45 });
        if (a.ghosts.length > TRAIL_MAX) a.ghosts.shift();
      }
      for (const gh of a.ghosts) gh.a -= a.trail ? 0.04 : 0.08;
      a.ghosts = a.ghosts.filter((gh) => gh.a > 0);
    }
    // 끝난 이펙트는 여기서 정리한다(화면이 여럿이어도 한 번만)
    const ended = this.effects.filter((e) => this.now - e.t0 >= e.ms);
    if (ended.length) {
      this.effects = this.effects.filter((e) => !ended.includes(e));
      for (const e of ended) e.done();
    }
  }

  private draw() {
    this.drawView(this.canvas, this.camX, true);
    for (const v of this.fixed) this.drawView(v.canvas, this.shotOf(this.actors[v.side]), false);
  }

  /** 화면 하나를 camX 기준으로 그린다. main 이 아니면 흔들림·화면 효과(컷인·전환)를 빼고 월드만 그린다 */
  private drawView(canvas: HTMLCanvasElement, camX: number, main: boolean) {
    const g = (this.g = canvas.getContext('2d')!);
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.round(canvas.clientWidth * dpr);
    if (cw > 0 && canvas.width !== cw) {
      canvas.width = cw;
      canvas.height = Math.round((cw * H) / W);
    }
    const s = canvas.width / W;
    g.setTransform(s, 0, 0, s, 0, 0);
    g.globalAlpha = 1;
    if (main && this.now < this.shakeUntil) {
      g.translate((Math.random() - 0.5) * this.shakeAmp * 2, (Math.random() - 0.5) * this.shakeAmp * 2);
    }
    // 배경은 카메라를 따라 흐른다
    BACKDROPS[this.place](g, camX + this.scrollX);
    const drawEffects = (screen: boolean) => {
      for (const e of this.effects) {
        if (e.screen !== screen) continue;
        g.save();
        e.draw(g, Math.min(1, (this.now - e.t0) / e.ms));
        g.restore();
      }
    };
    g.save();
    g.translate(W / 2 - camX, 0);
    for (const a of Object.values(this.actors)) if (this.sees(a, camX) || a.ghosts.length) this.drawActor(a);
    drawEffects(false);
    g.restore();
    // 배경이 흐르는 동안 속도선을 겹친다. 시트의 선은 왼쪽으로 흐르므로, 배경이 오른쪽으로 흐르면 뒤집는다
    if (main && this.scrollSpeed) {
      drawSprite(g, 'speed_lines', this.now, W / 2, H / 2, { w: W, h: H, flip: this.scrollSpeed < 0, alpha: 0.38 });
    }
    if (main) drawEffects(true);
  }

  private drawActor(a: Actor) {
    const g = this.g;
    // 그림자: 공중 유닛은 땅 위에 옅게
    g.save();
    g.globalAlpha = (a.setup.air ? 0.18 : 0.35) * a.alpha;
    g.fillStyle = '#000';
    g.beginPath();
    g.ellipse(a.x, GROUND_Y + 2, FIG * 0.32 * a.scale, 7, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();

    const bob = a.setup.air ? Math.sin(this.now / 380) * 3 : 0;
    for (const gh of a.ghosts) this.drawBody(a, gh.x, gh.y + bob, gh.a * a.alpha, false);
    this.drawBody(a, a.x, a.y + bob, a.alpha, true);
  }

  private drawBody(a: Actor, x: number, y: number, alpha: number, withFlash: boolean) {
    const g = this.g;
    g.save();
    g.translate(x, y - FIG * 0.45 * a.scale);
    g.rotate(a.rot * a.dir);
    const flip = (a.setup.facing === 'right' ? 1 : -1) * a.dir;
    g.scale(a.scale * flip, a.scale);
    g.globalAlpha = Math.max(0, alpha);
    if (a.img) {
      const r = Math.min(FIG / a.img.naturalWidth, FIG / a.img.naturalHeight);
      const w = a.img.naturalWidth * r;
      const h = a.img.naturalHeight * r;
      g.drawImage(a.img, -w / 2, FIG * 0.45 - h, w, h);
      if (withFlash && a.flash > 0 && a.silhouette) {
        g.globalAlpha = Math.max(0, alpha) * a.flash;
        g.drawImage(a.silhouette, -w / 2, FIG * 0.45 - h, w, h);
      }
    } else {
      // 그림이 없으면 이름 첫 글자를 담은 원
      g.fillStyle = a.side === 'L' ? '#b0453c' : '#2f6fb0';
      g.beginPath();
      g.arc(0, 0, FIG * 0.34, 0, Math.PI * 2);
      g.fill();
      if (withFlash && a.flash > 0) {
        g.globalAlpha = Math.max(0, alpha) * a.flash;
        g.fillStyle = '#fff';
        g.fill();
        g.globalAlpha = Math.max(0, alpha);
      }
      g.scale(flip, 1);
      g.fillStyle = '#fff';
      g.font = `bold ${FIG * 0.3}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(a.setup.name[0] ?? '?', 0, 2);
    }
    g.restore();
  }
}

const sidePanel = (side: SideKey, a: ActorSetup) => `<div class="fx-side ${side}">
  <b>${a.name}</b>
  <div class="fx-bar hp"><i style="width:${(a.hp / a.maxHp) * 100}%"></i><span>${a.hp}</span></div>
  <div class="fx-bar en"><i style="width:${(a.en / a.maxEn) * 100}%"></i><span>${a.en}</span></div>
</div>`;

// ---- 배경: 지형마다 하나. 지형을 추가하면 여기도 채워야 컴파일된다 ----

type Backdrop = (g: CanvasRenderingContext2D, scroll: number) => void;

const HORIZON = 200;

function sky(g: CanvasRenderingContext2D, top: string, bottom: string, until = HORIZON) {
  const grad = g.createLinearGradient(0, 0, 0, until);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  g.fillStyle = grad;
  g.fillRect(-20, -20, W + 40, until + 20);
}

function ground(g: CanvasRenderingContext2D, id: TerrainId) {
  g.fillStyle = TERRAINS[id].color;
  g.fillRect(-20, HORIZON, W + 40, H - HORIZON + 20);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(-20, HORIZON, W + 40, 6);
}

/** 반복 무늬를 scroll 만큼 밀어서 그린다(배경 흐르기) */
function repeat(scroll: number, gap: number, f: (x: number) => void) {
  const off = ((scroll % gap) + gap) % gap;
  for (let x = -gap - off; x < W + gap; x += gap) f(x);
}

/** 지면의 흐름선: 배경이 흐를 때 속도감을 준다 */
function streaks(g: CanvasRenderingContext2D, scroll: number, color: string) {
  g.strokeStyle = color;
  g.lineWidth = 2;
  for (const [y, k] of [[222, 1], [248, 1.6], [276, 2.3]] as const) {
    repeat(scroll * k, 90, (x) => {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 26, y);
      g.stroke();
    });
  }
}

const BACKDROPS: Record<Place, Backdrop> = {
  plain: (g, s) => {
    sky(g, '#5b8fd6', '#bfe0ff');
    ground(g, 'plain');
    streaks(g, s, 'rgba(255,255,255,0.12)');
  },
  forest: (g, s) => {
    sky(g, '#4f84c4', '#b6dcf5');
    g.fillStyle = '#244a2f';
    repeat(s * 0.5, 34, (x) => {
      g.beginPath();
      g.moveTo(x, HORIZON);
      g.lineTo(x + 17, HORIZON - 44);
      g.lineTo(x + 34, HORIZON);
      g.fill();
    });
    ground(g, 'forest');
    streaks(g, s, 'rgba(255,255,255,0.1)');
  },
  mountain: (g, s) => {
    sky(g, '#6a8fc0', '#d8e6f5');
    g.fillStyle = '#5a4c3d';
    repeat(s * 0.3, 120, (x) => {
      g.beginPath();
      g.moveTo(x, HORIZON);
      g.lineTo(x + 60, HORIZON - 80);
      g.lineTo(x + 120, HORIZON);
      g.fill();
    });
    ground(g, 'mountain');
    streaks(g, s, 'rgba(255,255,255,0.1)');
  },
  city: (g, s) => {
    sky(g, '#3c5a8a', '#a9c0dd');
    g.fillStyle = '#3a4252';
    repeat(s * 0.4, 46, (x) => {
      const h = 40 + ((Math.abs(Math.round(x / 46)) * 37) % 50);
      g.fillRect(x, HORIZON - h, 36, h);
    });
    ground(g, 'city');
    streaks(g, s, 'rgba(255,255,255,0.12)');
  },
  sea: (g, s) => {
    sky(g, '#4d86d0', '#c4e4ff');
    ground(g, 'sea');
    streaks(g, s, 'rgba(255,255,255,0.3)');
  },
  air: (g, s) => {
    sky(g, '#2f63b8', '#cfe8ff', H);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    for (const [y, k, gap] of [[60, 0.5, 170], [130, 0.9, 140], [250, 1.6, 120]] as const) {
      repeat(s * k, gap, (x) => {
        g.beginPath();
        g.ellipse(x + 30, y, 34, 10, 0, 0, Math.PI * 2);
        g.ellipse(x + 52, y - 6, 20, 9, 0, 0, Math.PI * 2);
        g.fill();
      });
    }
  },
};
