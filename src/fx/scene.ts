/**
 * 전투 연출 한 번(공방 하나)을 재생한다. 게임 상태를 모르고, 받은 목록을 보여 주기만 한다.
 * 그래서 실제 전투(ui/battleFx.ts)와 연출 편집기가 같은 재생기를 쓴다.
 */
import { clearStepPoses, runSteps, strokeCount, type FxCtx } from './parts';
import { rampSplit } from './ramp';
import { playReaction, type ReactionInfo } from './reactions';
import { loadSprites } from './sprites';
import { FIG, Stage, W, type ActorSetup, type Place, type SideKey } from './stage';
import { DEFAULT_MUZZLE, type FxItem, type Muzzle } from './types';
import { flattenItems } from './tree';
// 연출 화면 모양. 게임과 편집기 모두 이 재생기를 거치므로 여기서 불러온다(stage.ts 는 검사 코드에서도 쓰여 CSS 를 두지 않는다)
import './fx.css';

export interface SceneStrike {
  from: SideKey;
  weapon: string;
  /** 부품과 시퀀스. 시퀀스는 재생할 때 풀어서 안의 부품을 차례로 보여 준다 */
  steps: FxItem[];
  reaction: ReactionInfo;
  /** 먼저 치게 만든 능력의 이름(카운터 등). 없으면 비운다 */
  opener?: string;
  /** 이 무기만의 발사 지점. 없으면 유닛의 발사 지점 */
  muzzle?: Muzzle;
}

export interface SceneSetup {
  left: ActorSetup;
  right: ActorSetup;
  place: Place;
  strikes: SceneStrike[];
  /** 공방이 끝난 뒤의 EN. 이 값으로 맞추고 끝낸다 */
  enAfter: Record<SideKey, number>;
  preview?: boolean;
  /** 화면 나눠 보기(적만 · 카메라 · 자신만) */
  split?: boolean;
  /** 재생 속도 배율 */
  speed?: number;
  /** 지금 재생하는 부품. 몇 번째 공격의 몇 번째 단계인지, 부품이 아닌 때(반응·전환)는 null */
  onStep?: (strike: number, step: number | null) => void;
  /** 이 공격의 이 단계부터 보여 준다(앞은 빨리 감기) */
  startAt?: { strike: number; step: number };
  /** 일시 정지한 채로 시작한다 */
  paused?: boolean;
  /** 끝나도 화면을 지우지 않고 마지막 장면을 남긴다(편집기) */
  keep?: boolean;
}

export interface BattleHandle {
  done: Promise<void>;
  /** 남은 연출을 건너뛰고 끝낸다 */
  stop: () => void;
  setSpeed: (speed: number) => void;
  setPaused: (paused: boolean) => void;
  /**
   * 공격하는 쪽의 몸 기준점을 지금 화면(논리 좌표 400×300)에서 알려 준다. 발사 지점 = (x + dir·FIG·muzzle.x, y − FIG·muzzle.y).
   * 아직 무대가 없으면 null. 편집기가 발사 지점 표시를 그릴 때 쓴다
   */
  anchor: () => { x: number; y: number; dir: 1 | -1; fig: number } | null;
}

const IMAGE_TIMEOUT_MS = 3000;

function loadImage(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), IMAGE_TIMEOUT_MS);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

export function playBattle(host: HTMLElement, setup: SceneSetup): BattleHandle {
  let stage: Stage | null = null;
  let stopped = false;
  let speed = setup.speed ?? 1;
  let paused = !!setup.paused;
  const done = (async () => {
    const [li, ri] = await Promise.all([loadImage(setup.left.image), loadImage(setup.right.image), loadSprites()]);
    if (stopped) return;
    const s = new Stage(host, setup.place, { setup: setup.left, img: li }, { setup: setup.right, img: ri }, {
      preview: !!setup.preview,
      split: !!setup.split,
    });
    s.speed = speed;
    s.paused = paused;
    stage = s;
    s.root.addEventListener('click', () => s.skip());
    try {
      await run(s, setup);
    } finally {
      setup.onStep?.(-1, null);
      if (setup.keep && !stopped) s.halt();
      else s.destroy();
    }
  })();
  return {
    done,
    stop: () => {
      stopped = true;
      stage?.skip();
    },
    setSpeed: (v) => {
      speed = v;
      if (stage) stage.speed = v;
    },
    setPaused: (v) => {
      paused = v;
      if (stage) stage.paused = v;
    },
    anchor: () => {
      if (!stage || !setup.strikes.length) return null;
      const a = stage.actors[setup.strikes[0].from];
      return { x: W / 2 + a.x - stage.camX, y: a.y, dir: a.dir, fig: FIG };
    },
  };
}

async function run(s: Stage, setup: SceneSetup) {
  if (setup.strikes.length) s.resetFor(s.actors[setup.strikes[0].from]);
  clearStepPoses();
  const start = setup.startAt ?? { strike: 0, step: 0 };
  // 중간부터 볼 때는 앞 공격들을 빨리 감기로 지나간다
  s.fastForward = start.strike > 0 || start.step > 0;
  await s.wait(300);
  for (const [si, st] of setup.strikes.entries()) {
    s.fastForward = si < start.strike;
    const atk = s.actors[st.from];
    const def = s.actors[st.from === 'L' ? 'R' : 'L'];
    // 공격마다 공격하는 쪽만 비추는 화면에서 시작한다(앞 공격이 끝난 자리와 상관없이)
    if (st !== setup.strikes[0]) await s.cutTo(s.shotOf(atk), 'wipe', 260);
    s.resetFor(atk);
    // 발사 지점은 공격마다 새로 정한다(앞 공격의 무기별 값이 남지 않게): 둘 다 유닛 기본으로 되돌리고, 공격하는 쪽만 무기 값을 덮는다
    for (const a of [atk, def]) a.muzzle = a.setup.muzzle ?? { ...DEFAULT_MUZZLE };
    if (st.muzzle) atk.muzzle = st.muzzle;
    if (st.opener) {
      void s.popText(atk.x, atk.cy - 70, `${st.opener}!`, '#7fe0ff', 24);
      await s.wait(450);
    }
    let impacted: Promise<void> | null = null;
    // 연타(베기 2타 이상)이고 명중이면 체력바를 타마다 나눠 깎는다. 총량은 반응이 정한 피해 그대로이고 보이는 방식만 나눈다
    const strokes = st.reaction.result === 'hit' && st.reaction.dmg > 0 ? strokeCount(st.steps) : 0;
    const parts = strokes >= 2 ? rampSplit(st.reaction.dmg, strokes) : [];
    const hpBefore = s.gaugeNow(def.side, 'hp');
    let nextStroke = 0;
    let dropped = 0;
    let shown = 0;
    const ctx: FxCtx = {
      stage: s,
      atk,
      def,
      weapon: st.weapon,
      // 맞는 쪽이 화면에 없으면 먼저 맞는 쪽을 비춘다(화면 전환 부품을 빠뜨려도 반응은 보이게)
      impact: () =>
        (impacted ??= (async () => {
          if (!s.sees(def)) await s.cutTo(s.shotOf(def), 'cut', 0);
          await playReaction(s, atk, def, st.reaction, ctx.hitFx, shown);
        })()),
      stroke: () => {
        const i = nextStroke++;
        // 마지막 타도 자기 몫을 그 타가 닿는 순간 깎는다(타 사이 간격이 길어도 박자가 같다). 반응이 이미 시작됐으면 더 깎지 않는다
        if (i >= parts.length || impacted) return;
        dropped += parts[i];
        shown += parts[i];
        void s.setGauge(def.side, 'hp', Math.max(st.reaction.hpAfter, hpBefore - dropped), 170);
        void s.sprite('hit_spark', def.x, def.cy, { w: 72 });
        void s.popText(def.x + (i % 2 ? 16 : -16), def.cy - 40 - i * 4, String(parts[i]), '#ffd24a', 20 + Math.min(i, 4) * 2, 700);
        s.shake(2 + Math.min(i, 3), 120);
      },
      // 공격 부품이 무기에 맞게 바꾼다. 부품이 정하지 않으면 실탄 피격
      hitFx: 'hit_spark',
      hits: () => st.reaction.result === 'hit',
      multi: () => strokes >= 2,
      poseStrike: si,
    };
    await runSteps(ctx, flattenItems(st.steps), (i) => setup.onStep?.(si, i), si === start.strike ? start.step : si < start.strike ? st.steps.length : 0);
    s.fastForward = si < start.strike;
    setup.onStep?.(si, null);
    await ctx.impact();
    s.scrollSpeed = 0;
    s.say(null, '');
    await s.wait(250);
  }
  await Promise.all([s.setGauge('L', 'en', setup.enAfter.L, 300), s.setGauge('R', 'en', setup.enAfter.R, 300)]);
  await s.wait(400);
}
