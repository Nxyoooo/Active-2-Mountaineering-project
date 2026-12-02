/* Musiksteuerung über die Tizen-MediaController-API.
 * Steuert den zuletzt aktiven Player auf der Uhr (z. B. Samsung Music oder Spotify auf der Uhr).
 * Lautstärke über tizen.sound (Medien-Lautstärke). Alles defensiv, weil sich die API zwischen
 * Tizen 4 und 5.5 geändert hat (sendPlaybackState → sendPlaybackAction, findServers → getLatestServerInfo). */
(function () {
  var listeners = [], watching = null;

  function client() {
    try { return window.tizen && tizen.mediacontroller ? tizen.mediacontroller.getClient() : null; } catch (e) { return null; }
  }

  function latest(cb) {
    var c = client();
    if (!c) return cb(null);
    try {
      if (c.getLatestServerInfo) return cb(c.getLatestServerInfo());
      c.findServers(function (list) { cb(list && list.length ? list[0] : null); }, function () { cb(null); });
    } catch (e) { cb(null); }
  }

  function info(s) {
    if (!s) return null;
    var pb = s.playbackInfo || {}, md = pb.metadata || {};
    return {
      app: s.name || s.serverAppId || 'Player',
      title: md.title || '',
      artist: md.artist || md.album || '',
      playing: pb.state === 'PLAY'
    };
  }

  function send(action) {
    latest(function (s) {
      if (!s) return;
      try {
        if (s.sendPlaybackAction) s.sendPlaybackAction(action, function () {}, function () {});
        else s.sendPlaybackState(action, function () {}, function () {});
      } catch (e) { /* Player unterstützt die Aktion nicht */ }
    });
  }

  function volume(delta) {
    try {
      if (!window.tizen || !tizen.sound) return null;
      var v = Math.max(0, Math.min(1, tizen.sound.getVolume('MEDIA') + delta));
      tizen.sound.setVolume('MEDIA', Math.round(v * 100) / 100);
      return v;
    } catch (e) { return null; }
  }

  HF.music = {
    available: function () { return !!client(); },
    state: function (cb) { latest(function (s) { cb(info(s)); }); },
    toggle: function () { HF.music.state(function (st) { send(st && st.playing ? 'PAUSE' : 'PLAY'); }); },
    next: function () { send('NEXT'); },
    prev: function () { send('PREV'); },
    volumeUp: function () { return volume(0.07); },
    volumeDown: function () { return volume(-0.07); },
    getVolume: function () { try { return tizen.sound.getVolume('MEDIA'); } catch (e) { return null; } },
    // Änderungen (Titel, Play/Pause) melden – Listener nur solange die Musikseite sichtbar ist
    watch: function (cb) {
      HF.music.unwatch();
      listeners.push(cb);
      latest(function (s) {
        if (!s || !s.addPlaybackInfoChangeListener) return;
        try {
          var fire = function () { HF.music.state(function (st) { listeners.forEach(function (l) { l(st); }); }); };
          watching = { s: s, id: s.addPlaybackInfoChangeListener({ onplaybackchanged: fire, onmetadatachanged: fire, onshufflemodechanged: fire, onrepeatmodechanged: fire }) };
        } catch (e) { watching = null; }
      });
    },
    unwatch: function () {
      listeners = [];
      if (watching) { try { watching.s.removePlaybackInfoChangeListener(watching.id); } catch (e) { /* egal */ } }
      watching = null;
    }
  };
})();
