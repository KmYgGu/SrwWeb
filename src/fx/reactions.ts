/**
 * 맞는 쪽의 반응. 무엇을 보여 줄지는 전투 결과(StrikeEvent)가 이미 정했고, 여기서는 그 결과를 보여 주기만 한다.
 * 능력별 모습은 표로 두고, 표에 없는 능력은 공통 모습 + 이름으로 보여 준다(새 능력을 넣어도 깨지지 않는다).
 */
import { ABILITIES } from '../core/abilities';
import type { AbilityId } from '../core/types';
import { drawSprite, type SpriteId } from './sprites';
import { Actor, EASES, FIG, Stage } from './stage';

export interface ReactionInfo {
  result: 'hit' | 'miss' | 'flash' | 'negated';
  dmg: number;
  /** result 가 negated 일 때 막은 능력 */
  ability?: AbilityId;
  /** 피해를 깎은 능력 */
  reducedBy?: AbilityId;
  /** 이 공격 뒤 맞는 쪽의 HP */
  hpAfter: number;
}

/** 반응 대사. 캐릭터별 대사를 넣게 되면 이 표를 캐릭터 데이터로 옮긴다 */
const LINES = { hit: '크윽…!', dodge: '어림없다!', down: '이럴 수가…!' };

const ABILITY_COLOR = '#7fe0ff';

type AbilityFx = (s: Stage, def: Actor, atk: Actor) => Promise<void>;

/** 맞는 쪽이 공격 반대쪽으로 비켜섰다가 돌아온다 */
async function sidestep(s: Stage, def: Actor, dist = 46) {
  def.trail = true;
  await s.moveTo(def, def.homeX - def.dir * dist, def.y - 10, 150);
  await s.wait(160);
  await s.home(def, 220);
}

const NEGATE_FX: Partial<Record<AbilityId, AbilityFx>> = {
  bunshin: async (s, def) => {
    // 맞은 것은 잔상이었다: 그 자리에 흐린 그림이 남고 본체는 옆에 있다
    def.ghosts.push({ x: def.x, y: def.y, a: 0.8 }, { x: def.x + 8, y: def.y, a: 0.6 }, { x: def.x - 8, y: def.y, a: 0.6 });
    def.x = def.homeX - def.dir * 50;
    await s.tween(320, (k) => {
      def.alpha = 0.4 + 0.6 * k;
    });
    await s.wait(200);
    await s.home(def, 220);
  },
  cutDown: async (s, def) => {
    // 앞으로 살짝 나가 칼로 쳐낸다
    await s.moveTo(def, def.homeX + def.dir * 18, def.y, 90);
    void s.sprite('slash', def.front, def.cy, { w: 96, rot: 1.2 * def.dir, flip: def.dir < 0 });
    void s.sprite('guard', def.front + def.dir * 12, def.cy, { flip: def.dir < 0 });
    await s.wait(260);
    await s.home(def, 180);
  },
  shootDown: async (s, def) => {
    // 날아온 탄을 쏴서 앞에서 터뜨린다
    const fx = def.fireX;
    const fy = def.fireY;
    const mx = fx + def.dir * 70;
    void s.sprite('muzzle', fx, fy, { flip: def.dir < 0 });
    await s.effect(140, (g, k) => drawSprite(g, 'tracer', k * 140, fx + (mx - fx) * k, fy, { rot: def.dir < 0 ? Math.PI : 0 }));
    void s.sprite('explosion_s', mx, fy, { w: 80 });
    await s.wait(380);
  },
  barrier: async (s, def) => {
    await s.sprite('barrier', def.x, def.cy);
  },
};

const REDUCE_FX: Partial<Record<AbilityId, AbilityFx>> = {
  shield: async (s, def) => {
    // 실드에 막혀 공격하는 쪽으로 불꽃이 튄다
    await s.sprite('guard', def.front, def.cy, { w: 100, flip: def.dir < 0 });
  },
};

/** 표에 없는 무효화 능력: 작은 방어막이 공격을 받아낸다 */
const genericNegate: AbilityFx = async (s, def) => {
  await s.sprite('barrier', def.x, def.cy, { w: 120 });
};

/**
 * hitFx: 명중했을 때 맞는 쪽에 터질 이펙트(공격 부품이 무기에 맞게 정한다)
shown: 연타의 타들이 이미 숫자로 보여 주고 체력바를 깎은 피해 합. 0 이면 한 번에 맞는 평범한 명중이다.
 *        0 보다 크면 이미 깎인 만큼은 다시 깎지 않고(체력바는 남은 만큼만 움직인다), 합계를 띄운다
 */
export async function playReaction(s: Stage, atk: Actor, def: Actor, r: ReactionInfo, hitFx: SpriteId, shown = 0) {
  const name = (id: AbilityId) => ABILITIES[id].name;
  switch (r.result) {
    case 'miss':
      s.say(def.side, LINES.dodge);
      void s.popText(def.x, def.cy - 60, 'MISS', '#ffffff');
      await sidestep(s, def);
      return;
    case 'flash':
      s.say(def.side, LINES.dodge);
      void s.popText(def.x, def.cy - 60, '섬광', '#ffffff');
      await sidestep(s, def, 60);
      return;
    case 'negated': {
      const id = r.ability!;
      s.say(def.side, LINES.dodge);
      void s.popText(def.x, def.cy - 60, name(id), ABILITY_COLOR);
      await (NEGATE_FX[id] ?? genericNegate)(s, def, atk);
      return;
    }
    case 'hit': {
      if (r.reducedBy) {
        void s.popText(def.x, def.cy - 78, name(r.reducedBy), ABILITY_COLOR, 18);
        await (REDUCE_FX[r.reducedBy] ?? genericNegate)(s, def, atk);
      }
      s.shake(5, 260);
      void s.sprite(hitFx, def.x, def.cy);
      const rest = r.dmg - shown;
      if (shown === 0) void s.popText(def.x, def.cy - 54, String(r.dmg), '#ffd24a', 26, 900);
      else if (rest > 0) {
        // 연타가 도중에 끝났다: 남은 몫과 합계를 둘 다 띄운다
        void s.popText(def.x, def.cy - 54, String(rest), '#ffd24a', 26, 900);
      }
      // 맞은 쪽: 하얗게 번쩍이며 뒤로 밀렸다가 돌아온다
      const x0 = def.x;
      const gauge = s.setGauge(def.side, 'hp', r.hpAfter, 500);
      await s.tween(260, (k) => {
        def.flash = k < 1 ? Math.abs(Math.sin(k * Math.PI * 3)) : 0;
        def.x = x0 - def.dir * 12 * Math.sin(k * Math.PI);
      });
      await gauge;
      if (r.hpAfter > 0) {
        s.say(def.side, LINES.hit);
        await s.wait(250);
        return;
      }
      // 격추: 여러 번 터진 뒤 사라진다
      s.say(def.side, LINES.down);
      for (let i = 0; i < 3; i++) {
        void s.sprite('explosion_s', def.x + (Math.random() - 0.5) * FIG * 0.6, def.cy + (Math.random() - 0.5) * FIG * 0.6, { w: 84 + i * 12 });
        s.shake(4 + i, 200);
        await s.wait(170);
      }
      // 마지막 큰 폭발이 덮는 동안 사라지고 연기가 남는다
      const boom = s.sprite('explosion_l', def.x, def.cy);
      s.shake(8, 420);
      void s.tween(350, (k) => {
        def.alpha = 1 - EASES.in(k);
      });
      await s.wait(620);
      void s.sprite('smoke', def.x, def.cy - 10, { w: 150 });
      await boom;
      await s.wait(200);
      return;
    }
  }
}
