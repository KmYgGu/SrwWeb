/* 미사일: 몸체와 꼬리 불꽃. 머리가 오른쪽. 빛이 아니라 물체라서 투명 배경으로 뽑고 보통 합성으로 그린다 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'missile', w: 128, h: 48, frames: 4, cols: 4, alpha: true, seed: 91 }, function () {
  var l = FX.layer('missile');
  // 위에 있는 그룹이 앞에 그려진다: 머리 → 띠 → 몸체 → 날개 → 불꽃 순으로 넣는다
  var c = FX.group(l);
  FX.ellipse(c, [18, 11]);
  FX.fill(c, [0.9, 0.91, 0.93]);
  FX.place(c, [30, 0]);

  c = FX.group(l);
  FX.rect(c, [5, 11], 0);
  FX.fill(c, [0.85, 0.22, 0.16]);
  FX.place(c, [14, 0]);

  c = FX.group(l);
  FX.rect(c, [48, 11], 3);
  FX.fill(c, [0.66, 0.69, 0.74]);
  FX.place(c, [6, 0]);

  c = FX.group(l);
  FX.rect(c, [48, 3], 1);
  FX.fill(c, [0.84, 0.86, 0.9]);
  FX.place(c, [6, -3]);

  c = FX.group(l);
  FX.path(c, [[-18, -5], [-8, -5], [-22, -13], [-26, -13]]);
  FX.path(c, [[-18, 5], [-8, 5], [-22, 13], [-26, 13]]);
  FX.fill(c, [0.42, 0.45, 0.5]);

  var flame = function (rgb, w, h, salt) {
    var g = FX.group(l);
    var L = 'seedRandom(Math.floor(time*24)+' + salt + ',true);var L=random(' + w[0] + ',' + w[1] + ');';
    FX.ellipse(g, L + '[L,' + h + ']');
    FX.fill(g, rgb);
    FX.place(g, L + '[-18-L/2+3,0]');
  };
  flame([1, 1, 0.85], [10, 16], 5, 4);
  flame([1, 0.78, 0.3], [18, 30], 9, 4);
  flame([1, 0.45, 0.15], [26, 40], 11, 4);
  FX.glow(80, 6, 0.8);
});
