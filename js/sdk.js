window.PeelIt = window.PeelIt || {};

/*
 * sdk.js - Platform abstraction layer.
 *
 * The rest of the game NEVER touches localStorage or an ad network
 * directly. Everything goes through PeelIt.SDK so the game can be dropped
 * into YouTube Playables, Poki/CrazyGames (via Playgama), or run standalone
 * on the open web with zero code changes elsewhere.
 *
 * To port to a new platform: implement the same 6 methods as a new
 * adapter object below, then add a detection rule in detectPlatform().
 */
PeelIt.SDK = (function () {
  'use strict';

  // ---- Web adapter (default, used for local testing & plain web) ------
  var webAdapter = {
    id: 'web',
    init: function (done) { done && done(); },
    saveData: function (obj) {
      try {
        localStorage.setItem('peelit-save', JSON.stringify(obj));
        return true;
      } catch (e) {
        console.warn('[SDK:web] saveData failed', e);
        return false;
      }
    },
    loadData: function () {
      try {
        var raw = localStorage.getItem('peelit-save');
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        console.warn('[SDK:web] loadData failed', e);
        return null;
      }
    },
    gameReady: function () { /* no-op: nothing to report to on plain web */ },
    levelComplete: function () { /* no-op */ },
    showRewardedAd: function (onReward) {
      // No ad network here. Simulate a short "ad" delay so the foil-pack
      // reward flow can still be built and demoed end-to-end.
      window.setTimeout(function () { onReward && onReward(); }, 400);
    }
  };

  // ---- YouTube Playables adapter (STUB - fill in when integrating) ----
  // Docs: https://developers.google.com/youtube/gaming/playables
  // Typical calls: ytgame.gameReady(), ytgame.saveGame()/loadGame(),
  // ytgame.getAdInstance().requestRewardedAd(...)
  var youtubeAdapter = {
    id: 'youtube',
    init: function (done) {
      // TODO: await the Playables SDK bootstrap here if it is async.
      done && done();
    },
    saveData: function (obj) {
      // TODO: window.ytgame.saveGame(JSON.stringify(obj));
      return webAdapter.saveData(obj); // fallback until wired up
    },
    loadData: function () {
      // TODO: var raw = window.ytgame.loadGame(); return raw ? JSON.parse(raw) : null;
      return webAdapter.loadData();
    },
    gameReady: function () {
      // TODO: window.ytgame.gameReady();
    },
    levelComplete: function (levelId) {
      // TODO: window.ytgame.stats && window.ytgame.stats.reportMilestone(levelId);
    },
    showRewardedAd: function (onReward, onFail) {
      // TODO:
      // window.ytgame.getAdInstance().requestRewardedAd({
      //   onSuccess: onReward, onFail: onFail
      // });
      webAdapter.showRewardedAd(onReward, onFail);
    }
  };

  // ---- Poki SDK adapter (STUB - fill in when integrating) -------------
  // Docs: https://sdk.poki.com/
  // Typical calls: PokiSDK.init(), PokiSDK.gameLoadingFinished(),
  // PokiSDK.gameplayStart()/gameplayStop(), PokiSDK.rewardedBreak()
  var pokiAdapter = {
    id: 'poki',
    init: function (done) {
      // TODO: window.PokiSDK.init().then(function () { done && done(); });
      done && done();
    },
    saveData: function (obj) {
      // Poki has no cloud save API; localStorage is the correct backing
      // store here too, so we reuse the web adapter's implementation.
      return webAdapter.saveData(obj);
    },
    loadData: function () {
      return webAdapter.loadData();
    },
    gameReady: function () {
      // TODO: window.PokiSDK.gameLoadingFinished();
    },
    levelComplete: function () {
      // TODO: call PokiSDK.gameplayStop() here, and gameplayStart() when a
      // level begins (see startLevel() in game.js).
    },
    showRewardedAd: function (onReward, onFail) {
      // TODO:
      // window.PokiSDK.rewardedBreak().then(function (success) {
      //   success ? (onReward && onReward()) : (onFail && onFail());
      // });
      webAdapter.showRewardedAd(onReward, onFail);
    }
  };

  function detectPlatform() {
    // Playgama and other wrappers typically inject a global namespace or
    // query param before the page loads. Extend this as real adapters are
    // wired in; today only the web adapter is functional.
    if (window.ytgame) return youtubeAdapter;
    if (window.PokiSDK) return pokiAdapter;
    return webAdapter;
  }

  var active = detectPlatform();

  return {
    init: function (done) { active.init(done); },
    saveData: function (obj) { return active.saveData(obj); },
    loadData: function () { return active.loadData(); },
    gameReady: function () { active.gameReady(); },
    levelComplete: function (levelId) { active.levelComplete(levelId); },
    showRewardedAd: function (onReward, onFail) { active.showRewardedAd(onReward, onFail); },
    platform: active.id
  };
})();
