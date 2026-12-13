/* 마무리 일섬: 화면을 가로로 가르는 한 줄기 빛. 필살 베기의 마지막에 화면 효과로 쓴다 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'slash_finish', w: 512, h: 192, frames: 12, cols: 4, seed: 151 }, function () {
  var F = FX.F();
  // 가로 길이는 0→520 으로 뻗고, 두께는 한 번 부풀었다가 가늘어진다
  var shape = function (wMax, hMax, hMin) {
    return FX.kOut(0, F * 3, 2) + 'var a=k;' + FX.kOut(F * 3, F * 9, 2) + 'var h=' + hMin + '+' + (hMax - hMin) + '*a-' + (hMax - hMin) + '*k;' + FX.kOut(0, F * 2, 3) + '[' + wMax + '*k,h]';
  };
  var l = FX.layer('band');
  var c = FX.group(l);
  FX.rect(c, shape(540, 46, 8));
  FX.fill(c, [0.45, 0.75, 1]);
  FX.opacity(l, FX.life(0, F * 3, F * 8, 70));
  FX.blur(l, 12);
  l = FX.layer('line');
  c = FX.group(l);
  FX.rect(c, shape(530, 12, 2));
  FX.fill(c, [1, 1, 1]);
  FX.opacity(l, FX.life(0, F * 8, F * 11.5));
  FX.disc('flash', [0.85, 0.93, 1], [520, 64], FX.life(F * 2, F * 3, F * 6, 22), 24);
  for (var i = 0; i < 14; i++) {
    var x = FX.range(40, 472);
    var up = i % 2 ? -1 : 1;
    FX.sparks(1, { t0: F * FX.range(1, 4), t1Min: 6, t1Max: 10, distMin: 14, distMax: 40, lenMin: 6, lenMax: 14, width: 2, colors: [[1, 1, 1], [0.7, 0.9, 1]], from: 2, x: x, y: 96, ang0: up > 0 ? 60 : 240, ang1: up > 0 ? 120 : 300 });
  }
  FX.glow(55, 16, 1);
});
