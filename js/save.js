window.PeelIt = window.PeelIt || {};

/*
 * save.js - Persistent player-progress shape, built only on top of
 * PeelIt.SDK. Never touches localStorage directly (see sdk.js).
 */
PeelIt.Save = (function () {
  'use strict';

  var DEFAULT_STATE = {
    unlockedIndex: 0,   // highest level index (0-based) the player may play
    stars: {},          // { levelId: 1-3 }
    foil: {},           // { levelId: true } cosmetic unlock via rewarded ad
    muted: false,
    seenHint: false      // whether the onboarding hand hint has been consumed
  };

  var state = null;

  function load() {
    var loaded = PeelIt.SDK.loadData();
    state = Object.assign({}, DEFAULT_STATE, loaded || {});
    // Merge nested dicts explicitly so a partial/old save can't wipe fields.
    state.stars = Object.assign({}, DEFAULT_STATE.stars, (loaded && loaded.stars) || {});
    state.foil = Object.assign({}, DEFAULT_STATE.foil, (loaded && loaded.foil) || {});
    return state;
  }

  function persist() {
    PeelIt.SDK.saveData(state);
  }

  function get() {
    if (!state) load();
    return state;
  }

  function setStars(levelId, stars) {
    get();
    if (!state.stars[levelId] || stars > state.stars[levelId]) {
      state.stars[levelId] = stars;
      persist();
    }
  }

  function unlockNext(index) {
    get();
    if (index > state.unlockedIndex) {
      state.unlockedIndex = index;
      persist();
    }
  }

  function setFoil(levelId) {
    get();
    state.foil[levelId] = true;
    persist();
  }

  function hasFoil(levelId) {
    get();
    return !!state.foil[levelId];
  }

  function toggleMute() {
    get();
    state.muted = !state.muted;
    persist();
    return state.muted;
  }

  function markHintSeen() {
    get();
    state.seenHint = true;
    persist();
  }

  return {
    load: load,
    get: get,
    setStars: setStars,
    unlockNext: unlockNext,
    setFoil: setFoil,
    hasFoil: hasFoil,
    toggleMute: toggleMute,
    markHintSeen: markHintSeen
  };
})();
