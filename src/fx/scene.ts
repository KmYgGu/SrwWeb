/**
 * 전투 연출 한 번(공방 하나)을 재생한다. 게임 상태를 모르고, 받은 목록을 보여 주기만 한다.
 * 그래서 실제 전투(ui/battleFx.ts)와 연출 편집기가 같은 재생기를 쓴다.
 */
import { runSteps, type FxCtx } from './parts';
import { playReaction, type ReactionInfo } from './reactions';
import { loadSprites } from './sprites';
import { Stage, type ActorSetup, type Place, type SideKey } from './stage';
import type { FxStep } from './types';

export interface SceneStrike {
  from: SideKey;
  weapon: string;
  steps: FxStep[];
  reaction: ReactionInfo;
  /** 먼저 치게 만든 능력의 이름(카운터 등). 없으면 비운다 */
  opener?: string;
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
  };
}

async function run(s: Stage, setup: SceneSetup) {
  if (setup.strikes.length) s.resetFor(s.actors[setup.strikes[0].from]);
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
    if (st.opener) {
      void s.popText(atk.x, atk.cy - 70, `${st.opener}!`, '#7fe0ff', 24);
      await s.wait(450);
    }
    let impacted: Promise<void> | null = null;
    const ctx: FxCtx = {
      stage: s,
      atk,
      def,
      weapon: st.weapon,
      // 맞는 쪽이 화면에 없으면 먼저 맞는 쪽을 비춘다(화면 전환 부품을 빠뜨려도 반응은 보이게)
      impact: () =>
        (impacted ??= (async () => {
          if (!s.sees(def)) await s.cutTo(s.shotOf(def), 'cut', 0);
          await playReaction(s, atk, def, st.reaction, ctx.hitFx);
        })()),
      // 공격 부품이 무기에 맞게 바꾼다. 부품이 정하지 않으면 실탄 피격
      hitFx: 'hit_spark',
    };
    await runSteps(ctx, st.steps, (i) => setup.onStep?.(si, i), si === start.strike ? start.step : si < start.strike ? st.steps.length : 0);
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
