/*
 * 이펙트 제작 공용 함수(After Effects 2021 ExtendScript, ES3).
 * 각 이펙트의 make.jsx 가 HERE 를 정한 뒤 #include 하고 FX.run(설정, 짓기) 를 부른다.
 *
 *   var HERE = File($.fileName).parent.fsName.replace(/\\/g, '/');
 *   #include "../lib.jsx"
 *   FX.run({ name: 'hit_spark', w: 128, h: 128, frames: 9, cols: 3 }, function (c) { ... });
 *
 * 설정: name, w, h(컴포지션 크기 = 시트 한 칸), frames, fps(기본 24), cols(시트 가로 칸 수),
 *       alpha(true 면 투명 배경으로 렌더. 기본은 검은 배경 = 게임에서 더하기 합성),
 *       crop({ w, h, x, y }: 렌더 뒤 잘라 낼 영역. 가로로 이어 붙이는 빔 몸통처럼 넓게 그리고 가운데만 쓸 때)
 * 결과: <이펙트 폴더>/<name>.aep, frames/<name>.avi, frames/meta.json(build.ps1 이 읽는다)
 *
 * 한글이 들어 있으므로 UTF-8 BOM 으로 저장한다.
 */

var FX = (function () {
  var seed = 1;
  var F = 1 / 24;
  var cx = 64;
  var cy = 64;

  function rnd() {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  }
  function range(a, b) {
    return a + (b - a) * rnd();
  }

  /* ---- 식(expression) 조각 ---- */

  /** a~b 초를 k(0→1)로. p 가 클수록 시작이 빠르고 끝이 느리다 */
  function kOut(a, b, p) {
    return 'var k=Math.min(Math.max((time-' + a + ')/' + Math.max(1e-4, b - a) + ',0),1);k=1-Math.pow(1-k,' + (p || 2) + ');';
  }
  /** a~b 초를 k(0→1)로. 끝이 빠르다 */
  function kIn(a, b, p) {
    return 'var k=Math.min(Math.max((time-' + a + ')/' + Math.max(1e-4, b - a) + ',0),1);k=Math.pow(k,' + (p || 2) + ');';
  }
  /** t0 전에는 0, t0~t1 은 100, t1~t2 동안 사라짐 */
  function life(t0, t1, t2, peak) {
    var v = peak === undefined ? 100 : peak;
    return 'time<' + t0 + '?0:(time<' + t1 + '?' + v + ':linear(time,' + t1 + ',' + t2 + ',' + v + ',0))';
  }
  /** 값 v0→v1 을 kOut 으로 */
  function grow(t0, t1, v0, v1, p) {
    return kOut(t0, t1, p) + v0 + '+(' + (v1 - v0) + ')*k';
  }
  function grow2(t0, t1, v0, v1, p) {
    return kOut(t0, t1, p) + 'var s=' + v0 + '+(' + (v1 - v0) + ')*k;[s,s]';
  }
  /** 프레임마다 다른 난수(반복 재생용 깜빡임) */
  function flicker(lo, hi, salt) {
    return 'seedRandom(Math.floor(time*24)+' + (salt || 0) + ',true);random(' + lo + ',' + hi + ')';
  }

  /* ---- 레이어와 셰이프 ---- */

  var comp = null;

  function layer(name, x, y) {
    var l = comp.layers.addShape();
    l.name = name;
    l.property('ADBE Transform Group').property('ADBE Position').setValue([x === undefined ? cx : x, y === undefined ? cy : y]);
    return l;
  }
  function tr(l) {
    return l.property('ADBE Transform Group');
  }
  /** 값(숫자)이나 식(문자열) */
  function opacity(l, v) {
    setOrExpr(tr(l).property('ADBE Opacity'), v);
  }
  /** 셰이프 레이어(또는 그룹의 내용)에 그룹 하나를 더하고 그 내용을 돌려준다 */
  function group(parent) {
    var root = parent.property('ADBE Root Vectors Group') || parent;
    var g = root.addProperty('ADBE Vector Group');
    return g.property('ADBE Vectors Group');
  }
  function gtr(cts) {
    return cts.parentProperty.property('ADBE Vector Transform Group');
  }
  function setOrExpr(prop, v) {
    if (typeof v === 'string') prop.expression = v;
    else prop.setValue(v);
  }
  function ellipse(cts, size) {
    setOrExpr(cts.addProperty('ADBE Vector Shape - Ellipse').property('ADBE Vector Ellipse Size'), size);
  }
  function rect(cts, size, round, pos) {
    var r = cts.addProperty('ADBE Vector Shape - Rect');
    setOrExpr(r.property('ADBE Vector Rect Size'), size);
    if (round) r.property('ADBE Vector Rect Roundness').setValue(round);
    if (pos) setOrExpr(r.property('ADBE Vector Rect Position'), pos);
  }
  /** type 1 별, 2 다각형 */
  function star(cts, type, points, outer, inner, rot) {
    var s = cts.addProperty('ADBE Vector Shape - Star');
    s.property('ADBE Vector Star Type').setValue(type);
    s.property('ADBE Vector Star Points').setValue(points);
    setOrExpr(s.property('ADBE Vector Star Outer Radius'), outer);
    if (type === 1) setOrExpr(s.property('ADBE Vector Star Inner Radius'), inner);
    if (rot !== undefined) setOrExpr(s.property('ADBE Vector Star Rotation'), rot);
  }
  /** 꼭짓점 목록으로 만든 패스 */
  function path(cts, pts, closed, inT, outT) {
    var sh = new Shape();
    sh.vertices = pts;
    sh.closed = closed !== false;
    if (inT) sh.inTangents = inT;
    if (outT) sh.outTangents = outT;
    cts.addProperty('ADBE Vector Shape - Group').property('ADBE Vector Shape').setValue(sh);
  }
  function fill(cts, rgb, op) {
    var f = cts.addProperty('ADBE Vector Graphic - Fill');
    f.property('ADBE Vector Fill Color').setValue([rgb[0], rgb[1], rgb[2], 1]);
    if (op !== undefined) setOrExpr(f.property('ADBE Vector Fill Opacity'), op);
    return f;
  }
  function stroke(cts, rgb, width, op) {
    var s = cts.addProperty('ADBE Vector Graphic - Stroke');
    s.property('ADBE Vector Stroke Color').setValue([rgb[0], rgb[1], rgb[2], 1]);
    setOrExpr(s.property('ADBE Vector Stroke Width'), width);
    s.property('ADBE Vector Stroke Line Cap').setValue(2);
    if (op !== undefined) setOrExpr(s.property('ADBE Vector Stroke Opacity'), op);
    return s;
  }
  function trim(cts, start, end, offset) {
    var t = cts.addProperty('ADBE Vector Filter - Trim');
    setOrExpr(t.property('ADBE Vector Trim Start'), start);
    setOrExpr(t.property('ADBE Vector Trim End'), end);
    if (offset !== undefined) t.property('ADBE Vector Trim Offset').setValue(offset);
  }
  /** 그룹(내용 cts)의 위치·회전·크기 */
  function place(cts, pos, rot, scale) {
    var t = gtr(cts);
    if (pos !== undefined) setOrExpr(t.property('ADBE Vector Position'), pos);
    if (rot !== undefined) setOrExpr(t.property('ADBE Vector Rotation'), rot);
    if (scale !== undefined) setOrExpr(t.property('ADBE Vector Scale'), scale);
  }
  /** 조정 레이어 하나(아래 레이어 전체에 효과를 건다) */
  function adjust(name) {
    var l = comp.layers.addSolid([1, 1, 1], name, comp.width, comp.height, 1);
    l.adjustmentLayer = true;
    return l;
  }
  function repeater(cts, copies, rotation, position) {
    var r = cts.addProperty('ADBE Vector Filter - Repeater');
    r.property('ADBE Vector Repeater Copies').setValue(copies);
    var t = r.property('ADBE Vector Repeater Transform');
    if (rotation !== undefined) t.property('ADBE Vector Repeater Rotation').setValue(rotation);
    t.property('ADBE Vector Repeater Position').setValue(position || [0, 0]);
  }

  /* ---- 효과 ---- */

  function addFx(l, name, values) {
    var fx = l.property('ADBE Effect Parade').addProperty(name);
    for (var k in values) {
      var p = fx.property(name + '-' + k);
      setOrExpr(p, values[k]);
    }
    return fx;
  }
  function blur(l, amount, dims) {
    // '가장자리 픽셀 반복'은 켜지 않는다(켜면 둥근 빛이 네모로 잘린다)
    // dims: 1 가로세로, 2 가로만, 3 세로만
    return addFx(l, 'ADBE Gaussian Blur 2', { '0001': amount, '0002': dims || 1 });
  }
  /** 일렁이는 가장자리(불꽃·연기) */
  function turbulent(l, amount, size, speed) {
    return addFx(l, 'ADBE Turbulent Displace', { '0002': amount, '0003': size, '0006': 'time*' + (speed || 360) });
  }
  /** 전체에 거는 빛 번짐(조정 레이어) */
  function glow(threshold, radius, intensity) {
    var l = comp.layers.addSolid([1, 1, 1], 'glow', comp.width, comp.height, 1);
    l.adjustmentLayer = true;
    addFx(l, 'ADBE Glo2', { '0002': threshold, '0003': radius, '0004': intensity });
    return l;
  }
  /** 아래 레이어 전체를 일렁이게(조정 레이어) */
  function turbulentAll(amount, size, speed) {
    var l = comp.layers.addSolid([1, 1, 1], 'turbulent', comp.width, comp.height, 1);
    l.adjustmentLayer = true;
    turbulent(l, amount, size, speed);
    return l;
  }

  /* ---- 자주 쓰는 조합 ---- */

  /** 빛나는 원. size·op 는 값이나 식 */
  function disc(name, rgb, size, op, blurAmt, x, y) {
    var l = layer(name, x, y);
    var c = group(l);
    ellipse(c, size);
    fill(c, rgb);
    if (op !== undefined) opacity(l, op);
    if (blurAmt) blur(l, blurAmt);
    return l;
  }
  /** 퍼지는 고리 */
  function ring(name, rgb, t0, t1, s0, s1, w0, w1, holdUntil) {
    var l = layer(name);
    var c = group(l);
    ellipse(c, grow2(t0, t1, s0, s1, 3));
    stroke(c, rgb, grow(t0, t1, w0, w1, 2));
    opacity(l, life(t0, holdUntil, t1));
    return l;
  }
  /** 가시 섬광(아주 뾰족한 별) */
  function spikes(name, rgb, points, rot, t0, t1, r0, r1, inner, f0, f1) {
    var l = layer(name);
    var c = group(l);
    star(c, 1, points, grow(t0, t1, r0, r1, 3), inner, rot);
    fill(c, rgb);
    opacity(l, life(t0, f0, f1));
    return l;
  }
  /**
   * 사방(또는 한쪽)으로 튀는 불꽃 n 개.
   * o: { t0, t1Min, t1Max, distMin, distMax, lenMin, lenMax, width, colors, from(시작 반지름), ang0, ang1(도, 기본 0~360), x, y }
   */
  function sparks(n, o) {
    var a0 = o.ang0 === undefined ? 0 : o.ang0;
    var a1 = o.ang1 === undefined ? 360 : o.ang1;
    for (var i = 0; i < n; i++) {
      var ang = a0 + ((i + 0.5) / n) * (a1 - a0) + (rnd() - 0.5) * ((a1 - a0) / n) * 0.9;
      var dist = range(o.distMin, o.distMax);
      var len = range(o.lenMin, o.lenMax);
      var t0 = o.t0 + F * Math.floor(rnd() * 2);
      var t1 = F * Math.round(range(o.t1Min, o.t1Max));
      var l = layer('spark_' + i, o.x, o.y);
      var c = group(l);
      rect(c, [len, o.width || 3], (o.width || 3) / 2);
      fill(c, o.colors[Math.floor(rnd() * o.colors.length)]);
      tr(l).property('ADBE Rotate Z').setValue(ang);
      var rad = (ang * Math.PI) / 180;
      var px = o.x === undefined ? cx : o.x;
      var py = o.y === undefined ? cy : o.y;
      tr(l).property('ADBE Position').expression =
        kOut(t0, t1, 3) + 'var d=' + (o.from || 6) + '+' + dist + '*k;[' + px + '+' + Math.cos(rad) + '*d,' + py + '+' + Math.sin(rad) + '*d]';
      tr(l).property('ADBE Scale').expression = kOut(t0, t1, 1) + '[100-80*k,100]';
      opacity(l, life(t0, t0 + (t1 - t0) * 0.45, t1));
    }
  }
  /**
   * 만화풍 불덩이: 겹친 원들이 부풀었다가 줄어들고, 가장자리가 일렁인다.
   * o: { n, spread(흩어짐 반지름), size(원 하나 최대 지름), t0, peak, end, colors(바깥→안쪽 3색), rise(위로 떠오름 px) }
   */
  function fireball(prefix, o) {
    var layers = [];
    var cols = o.colors;
    for (var tier = 0; tier < 3; tier++) {
      for (var i = 0; i < o.n; i++) {
        var a = rnd() * Math.PI * 2;
        var r = o.spread * Math.sqrt(rnd()) * (1 - tier * 0.3);
        var x = cx + Math.cos(a) * r;
        var y = cy + Math.sin(a) * r * 0.85;
        var sz = o.size * range(0.55, 1) * (1 - tier * 0.28);
        var t0 = o.t0 + F * Math.floor(rnd() * 3);
        var pk = o.peak + F * Math.floor(rnd() * 3);
        var l = layer(prefix + '_' + tier + '_' + i, x, y);
        var c = group(l);
        ellipse(c, kOut(t0, pk, 3) + 'var g=k;' + kIn(pk, o.end, 2) + 'var s=' + sz + '*g*(1-0.75*k);[s,s]');
        fill(c, cols[tier]);
        tr(l).property('ADBE Position').expression = kOut(t0, o.end, 2) + '[' + x + ',' + y + '-' + (o.rise || 0) + '*k]';
        opacity(l, life(t0, pk + (o.end - pk) * 0.3, o.end));
        layers.push(l);
      }
    }
    return layers;
  }

  /* ---- 실행 ---- */

  function writeMeta(dir, cfg) {
    var f = new File(dir + '/meta.json');
    f.encoding = 'UTF-8';
    f.open('w');
    var crop = cfg.crop ? '{"w":' + cfg.crop.w + ',"h":' + cfg.crop.h + ',"x":' + cfg.crop.x + ',"y":' + cfg.crop.y + '}' : 'null';
    f.write('{"name":"' + cfg.name + '","cols":' + cfg.cols + ',"alpha":' + (cfg.alpha ? 'true' : 'false') + ',"crop":' + crop + '}');
    f.close();
  }
  function logError(dir, e) {
    try {
      var f = new File(dir + '/error.txt');
      f.encoding = 'UTF-8';
      f.open('w');
      f.write(e.toString() + ' (line ' + e.line + ')');
      f.close();
    } catch (e2) {}
  }

  function run(cfg, build) {
    var dir = HERE + '/frames';
    if (!Folder(dir).exists) Folder(dir).create();
    app.beginSuppressDialogs();
    try {
      var fps = cfg.fps || 24;
      F = 1 / fps;
      seed = cfg.seed || 7;
      comp = app.project.items.addComp(cfg.name, cfg.w, cfg.h, 1, cfg.frames / fps, fps);
      comp.bgColor = [0, 0, 0];
      cx = cfg.w / 2;
      cy = cfg.h / 2;
      build(comp);
      try {
        app.project.save(new File(HERE + '/' + cfg.name + '.aep'));
      } catch (e) {}
      var om = app.project.renderQueue.items.add(comp).outputModule(1);
      if (cfg.alpha) {
        var t = om.templates;
        for (var i = 0; i < t.length; i++) if (/알파 포함 무손실|Lossless with Alpha/.test(t[i])) om.applyTemplate(t[i]);
      }
      om.file = new File(dir + '/' + cfg.name + '.avi');
      writeMeta(dir, cfg);
      app.project.renderQueue.render();
    } catch (e) {
      logError(dir, e);
    }
    app.endSuppressDialogs(false);
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
    app.quit();
  }

  return {
    run: run,
    rnd: rnd,
    range: range,
    F: function () {
      return F;
    },
    center: function () {
      return [cx, cy];
    },
    kOut: kOut,
    kIn: kIn,
    life: life,
    grow: grow,
    grow2: grow2,
    flicker: flicker,
    layer: layer,
    tr: tr,
    opacity: opacity,
    group: group,
    gtr: gtr,
    ellipse: ellipse,
    rect: rect,
    star: star,
    path: path,
    fill: fill,
    stroke: stroke,
    trim: trim,
    place: place,
    adjust: adjust,
    repeater: repeater,
    addFx: addFx,
    blur: blur,
    turbulent: turbulent,
    turbulentAll: turbulentAll,
    glow: glow,
    disc: disc,
    ring: ring,
    spikes: spikes,
    sparks: sparks,
    fireball: fireball,
  };
})();
