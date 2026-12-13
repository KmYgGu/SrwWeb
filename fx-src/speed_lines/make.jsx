/* 가로 유선: 돌진·비행 중 화면 전체에 겹치는 속도선. 왼쪽으로 흐른다(게임이 방향에 맞게 뒤집는다). 반복 재생 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'speed_lines', w: 320, h: 240, frames: 6, cols: 3, seed: 191 }, function () {
  // 선 하나가 한 바퀴(6장 = 1/4초)에 자기 주기(화면 폭 + 길이)만큼 움직여야 이음매가 없다
  for (var i = 0; i < 24; i++) {
    var len = Math.round(FX.range(50, 190));
    var y = Math.round(FX.range(8, 232));
    var period = 320 + len;
    var x0 = Math.round(FX.range(0, period));
    var l = FX.layer('line_' + i, 0, 0);
    var c = FX.group(l);
    FX.rect(c, [len, FX.range(1.2, 2.8)], 1);
    FX.fill(c, [1, 1, 1]);
    FX.tr(l).property('ADBE Position').expression = '[' + (320 + len / 2) + '-((' + x0 + '+' + period + '*time*4)%' + period + '),' + y + ']';
    FX.opacity(l, Math.round(FX.range(30, 80)));
  }
  FX.glow(60, 4, 0.5);
});
