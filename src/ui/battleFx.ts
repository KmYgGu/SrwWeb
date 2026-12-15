/**
 * 실제 전투의 공방 결과를 연출 재생기(fx/scene)가 읽는 모양으로 옮긴다.
 * 결과는 이미 규칙이 정했다. 여기서는 그 결과를 순서대로 늘어놓을 뿐이다.
 */
import { ABILITIES } from '../core/abilities';
import type { StrikeEvent } from '../core/exchange';
import type { GameState, Side, Unit } from '../core/types';
import { playBattle, type SceneStrike } from '../fx/scene';
import { FX_DATA, facingOf, muzzleOf, scriptFor, weaponMuzzleOf } from '../fx/scripts';
import type { ActorSetup, Place, SideKey } from '../fx/stage';
import { ME } from './session';

/** 공방 직전의 HP·EN. 규칙이 상태를 바꾸기 전에 받아 둔다 */
export type Before = { hp: number; en: number }[];

/** 아군은 오른쪽, 상대는 왼쪽 */
const keyOf = (side: Side): SideKey => (side === ME ? 'R' : 'L');

const actorOf = (u: Unit, b: { hp: number; en: number }): ActorSetup => ({
  name: u.def.name,
  image: `${import.meta.env.BASE_URL}units/${u.def.id}.png`,
  portrait: `${import.meta.env.BASE_URL}portraits/${u.pilot.id}.png`,
  unitId: u.def.id,
  facing: facingOf(FX_DATA, u.def.id),
  muzzle: muzzleOf(FX_DATA, u.def.id),
  air: u.def.moveClass === 'air',
  hp: b.hp,
  maxHp: u.def.hp,
  en: b.en,
  maxEn: u.def.en,
});

/** 배경: 둘 다 공중이면 하늘, 아니면 맞는 쪽이 선 지형(지상 유닛이 땅에 서 있어야 하므로) */
function placeOf(game: GameState, defender: Unit, attacker: Unit): Place {
  if (attacker.def.moveClass === 'air' && defender.def.moveClass === 'air') return 'air';
  const ground = defender.def.moveClass === 'air' ? attacker : defender;
  return game.grid[ground.pos.y][ground.pos.x];
}

export async function playExchangeFx(game: GameState, attacker: Side, events: StrikeEvent[], before: Before) {
  const hp = before.map((b) => b.hp);
  const strikes: SceneStrike[] = events.map((ev) => {
    const by = (ev.by === 0 ? attacker : 1 - attacker) as Side;
    const target = (1 - by) as Side;
    const u = game.units[by];
    const w = u.def.weapons.find((x) => x.name === ev.weapon)!;
    if (ev.result === 'hit') hp[target] = Math.max(0, hp[target] - ev.dmg);
    return {
      from: keyOf(by),
      weapon: ev.weapon,
      steps: scriptFor(FX_DATA, u.def.id, w),
      muzzle: weaponMuzzleOf(FX_DATA, u.def.id, ev.weapon),
      opener: ev.firstStrike ? ABILITIES[ev.firstStrike].name : undefined,
      reaction: { result: ev.result, dmg: ev.dmg, ability: ev.ability, reducedBy: ev.reducedBy, hpAfter: hp[target] },
    };
  });
  const units = game.units;
  const meSide = ME as Side;
  const foeSide = (1 - ME) as Side;
  const host = document.createElement('div');
  host.className = 'fx-host';
  document.body.appendChild(host);
  try {
    await playBattle(host, {
      left: actorOf(units[foeSide], before[foeSide]),
      right: actorOf(units[meSide], before[meSide]),
      place: placeOf(game, units[1 - attacker], units[attacker]),
      strikes,
      enAfter: { L: units[foeSide].en, R: units[meSide].en },
    }).done;
  } finally {
    host.remove();
  }
}
