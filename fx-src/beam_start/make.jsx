/* 굵은 빔의 시작(총구): 빔이 나가는 동안 총구에서 계속 번쩍인다. 반복 재생 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'beam_start', w: 192, h: 192, frames: 8, cols: 4, seed: 111 }, function () {
  FX.disc('aura', [0.15, 0.55, 1], 'seedRandom(Math.floor(time*24)+1,true);var s=random(96,112);[s,s]', FX.flicker(60, 85, 2), 14);
  // 8 갈래 별은 45도마다 같은 모양이다. 한 바퀴(8장 = 1/3초)에 90도 돌아야 이음매가 없다
  var l = FX.layer('spikes');
  var c = FX.group(l);
  FX.star(c, 1, 8, FX.flicker(56, 82, 3), 5, 'time*270');
  FX.fill(c, [0.7, 0.9, 1]);
  l = FX.layer('streak');
  c = FX.group(l);
  FX.ellipse(c, 'seedRandom(Math.floor(time*24)+4,true);[random(150,184),6]');
  FX.fill(c, [1, 1, 1]);
  FX.opacity(l, 85);
  l = FX.layer('streak_v');
  c = FX.group(l);
  FX.ellipse(c, [5, 64]);
  FX.fill(c, [0.8, 0.95, 1]);
  FX.opacity(l, 45);
  FX.disc('core', [1, 1, 1], 'seedRandom(Math.floor(time*24)+5,true);var s=random(40,52);[s,s]');
  FX.glow(55, 14, 1);
});
