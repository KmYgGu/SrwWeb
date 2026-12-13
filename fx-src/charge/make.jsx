/* 에너지 모으기: 큰 사격 직전. 빛 알갱이가 가운데로 빨려 들고, 고리가 좁혀지며, 마지막에 번쩍인다 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'charge', w: 192, h: 192, frames: 18, cols: 6, seed: 101 }, function () {
  var F = FX.F();
  var C = FX.center();
  for (var i = 0; i < 18; i++) {
    var ang = (i / 18) * Math.PI * 2 + FX.rnd() * 0.3;
    var r0 = FX.range(62, 92);
    var t0 = F * Math.floor(FX.range(0, 9));
    var t1 = t0 + F * 6;
    var col = i % 3 ? [0.6, 0.88, 1] : [1, 1, 1];
    var l = FX.disc('mote_' + i, col, FX.grow2(t0, t1, 7, 2, 1), FX.life(t0, t0 + F * 4, t1));
    FX.tr(l).property('ADBE Position').expression =
      FX.kIn(t0, t1, 2) + 'var d=' + r0 + '*(1-k);[' + C[0] + '+' + Math.cos(ang) + '*d,' + C[1] + '+' + Math.sin(ang) + '*d]';
  }
  FX.ring('ring', [0.5, 0.85, 1], 0, F * 10, 176, 24, 2, 4, F * 8);
  FX.ring('ring2', [0.8, 0.95, 1], F * 5, F * 14, 150, 20, 1.5, 3, F * 12);
  FX.disc('aura', [0.15, 0.55, 1], FX.kIn(0, F * 15, 1.5) + 'var s=10+80*k;[s,s]', 75, 14);
  FX.disc('core', [1, 1, 1], FX.kIn(0, F * 15, 1.5) + 'var s=6+34*k+4*Math.sin(time*40);[s,s]');
  FX.spikes('flare', [0.85, 0.96, 1], 8, 22, F * 14, F * 17, 20, 84, 4, F * 15, F * 17.5);
  FX.disc('burst', [1, 1, 1], FX.grow2(F * 14, F * 16, 30, 90, 2), FX.life(F * 14, F * 15, F * 17.5), 6);
  FX.glow(55, 14, 1);
});
