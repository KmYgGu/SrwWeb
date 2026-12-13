/* 집중선: 바깥에서 가운데로 모이는 선. 컷인 배경과 필살기 강조에 쓴다. 2장마다 바뀌며 반복 재생 */
var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
#include "../lib.jsx"

FX.run({ name: 'focus_lines', w: 320, h: 240, frames: 6, cols: 3, seed: 201 }, function () {
  var l = FX.layer('lines');
  for (var i = 0; i < 44; i++) {
    var ang = (i / 44) * 360 + FX.range(-3, 3);
    var w = FX.range(2, 6);
    var c = FX.group(l);
    // 가운데(0,0)를 향한 가는 쐐기. 길이는 2장마다 바뀐다
    FX.path(c, [[230, -w], [230, w], [70, 0]]);
    FX.fill(c, [1, 1, 1]);
    FX.place(c, [0, 0], ang, 'seedRandom(Math.floor(time*12)*7+' + i + ',true);var s=random(85,118);[s,100]');
    FX.gtr(c).property('ADBE Vector Group Opacity').expression = 'seedRandom(Math.floor(time*12)*11+' + i + ',true);random(35,85)';
  }
  FX.glow(60, 4, 0.5);
});
