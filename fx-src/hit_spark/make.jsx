/* 실탄 피격 불꽃: 발칸·기관포 같은 실탄이 맞았을 때. 짧고 노랗게 번쩍인다 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'hit_spark', w: 128, h: 128, frames: 9, cols: 3, seed: 11 }, function () {
  var F = FX.F();
  FX.sparks(11, { t0: 0, t1Min: 5, t1Max: 8, distMin: 26, distMax: 50, lenMin: 8, lenMax: 16, width: 2.5, colors: [[1, 1, 1], [1, 0.9, 0.5], [1, 0.7, 0.3]], from: 4 });
  FX.spikes('spikes', [1, 0.9, 0.55], 6, 15, 0, F * 3, 8, 48, 3, F, F * 5);
  FX.spikes('spikes2', [1, 1, 1], 4, 45, 0, F * 2, 6, 30, 2.5, F, F * 4);
  FX.disc('flash', [1, 1, 0.85], FX.kOut(0, F, 2) + 'var g=k;' + FX.kOut(F, F * 5, 2) + 'var s=34*g-34*k;[s,s]', FX.life(0, F * 2, F * 5), 2);
  FX.glow(55, 8, 1);
});
