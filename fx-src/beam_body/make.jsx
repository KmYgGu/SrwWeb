/*
 * 굵은 빔의 몸통: 가로로 이어 붙여 길게 쓰는 조각(128×96). 반복 재생.
 * 이음매가 없게 하려고 세 배 넓게(384) 그리고 가운데 128 만 잘라 쓴다.
 * 모든 무늬의 가로 주기는 128 의 약수, 시간 주기는 8장(1/3초)이다.
 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'beam_body', w: 384, h: 96, frames: 8, cols: 2, seed: 121, crop: { w: 128, h: 96, x: 128, y: 0 } }, function () {
  function band(name, rgb, h, op, vblur) {
    var l = FX.layer(name);
    var c = FX.group(l);
    FX.rect(c, [440, h], h / 2);
    FX.fill(c, rgb);
    FX.opacity(l, op);
    if (vblur) FX.blur(l, vblur, 3);
    return l;
  }
  band('outer', [0.2, 0.55, 1], 62, 60, 10);
  band('mid', [0.5, 0.84, 1], 38, 90, 3);
  // 흐르는 결: 128 마다 세 개씩, 한 바퀴에 128 만큼 나아간다(초당 384)
  for (var row = 0; row < 2; row++) {
    for (var n = -1; n < 4; n++) {
      for (var j = 0; j < 3; j++) {
        var base = n * 128 + j * (128 / 3) + row * 20;
        var y = row ? 9 : -9;
        var l = FX.layer('flow_' + row + '_' + n + '_' + j);
        var c = FX.group(l);
        FX.rect(c, [26, 3], 1.5);
        FX.fill(c, [0.9, 0.98, 1]);
        FX.tr(l).property('ADBE Position').expression = '[' + base + '+(time*384)%128,48+' + y + ']';
        FX.opacity(l, 70);
      }
    }
  }
  band('core', [0.85, 0.96, 1], 12, FX.flicker(80, 100, 1));
  band('hot', [1, 1, 1], 4, 100);
  var warp = FX.adjust('wave');
  // 물결 폭 64(128 의 약수), 속력 초당 3 주기 = 8장에 한 주기
  FX.addFx(warp, 'ADBE Wave Warp', { '0002': 3, '0003': 64, '0004': 90, '0005': 3 });
  FX.glow(75, 10, 0.6);
});
