/* 주먹 충격: 맨손·건틀릿 같은 타격. 굵은 별 섬광과 사방으로 퍼지는 충격선 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'punch', w: 192, h: 192, frames: 10, cols: 5, seed: 161 }, function () {
  var F = FX.F();
  var l = FX.layer('lines');
  var c = FX.group(l);
  // 짧아지면서 바깥으로 밀려나는 선 16 개(복제기로 22.5도씩)
  FX.rect(c, FX.kOut(0, F * 6, 2) + '[30-18*k,3]', 1.5, FX.kOut(0, F * 6, 3) + '[34+54*k,0]');
  FX.fill(c, [1, 1, 1]);
  FX.repeater(c, 16, 22.5);
  FX.opacity(l, FX.life(0, F * 3, F * 7));
  FX.ring('ring', [1, 0.95, 0.8], 0, F * 6, 20, 172, 8, 1, F);
  FX.ring('ring2', [1, 0.85, 0.5], F, F * 5, 16, 120, 4, 0.5, F * 2);
  FX.spikes('star', [1, 0.94, 0.7], 8, 0, 0, F * 3, 10, 80, 14, F * 2, F * 5);
  FX.sparks(8, { t0: F, t1Min: 6, t1Max: 9, distMin: 40, distMax: 70, lenMin: 8, lenMax: 14, width: 3, colors: [[1, 0.9, 0.5], [1, 1, 1]], from: 12 });
  FX.disc('flash', [1, 1, 0.92], FX.kOut(0, F, 2) + 'var g=k;' + FX.kOut(F, F * 4, 2) + 'var s=70*g-50*k;[s,s]', FX.life(0, F * 1.5, F * 4.5), 4);
  FX.glow(55, 10, 1);
});
