/* 굵은 빔의 끝: 빔이 상대에게 닿아 부서지며 튀는 자리. 반복 재생 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'beam_end', w: 192, h: 192, frames: 8, cols: 4, seed: 131 }, function () {
  FX.disc('aura', [0.15, 0.55, 1], 'seedRandom(Math.floor(time*24)+1,true);var s=random(110,130);[s,s]', 70, 16);
  var l = FX.layer('spikes');
  var c = FX.group(l);
  FX.star(c, 1, 10, FX.flicker(60, 92, 2), 5, FX.flicker(0, 36, 3));
  FX.fill(c, [0.75, 0.92, 1]);
  l = FX.layer('spikes2');
  c = FX.group(l);
  FX.star(c, 1, 6, FX.flicker(40, 70, 4), 4, FX.flicker(0, 60, 5));
  FX.fill(c, [1, 1, 1]);
  // 튀는 물방울: 프레임마다 다른 자리
  for (var i = 0; i < 10; i++) {
    l = FX.layer('drop_' + i);
    c = FX.group(l);
    FX.ellipse(c, [5, 5]);
    FX.fill(c, i % 2 ? [1, 1, 1] : [0.6, 0.88, 1]);
    FX.tr(l).property('ADBE Position').expression =
      'seedRandom(Math.floor(time*24)*13+' + i + ',true);var a=random(0,Math.PI*2);var d=random(30,80);[96+Math.cos(a)*d,96+Math.sin(a)*d]';
  }
  FX.disc('core', [1, 1, 1], 'seedRandom(Math.floor(time*24)+6,true);var s=random(48,62);[s,s]');
  FX.glow(55, 14, 1);
});
