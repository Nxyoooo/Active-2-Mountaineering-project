/* Hilfsfunktionen – bewusst ES2017 ohne neuere Syntax (Tizen 4/5 Web-Runtime) */
var HF = window.HF || {};
window.HF = HF;

(function () {
  var R = 6371008.8;
  var rad = Math.PI / 180;

  HF.dist = function (lat1, lon1, lat2, lon2) {
    var dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  };

  HF.bearing = function (lat1, lon1, lat2, lon2) {
    var y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
    var x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) - Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  };

  // Web-Mercator: Weltpixel bei Zoom 0 (256 px)
  HF.worldX = function (lon) { return (lon + 180) / 360 * 256; };
  HF.worldY = function (lat) {
    var s = Math.sin(lat * rad);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256;
  };

  function pad(n, l) { n = String(n); while (n.length < (l || 2)) n = '0' + n; return n; }
  HF.pad = pad;

  HF.fmtDist = function (m) {
    if (m == null || !isFinite(m)) return '–';
    if (m < 1000) return Math.round(m) + ' m';
    return (m / 1000).toFixed(m < 10000 ? 2 : 1).replace('.', ',') + ' km';
  };
  HF.fmtDur = function (s) {
    if (s == null || !isFinite(s)) return '–';
    s = Math.max(0, Math.round(s));
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return h ? h + ':' + pad(m) + ':' + pad(sec) : m + ':' + pad(sec);
  };
  HF.fmtHM = function (s) {
    s = Math.max(0, Math.round(s || 0));
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return h ? h + ' h ' + pad(m) + ' min' : m + ' min';
  };
  HF.fmtClock = function (ms) {
    var d = new Date(ms);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  HF.fmtNum = function (n) {
    if (n == null || !isFinite(n)) return '–';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };
  HF.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  HF.uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };

  HF.newPairCode = function () {
    var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    var buf = new Uint8Array(8);
    (window.crypto || window.msCrypto).getRandomValues(buf);
    for (var i = 0; i < 8; i++) s += abc[buf[i] % abc.length];
    return s;
  };

  // Gehzeit nach Alpenvereins-Faustformel: 4 km/h horizontal, 300 Hm/h auf, 500 Hm/h ab
  HF.hikeTime = function (dist, up, down) {
    var th = dist / 4000 * 3600;
    var tv = up / 300 * 3600 + down / 500 * 3600;
    return Math.max(th, tv) + Math.min(th, tv) / 2;
  };

  HF.storageGet = function (k, def) {
    try { var v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; }
  };
  HF.storageSet = function (k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* voll */ }
  };
})();
