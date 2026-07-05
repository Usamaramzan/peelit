window.PeelIt = window.PeelIt || {};

/*
 * game.js - main loop, state machine, input, layout and rendering.
 *
 * Design-space canvas is fixed at 720x1280 (9:16 portrait). Everything is
 * drawn in that coordinate space; resize() only changes how it's scaled
 * onto the real screen (letterboxing), so gameplay math never needs to
 * know about the device's actual resolution.
 */
PeelIt.Game = (function () {
  'use strict';

  var DESIGN_W = 720, DESIGN_H = 1280;
  var SCENE_RECT = { x: 40, y: 150, w: 640, h: 740 };
  var TRAY_RECT = { x: 20, y: 960, w: 680, h: 260 };

  var canvas, ctx, frame;
  var lastTs = 0, time = 0;
  var dpr = 1;

  var gameState = 'boot'; // boot | select | playing | complete
  var currentLevelIndex = 0;
  var currentLevel = null;
  var stickers = []; // Sticker instances for the active level
  var placedCount = 0;
  var activeDrag = null;
  var lastPointerPos = null;
  var hintActive = false;
  var parallax = { x: 0, y: 0 };
  var completeT = 0;
  var completePanelShown = false;
  var confettiPalette = ['#FF8FB3', '#FFD8A8', '#8FB3FF', '#B7F0C1', '#FFF3B0'];

  // ---- DOM references ---------------------------------------------------
  var el = {};

  function cacheDom() {
    el.frame = document.getElementById('frame');
    el.canvas = document.getElementById('game-canvas');
    el.muteBtn = document.getElementById('mute-btn');
    el.selectScreen = document.getElementById('screen-select');
    el.levelGrid = document.getElementById('level-grid');
    el.completeScreen = document.getElementById('screen-complete');
    el.completeTitle = document.getElementById('complete-title');
    el.completeStars = document.getElementById('complete-stars');
    el.nextBtn = document.getElementById('next-btn');
    el.replayBtn = document.getElementById('replay-btn');
    el.menuBtn = document.getElementById('menu-btn');
    el.topBar = document.getElementById('top-bar');
    el.levelName = document.getElementById('level-name');
    el.backBtn = document.getElementById('back-btn');
  }

  // ---- bootstrap ----------------------------------------------------------
  function init() {
    cacheDom();
    canvas = el.canvas;
    ctx = canvas.getContext('2d');
    frame = el.frame;

    PeelIt.SDK.init(function () {
      PeelIt.Save.load();
      PeelIt.Audio.setMuted(PeelIt.Save.get().muted);
      updateMuteBtn();
      PeelIt.SDK.gameReady();

      wireUi();
      resize();
      window.addEventListener('resize', resize);
      window.addEventListener('orientationchange', resize);

      showLevelSelect();
      requestAnimationFrame(tick);
    });
  }

  function wireUi() {
    el.muteBtn.addEventListener('click', function () {
      var muted = PeelIt.Save.toggleMute();
      PeelIt.Audio.setMuted(muted);
      updateMuteBtn();
    });
    el.backBtn.addEventListener('click', showLevelSelect);
    el.menuBtn.addEventListener('click', showLevelSelect);
    el.replayBtn.addEventListener('click', function () { startLevel(currentLevelIndex); });
    el.nextBtn.addEventListener('click', function () {
      if (currentLevelIndex + 1 < PeelIt.Levels.count()) {
        startLevel(currentLevelIndex + 1);
      } else {
        showLevelSelect();
      }
    });

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
  }

  function updateMuteBtn() {
    el.muteBtn.textContent = PeelIt.Save.get().muted ? '🔇' : '🔊';
  }

  // ---- responsive letterboxing -------------------------------------------
  function resize() {
    var maxW = window.innerWidth, maxH = window.innerHeight;
    var scale = Math.min(maxW / DESIGN_W, maxH / DESIGN_H);
    var cssW = Math.floor(DESIGN_W * scale);
    var cssH = Math.floor(DESIGN_H * scale);

    frame.style.width = cssW + 'px';
    frame.style.height = cssH + 'px';

    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(DESIGN_W * dpr);
    canvas.height = Math.floor(DESIGN_H * dpr);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function toDesignCoords(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) * (DESIGN_W / rect.width),
      y: (clientY - rect.top) * (DESIGN_H / rect.height)
    };
  }

  // ---- level select screen ------------------------------------------------
  function showLevelSelect() {
    gameState = 'select';
    el.selectScreen.classList.add('visible');
    el.completeScreen.classList.remove('visible');
    el.topBar.classList.remove('visible');
    buildLevelGrid();
  }

  function buildLevelGrid() {
    var save = PeelIt.Save.get();
    el.levelGrid.innerHTML = '';
    PeelIt.Levels.LEVELS.forEach(function (lvl, i) {
      var locked = i > save.unlockedIndex;
      var card = document.createElement('button');
      card.className = 'level-card' + (locked ? ' locked' : '');
      card.disabled = locked;

      var thumb = document.createElement('div');
      thumb.className = 'level-thumb';
      thumb.style.background = 'linear-gradient(160deg,' + lvl.bg.top + ',' + lvl.bg.bottom + ')';
      thumb.textContent = locked ? '🔒' : levelEmoji(lvl.id);
      card.appendChild(thumb);

      var label = document.createElement('div');
      label.className = 'level-label';
      label.textContent = lvl.name;
      card.appendChild(label);

      var stars = document.createElement('div');
      stars.className = 'level-stars';
      var earned = save.stars[lvl.id] || 0;
      for (var s = 0; s < 3; s++) {
        stars.appendChild(makeStarSpan(s < earned));
      }
      card.appendChild(stars);

      if (!locked) card.addEventListener('click', function () { startLevel(i); });
      el.levelGrid.appendChild(card);
    });
  }

  function levelEmoji(id) {
    var map = {
      'boba-tea': '🧋', 'smiling-cat': '🐱', 'birthday-cake': '🎂', 'rainbow': '🌈',
      'sneaker': '👟', 'donut': '🍩', 'sunflower': '🌻', 'gaming-controller': '🎮',
      'ice-cream-sundae': '🍨', 'planet': '🪐', 'butterfly': '🦋', 'aquarium': '🐠'
    };
    return map[id] || '✨';
  }

  function makeStarSpan(filled) {
    var s = document.createElement('span');
    s.className = 'star' + (filled ? ' filled' : '');
    s.textContent = '★';
    return s;
  }

  // ---- level lifecycle ------------------------------------------------------
  function startLevel(index) {
    currentLevelIndex = index;
    currentLevel = PeelIt.Levels.get(index);
    placedCount = 0;
    activeDrag = null;
    completeT = 0;
    completePanelShown = false;
    parallax.x = 0; parallax.y = 0;

    stickers = currentLevel.stickers.map(function (def) {
      var s = new PeelIt.Sticker.Sticker(def, currentLevel.id);
      s.targetX = SCENE_RECT.x + def.tx * SCENE_RECT.w;
      s.targetY = SCENE_RECT.y + def.ty * SCENE_RECT.h;
      s.foil = PeelIt.Save.hasFoil(currentLevel.id);
      return s;
    }).sort(function (a, b) { return a.z - b.z; });

    layoutTray();

    PeelIt.Particles.clear();

    hintActive = (index === 0 && !PeelIt.Save.get().seenHint);

    gameState = 'playing';
    el.selectScreen.classList.remove('visible');
    el.completeScreen.classList.remove('visible');
    el.topBar.classList.add('visible');
    el.levelName.textContent = currentLevel.name;
  }

  function layoutTray() {
    var resting = stickers.filter(function (s) { return s.state === 'tray'; });
    var count = resting.length;
    if (count === 0) return;
    var usableW = TRAY_RECT.w * 0.92;
    var spacing = Math.min(150, usableW / count);
    var rowW = spacing * count;
    var startX = TRAY_RECT.x + (TRAY_RECT.w - rowW) / 2 + spacing / 2;
    resting.forEach(function (s, i) {
      s.trayX = startX + i * spacing;
      s.trayY = TRAY_RECT.y + TRAY_RECT.h / 2;
    });
  }

  function minUnplacedZ() {
    var z = Infinity;
    stickers.forEach(function (s) {
      if (s.state === 'tray' || s.state === 'dragging' || s.state === 'returning') {
        z = Math.min(z, s.z);
      }
    });
    return z;
  }

  // ---- input --------------------------------------------------------------
  function onPointerDown(e) {
    PeelIt.Audio.resume();
    if (gameState !== 'playing') return;
    if (activeDrag) return;

    var p = toDesignCoords(e.clientX, e.clientY);
    var activeZ = minUnplacedZ();

    var best = null, bestDist = Infinity;
    stickers.forEach(function (s) {
      if (s.state !== 'tray' || s.z !== activeZ) return;
      var d = Math.hypot(p.x - s.trayX, p.y - s.trayY);
      if (d < s.size * 0.62 && d < bestDist) { best = s; bestDist = d; }
    });

    if (best) {
      // Only dismiss the tutorial once the player actually grabs a sticker -
      // a miss-tap elsewhere on the canvas should not cancel the lesson.
      if (hintActive) {
        hintActive = false;
        PeelIt.Save.markHintSeen();
      }
      canvas.setPointerCapture(e.pointerId);
      activeDrag = best;
      best.startDrag(p.x, p.y);
      lastPointerPos = p;
      PeelIt.Audio.playLift();
      PeelIt.Audio.startCrinkle();
    }
  }

  function onPointerMove(e) {
    if (!activeDrag) return;
    var p = toDesignCoords(e.clientX, e.clientY);
    var dt = 1 / 60; // frame-scale estimate; smooths speed without needing timestamps per event
    var speed = activeDrag.dragTo(p.x, p.y, dt);
    var speed01 = Math.min(1, speed / 2500);
    PeelIt.Audio.updateCrinkle(speed01, dt);

    parallax.x = ((p.x - DESIGN_W / 2) / DESIGN_W) * 10;
    parallax.y = ((p.y - SCENE_RECT.y - SCENE_RECT.h / 2) / SCENE_RECT.h) * 6;

    lastPointerPos = p;
  }

  function onPointerUp() {
    if (!activeDrag) return;
    PeelIt.Audio.stopCrinkle();
    var dragged = activeDrag;
    activeDrag = null;
    parallax.x = 0; parallax.y = 0;

    var p = { x: dragged.x, y: dragged.y };
    var matches = [];
    stickers.forEach(function (s) {
      if (s.state === 'placed' || s.state === 'settling') return;
      var d = Math.hypot(p.x - s.targetX, p.y - s.targetY);
      if (d <= s.snapRadius()) matches.push({ s: s, d: d });
    });
    matches.sort(function (a, b) { return a.d - b.d; });

    if (matches.length && matches[0].s === dragged) {
      dragged.dropDistance = matches[0].d;
      dragged.place();
      placedCount++;
      PeelIt.Audio.playThock();
      PeelIt.Audio.playChime(placedCount - 1);
      PeelIt.Particles.burst(dragged.targetX, dragged.targetY, dragged.color);
      vibrate(15);
      layoutTray();
      if (placedCount >= stickers.length) triggerLevelComplete();
    } else if (matches.length) {
      dragged.returnToTray(true);
      PeelIt.Audio.playWrong();
      vibrate([10, 30, 10]);
    } else {
      dragged.returnToTray(false);
    }
  }

  function vibrate(pattern) {
    if (navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* unsupported */ } }
  }

  // ---- level complete -------------------------------------------------------
  function triggerLevelComplete() {
    gameState = 'complete';
    completeT = 0;
    completePanelShown = false;

    var totalRatio = 0;
    stickers.forEach(function (s) {
      var r = s.dropDistance != null ? s.dropDistance / s.snapRadius() : 0;
      totalRatio += r;
    });
    var avgRatio = totalRatio / stickers.length;
    var stars = avgRatio <= 0.35 ? 3 : (avgRatio <= 0.65 ? 2 : 1);

    PeelIt.Save.setStars(currentLevel.id, stars);
    PeelIt.Save.unlockNext(Math.min(currentLevelIndex + 1, PeelIt.Levels.count() - 1));
    PeelIt.SDK.levelComplete(currentLevel.id);

    PeelIt.Audio.playSceneComplete();
    PeelIt.Particles.confetti(DESIGN_W, DESIGN_H, confettiPalette);

    pendingStars = stars;
  }

  var pendingStars = 3;

  function showCompletePanel() {
    completePanelShown = true;
    el.completeTitle.textContent = currentLevel.name + ' complete!';
    el.completeStars.innerHTML = '';
    for (var i = 0; i < 3; i++) el.completeStars.appendChild(makeStarSpan(i < pendingStars));
    var isLast = currentLevelIndex + 1 >= PeelIt.Levels.count();
    el.nextBtn.textContent = isLast ? 'See levels' : 'Next →';
    el.completeScreen.classList.add('visible');
  }

  // ---- update / render loop ---------------------------------------------
  function tick(ts) {
    var dt = Math.min(0.05, (ts - lastTs) / 1000 || 0);
    lastTs = ts;
    time += dt;

    update(dt);
    render();

    requestAnimationFrame(tick);
  }

  function update(dt) {
    if (gameState === 'playing' || gameState === 'complete') {
      stickers.forEach(function (s) { if (s !== activeDrag) s.update(dt, time); });
    }
    PeelIt.Particles.update(dt);

    if (gameState === 'complete') {
      completeT += dt;
      if (completeT >= 1.1 && !completePanelShown) showCompletePanel();
    }
  }

  function render() {
    ctx.clearRect(0, 0, DESIGN_W, DESIGN_H);
    if (gameState === 'select' || gameState === 'boot') {
      renderIdleBackground();
      return;
    }

    var zoom = 1;
    if (gameState === 'complete') {
      var t = Math.min(1, completeT / 1.1);
      zoom = 1 - 0.1 * easeOutCubic(t);
    }

    ctx.save();
    ctx.translate(DESIGN_W / 2, DESIGN_H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-DESIGN_W / 2, -DESIGN_H / 2);

    renderBackground();
    renderSceneOutlines();
    renderPlacedStickers();
    renderTray();
    if (activeDrag) activeDrag.draw(ctx);
    if (hintActive) renderHint();

    ctx.restore();

    PeelIt.Particles.draw(ctx);

    if (gameState === 'complete') renderShimmer();
  }

  function renderIdleBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, DESIGN_H);
    g.addColorStop(0, '#FDF3FF');
    g.addColorStop(1, '#F1E4FF');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  }

  function renderBackground() {
    ctx.save();
    ctx.translate(parallax.x, parallax.y);
    var g = ctx.createLinearGradient(0, 0, 0, DESIGN_H);
    g.addColorStop(0, currentLevel.bg.top);
    g.addColorStop(1, currentLevel.bg.bottom);
    ctx.fillStyle = g;
    ctx.fillRect(-20, -20, DESIGN_W + 40, DESIGN_H + 40);

    // soft decorative blobs for atmosphere
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = currentLevel.bg.accent;
    [[90, 220, 70], [610, 900, 90], [560, 260, 50]].forEach(function (b) {
      ctx.beginPath();
      ctx.arc(b[0], b[1], b[2], 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function renderSceneOutlines() {
    var activeZ = minUnplacedZ();
    stickers.forEach(function (s) {
      if (s.state === 'placed' || s.state === 'settling') return;
      var dimmed = s.z !== activeZ;
      PeelIt.Sticker.drawOutline(ctx, s.shape, s.size, s.targetX, s.targetY, s.targetRot, dimmed);
    });
  }

  function renderPlacedStickers() {
    stickers.forEach(function (s) {
      if (s.state === 'placed' || s.state === 'settling') s.draw(ctx);
    });
  }

  function renderTray() {
    var activeZ = minUnplacedZ();
    // tray backdrop
    ctx.save();
    var trayG = ctx.createLinearGradient(0, TRAY_RECT.y, 0, TRAY_RECT.y + TRAY_RECT.h);
    trayG.addColorStop(0, 'rgba(255,255,255,0.0)');
    trayG.addColorStop(0.15, 'rgba(255,255,255,0.65)');
    trayG.addColorStop(1, 'rgba(255,255,255,0.85)');
    ctx.fillStyle = trayG;
    ctx.fillRect(0, TRAY_RECT.y - 40, DESIGN_W, TRAY_RECT.h + 60);
    ctx.restore();

    stickers.forEach(function (s) {
      if (s === activeDrag) return;
      if (s.state === 'tray' || s.state === 'returning') {
        var locked = s.state === 'tray' && s.z !== activeZ;
        if (locked) {
          ctx.save();
          ctx.globalAlpha = 0.45;
          ctx.filter = 'grayscale(0.8)';
          s.draw(ctx);
          ctx.restore();
        } else {
          s.draw(ctx);
        }
      }
    });
  }

  // Onboarding tutorial for the very first sticker of the very first level.
  // Entirely visual (no text, per design spec): a glow ring calls out which
  // tray sticker to grab, a flowing dashed path + glowing outline show
  // where it goes, and a ghost hand mimes the whole tap-drag-release
  // gesture on a loop until the player performs it themselves.
  function renderHint() {
    var target = null, minZ = minUnplacedZ();
    for (var i = 0; i < stickers.length; i++) {
      if (stickers[i].state === 'tray' && stickers[i].z === minZ) { target = stickers[i]; break; }
    }
    if (!target) return;

    var midX = (target.trayX + target.targetX) / 2;
    var midY = Math.min(target.trayY, target.targetY) - 50;

    // Persistent "grab this one" glow ring around the correct tray sticker.
    var ringPulse = 1 + Math.sin(time * 5) * 0.08;
    ctx.save();
    ctx.translate(target.trayX, target.trayY);
    ctx.scale(ringPulse, ringPulse);
    ctx.beginPath();
    ctx.arc(0, 0, target.size * 0.42, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 200, 87, 0.8)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();

    // Glowing, pulsing version of the destination outline (brighter than
    // the regular dim dashed preview so it reads as "put it here").
    var shape = PeelIt.Sticker.SHAPES[target.shape];
    if (shape) {
      ctx.save();
      ctx.translate(target.targetX, target.targetY);
      ctx.rotate(target.targetRot);
      shape.outline(ctx, target.size);
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -time * 40;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255, 200, 87, ' + (0.55 + Math.sin(time * 5) * 0.25) + ')';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Flowing dashed guide curve from the tray sticker to its target.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(target.trayX, target.trayY);
    ctx.quadraticCurveTo(midX, midY, target.targetX, target.targetY);
    ctx.setLineDash([10, 10]);
    ctx.lineDashOffset = -time * 70;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Ghost hand: tap -> slide along the same curve -> release -> fade, loop.
    var cycle = 2.6, tapEnd = 0.12, moveEnd = 0.68, holdEnd = 0.85;
    var t = (time % cycle) / cycle;
    var hx, hy, handScale, handAlpha;

    if (t < tapEnd) {
      var tapT = t / tapEnd;
      hx = target.trayX; hy = target.trayY;
      handScale = 1 - Math.sin(tapT * Math.PI) * 0.18;
      handAlpha = Math.min(1, tapT / 0.3);
    } else if (t < moveEnd) {
      var moveT = (t - tapEnd) / (moveEnd - tapEnd);
      var ease = 1 - Math.pow(1 - moveT, 2);
      hx = quadPoint(target.trayX, midX, target.targetX, ease);
      hy = quadPoint(target.trayY, midY, target.targetY, ease);
      handScale = 0.9;
      handAlpha = 1;
    } else if (t < holdEnd) {
      var holdT = (t - moveEnd) / (holdEnd - moveEnd);
      hx = target.targetX; hy = target.targetY;
      handScale = 0.9 + Math.sin(holdT * Math.PI) * 0.15;
      handAlpha = 1;
    } else {
      var fadeT = (t - holdEnd) / (1 - holdEnd);
      hx = target.targetX; hy = target.targetY;
      handScale = 1;
      handAlpha = 1 - fadeT;
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, handAlpha)) * 0.9;
    ctx.translate(hx, hy);
    ctx.scale(handScale, handScale);
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(90,70,110,0.65)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(90,70,110,0.65)';
    ctx.fill();
    ctx.restore();
  }

  function quadPoint(p0, p1, p2, u) {
    var v = 1 - u;
    return v * v * p0 + 2 * v * u * p1 + u * u * p2;
  }

  function renderShimmer() {
    var t = Math.min(1, completeT / 1.1);
    if (t >= 1) return;
    var sweepX = -DESIGN_W * 0.4 + t * DESIGN_W * 1.8;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    var grad = ctx.createLinearGradient(sweepX - 90, 0, sweepX + 90, DESIGN_H);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, 'rgba(255,255,255,' + (0.5 * (1 - Math.abs(t - 0.5) * 2)) + ')');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
    ctx.restore();
  }

  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

  // Read-only introspection used by automated QA smoke tests; harmless in
  // production since it only exposes references, never mutates state.
  function debugState() {
    return {
      gameState: gameState,
      currentLevelIndex: currentLevelIndex,
      placedCount: placedCount,
      stickers: stickers.map(function (s) {
        return { id: s.id, z: s.z, state: s.state, trayX: s.trayX, trayY: s.trayY, targetX: s.targetX, targetY: s.targetY };
      })
    };
  }

  return { init: init, _debug: debugState };
})();

document.addEventListener('DOMContentLoaded', PeelIt.Game.init);
