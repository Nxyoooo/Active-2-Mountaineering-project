/* Route-Logik (Abstand zur Route, Fortschritt) und Offline-Kartenansicht auf Canvas */
(function () {
  // ---------- Route ----------
  function Route(tour) {
    var r = tour.route, n = r.length;
    this.tour = tour;
    this.n = n;
    this.lat = new Float64Array(n); this.lon = new Float64Array(n); this.ele = new Float64Array(n);
    this.cum = new Float64Array(n); this.wx = new Float64Array(n); this.wy = new Float64Array(n);
    var i;
    for (i = 0; i < n; i++) {
      this.lat[i] = r[i][0]; this.lon[i] = r[i][1]; this.ele[i] = r[i][2] == null ? NaN : r[i][2];
      this.wx[i] = HF.worldX(r[i][1]); this.wy[i] = HF.worldY(r[i][0]);
      if (i) this.cum[i] = this.cum[i - 1] + HF.dist(r[i - 1][0], r[i - 1][1], r[i][0], r[i][1]);
    }
    this.total = this.cum[n - 1] || 0;
    // verbleibender Auf-/Abstieg ab Punkt i (mit 3-m-Hysterese gegen Rauschen)
    this.upAfter = new Float64Array(n); this.downAfter = new Float64Array(n);
    var ref = this.ele[n - 1], up = 0, down = 0;
    for (i = n - 1; i >= 0; i--) {
      var e = this.ele[i];
      if (!isNaN(e)) {
        if (ref - e > 3) { up += ref - e; ref = e; } else if (e - ref > 3) { down += e - ref; ref = e; }
      }
      this.upAfter[i] = up; this.downAfter[i] = down;
    }
    this.gain = up; this.loss = down;
    this.lat0 = this.lat[0]; this.kx = 111320 * Math.cos(this.lat0 * Math.PI / 180); this.ky = 110540;
    // Wegpunkte (Hütten, Gipfel …) auf der Route verorten
    var self = this;
    this.waypoints = (tour.waypoints || []).map(function (w) {
      var nn = self.nearest(w.lat, w.lon, -1);
      return { name: w.name, lat: w.lat, lon: w.lon, along: nn.along, off: nn.off };
    }).filter(function (w) { return w.off < 300; }).sort(function (a, b) { return a.along - b.along; });
  }

  // nächster Punkt auf der Route; hint = letzter Index (beschleunigt die Suche)
  Route.prototype.nearest = function (lat, lon, hint) {
    var self = this;
    function search(a, b) {
      var px = (lon - self.lon[0]) * self.kx, py = (lat - self.lat0) * self.ky;
      var best = { off: Infinity, idx: 0, frac: 0 };
      for (var i = Math.max(0, a); i < Math.min(self.n - 1, b); i++) {
        var ax = (self.lon[i] - self.lon[0]) * self.kx, ay = (self.lat[i] - self.lat0) * self.ky;
        var bx = (self.lon[i + 1] - self.lon[0]) * self.kx, by = (self.lat[i + 1] - self.lat0) * self.ky;
        var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        var t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
        var qx = ax + dx * t - px, qy = ay + dy * t - py;
        var d = Math.sqrt(qx * qx + qy * qy);
        if (d < best.off) best = { off: d, idx: i, frac: t };
      }
      return best;
    }
    var best = hint >= 0 ? search(hint - 100, hint + 400) : { off: Infinity };
    if (best.off > 120) best = search(0, this.n);
    if (this.n === 1) best = { off: HF.dist(lat, lon, this.lat[0], this.lon[0]), idx: 0, frac: 0 };
    var i = best.idx, j = Math.min(i + 1, this.n - 1);
    best.along = this.cum[i] + (this.cum[j] - this.cum[i]) * best.frac;
    best.ele = this.ele[i] + (this.ele[j] - this.ele[i]) * best.frac;
    best.upLeft = this.upAfter[j]; best.downLeft = this.downAfter[j];
    return best;
  };

  // Punkt in Distanz d entlang der Route
  Route.prototype.pointAt = function (d) {
    d = Math.max(0, Math.min(this.total, d));
    var lo = 0, hi = this.n - 1;
    while (hi - lo > 1) { var m = (lo + hi) >> 1; if (this.cum[m] <= d) lo = m; else hi = m; }
    var span = this.cum[hi] - this.cum[lo], f = span > 0 ? (d - this.cum[lo]) / span : 0;
    return { lat: this.lat[lo] + (this.lat[hi] - this.lat[lo]) * f, lon: this.lon[lo] + (this.lon[hi] - this.lon[lo]) * f };
  };
  HF.Route = Route;

  // ---------- Kartenansicht ----------
  // Gezeichnet wird nur bei neuer Position, Zoom oder nachgeladener Kachel – nie bei ausgeschaltetem
  // Display. Die Route wird je Zoomstufe vereinfacht (Douglas-Peucker), damit lange Touren mit
  // tausenden Punkten nicht bei jedem Bild komplett nachgezeichnet werden müssen.
  var MAXZ = 16;       // höchste gespeicherte Zoomstufe
  var cache = {};      // Kachel-Bilder (LRU)
  var order = [];

  function MapView(canvas, onNeedDraw) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.size = canvas.width;
    this.zoom = 15;
    this.center = null;
    this.route = null;
    this.track = [];      // [[wx, wy], …] aufgezeichnete Spur
    this.pos = null;      // {lat, lon, heading, acc}
    this.overview = false;
    this.brightness = 0.8;
    this.onNeedDraw = onNeedDraw;
    this.simple = {};     // vereinfachte Route je Zoomstufe
    this.rotation = 0;    // Blickrichtung in Grad (0 = Norden oben)
    this.stats = { frames: 0 };
  }

  MapView.prototype.tile = function (key) {
    var self = this;
    var c = cache[key];
    if (c) return c.ok ? c.img : null;
    c = cache[key] = { ok: false, img: null };
    order.push(key);
    if (order.length > 48) { var old = order.shift(); delete cache[old]; }
    HF.store.get('tiles', key).then(function (data) {
      if (!data || !cache[key]) return;
      // neue Kacheln liegen als Blob vor (25 % kleiner, kein Base64-Dekodieren), ältere als Data-URL
      var url = typeof data === 'string' ? data : URL.createObjectURL(data);
      var img = new Image();
      img.onload = function () {
        if (url !== data) URL.revokeObjectURL(url);
        c.ok = true; c.img = img; self.dirty = true; self.onNeedDraw();
      };
      img.onerror = function () { if (url !== data) URL.revokeObjectURL(url); };
      img.src = url;
    });
    return null;
  };

  MapView.prototype.setTrack = function (points) {
    this.track = points.map(function (p) { return [HF.worldX(p[1]), HF.worldY(p[0])]; });
    this.dirty = true;
  };
  MapView.prototype.addTrackPoint = function (lat, lon) {
    this.track.push([HF.worldX(lon), HF.worldY(lat)]);
  };

  MapView.prototype.fitRoute = function () {
    var r = this.route;
    if (!r) return;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var i = 0; i < r.n; i++) {
      if (r.wx[i] < minX) minX = r.wx[i]; if (r.wx[i] > maxX) maxX = r.wx[i];
      if (r.wy[i] < minY) minY = r.wy[i]; if (r.wy[i] > maxY) maxY = r.wy[i];
    }
    var span = Math.max(maxX - minX, maxY - minY, 1e-9);
    this.ovZoom = Math.max(10, Math.min(16, Math.log(this.size * 0.62 / span) / Math.LN2));
    this.ovCenter = { wx: (minX + maxX) / 2, wy: (minY + maxY) / 2 };
  };

  // Douglas-Peucker: nur Punkte behalten, die bei dieser Zoomstufe mehr als 0,7 px Abweichung bringen
  function simplify(wx, wy, scale) {
    var n = wx.length, keep = new Uint8Array(n), out = [], i;
    if (n < 3) { for (i = 0; i < n; i++) out.push(i); return out; }
    var tol = 0.7 / scale, tol2 = tol * tol, stack = [0, n - 1];
    keep[0] = keep[n - 1] = 1;
    while (stack.length) {
      var b = stack.pop(), a = stack.pop();
      var ax = wx[a], ay = wy[a], dx = wx[b] - ax, dy = wy[b] - ay, l2 = dx * dx + dy * dy, maxD = -1, idx = -1;
      for (i = a + 1; i < b; i++) {
        var t = l2 > 0 ? ((wx[i] - ax) * dx + (wy[i] - ay) * dy) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        var ex = ax + dx * t - wx[i], ey = ay + dy * t - wy[i], d = ex * ex + ey * ey;
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (maxD > tol2) { keep[idx] = 1; stack.push(a, idx, idx, b); }
    }
    for (i = 0; i < n; i++) if (keep[i]) out.push(i);
    return out;
  }
  HF.simplify = simplify;

  MapView.prototype._routeIdx = function (z) {
    var key = Math.round(z * 4) / 4;
    if (!this.simple[key]) this.simple[key] = simplify(this.route.wx, this.route.wy, Math.pow(2, key));
    return this.simple[key];
  };

  MapView.prototype.draw = function () {
    var ctx = this.ctx, S = this.size, half = S / 2;
    var z, cwx, cwy;
    if (this.overview && this.ovCenter) { z = this.ovZoom; cwx = this.ovCenter.wx; cwy = this.ovCenter.wy; }
    else {
      var c = this.pos || this.center;
      if (!c && this.route) c = { lat: this.route.lat[0], lon: this.route.lon[0] };
      if (!c) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S, S); return; }
      z = this.zoom; cwx = HF.worldX(c.lon); cwy = HF.worldY(c.lat);
    }
    var scale = Math.pow(2, z);
    var ox = cwx * scale - half, oy = cwy * scale - half; // Weltpixel oben links
    // Nichts sichtbar verändert (z. B. Stillstand an der Hütte)? Dann gar nicht zeichnen.
    var p0 = this.pos || {};
    var sig = [Math.round(ox), Math.round(oy), z, this.overview ? 0 : Math.round(this.rotation || 0), this.track.length,
      p0.lon != null ? Math.round(HF.worldX(p0.lon) * scale) + ',' + Math.round(HF.worldY(p0.lat) * scale) : '',
      Math.round(p0.heading || 0), Math.round((p0.acc || 0) / 5), this.brightness, this.routeColor, this.trackColor].join('|');
    if (sig === this.lastSig && !this.dirty) { this.stats.skipped = (this.stats.skipped || 0) + 1; return; }
    this.lastSig = sig; this.dirty = false;
    this.stats.frames++;

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, S, S);

    // Drehung nach Blickrichtung (nicht in der Übersicht); der runde Bildausschnitt braucht dann
    // keine zusätzlichen Kacheln, weil ein Kreis bei jeder Drehung im gleichen Quadrat liegt
    var rot = this.overview ? 0 : (this.rotation || 0);
    ctx.save();
    if (rot) { ctx.translate(half, half); ctx.rotate(-rot * Math.PI / 180); ctx.translate(-half, -half); }

    // Kacheln (gedimmt → spart Strom auf dem AMOLED-Display)
    var zi = Math.max(0, Math.min(MAXZ, Math.round(z)));
    var ts = 256 * Math.pow(2, z - zi);
    ctx.globalAlpha = this.brightness;
    var x0 = Math.floor(ox / ts), x1 = Math.floor((ox + S) / ts), y0 = Math.floor(oy / ts), y1 = Math.floor((oy + S) / ts);
    for (var tx = x0; tx <= x1; tx++) {
      for (var ty = y0; ty <= y1; ty++) {
        var dx = tx * ts - ox, dy = ty * ts - oy;
        var img = this.tile(zi + '/' + tx + '/' + ty);
        if (img) { ctx.drawImage(img, dx, dy, ts + 0.5, ts + 0.5); continue; }
        for (var k = 1; k <= 3; k++) { // Ersatz: Ausschnitt aus gröberer Zoomstufe
          var p = this.tile((zi - k) + '/' + (tx >> k) + '/' + (ty >> k));
          if (p) {
            var sub = 256 / (1 << k);
            ctx.drawImage(p, (tx & ((1 << k) - 1)) * sub, (ty & ((1 << k) - 1)) * sub, sub, sub, dx, dy, ts + 0.5, ts + 0.5);
            break;
          }
        }
      }
    }
    ctx.globalAlpha = 1;

    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    var r = this.route;
    if (r) {
      var idx = this._routeIdx(z);
      ctx.beginPath();
      for (var i = 0; i < idx.length; i++) {
        var px = r.wx[idx[i]] * scale - ox, py = r.wy[idx[i]] * scale - oy;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 8; ctx.stroke();
      ctx.strokeStyle = this.routeColor || '#ff3fd2'; ctx.lineWidth = 4.5; ctx.stroke();
      dot(ctx, r.wx[0] * scale - ox, r.wy[0] * scale - oy, 6, '#22c55e');
      dot(ctx, r.wx[r.n - 1] * scale - ox, r.wy[r.n - 1] * scale - oy, 6, '#111');
      (r.waypoints || []).forEach(function (w) {
        dot(ctx, HF.worldX(w.lon) * scale - ox, HF.worldY(w.lat) * scale - oy, 4, '#ffd23f');
      });
    }
    // aufgezeichnete Spur
    if (this.track.length > 1) {
      ctx.beginPath();
      for (var t = 0; t < this.track.length; t++) {
        var qx = this.track[t][0] * scale - ox, qy = this.track[t][1] * scale - oy;
        if (t) ctx.lineTo(qx, qy); else ctx.moveTo(qx, qy);
      }
      ctx.strokeStyle = this.trackColor || '#2fb7ff'; ctx.lineWidth = 3.5; ctx.stroke();
    }
    // eigene Position
    if (this.pos) {
      var mx = HF.worldX(this.pos.lon) * scale - ox, my = HF.worldY(this.pos.lat) * scale - oy;
      if (this.pos.acc && !this.overview) {
        var accPx = this.pos.acc / (156543.03 * Math.cos(this.pos.lat * Math.PI / 180) / scale);
        if (accPx > 10) { ctx.beginPath(); ctx.arc(mx, my, accPx, 0, Math.PI * 2); ctx.fillStyle = 'rgba(47,183,255,.15)'; ctx.fill(); }
      }
      if (this.pos.heading != null && isFinite(this.pos.heading)) {
        ctx.save(); ctx.translate(mx, my); ctx.rotate(this.pos.heading * Math.PI / 180);
        ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(9, 9); ctx.lineTo(0, 4); ctx.lineTo(-9, 9); ctx.closePath();
        ctx.fillStyle = '#2fb7ff'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.restore();
      } else {
        dot(ctx, mx, my, 8, '#2fb7ff');
      }
    }
    ctx.restore();
    // Maßstab
    var lat = (this.pos || this.center || { lat: r ? r.lat[0] : 0 }).lat;
    var mpp = 156543.03 * Math.cos(lat * Math.PI / 180) / scale;
    var nice = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
    var len = nice[0];
    for (var s = 0; s < nice.length; s++) if (nice[s] / mpp < 80) len = nice[s];
    var w = len / mpp;
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(half - w / 2 - 6, S - 78, w + 12, 20);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(half - w / 2, S - 64); ctx.lineTo(half + w / 2, S - 64); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(len >= 1000 ? len / 1000 + ' km' : len + ' m', half, S - 67);
    drawCompass(ctx, S, rot);
  };

  // Kompassring am runden Rand: N, O, S, W – bei gedrehter Karte wandern die Buchstaben mit
  function drawCompass(ctx, S, rot) {
    rot = rot || 0;
    var c = S / 2, i, a, r1, r0 = c - 3;
    ctx.save();
    ctx.lineCap = 'round';
    for (i = 0; i < 72; i++) {
      if (i % 18 === 0) continue; // Platz für die Buchstaben
      a = (i * 5 - rot) * Math.PI / 180;
      r1 = r0 - (i % 6 === 0 ? 10 : 5);
      ctx.beginPath();
      ctx.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0);
      ctx.lineTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1);
      ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = i % 6 === 0 ? 4 : 3; ctx.stroke();
      ctx.strokeStyle = i % 6 === 0 ? '#fff' : 'rgba(255,255,255,.7)'; ctx.lineWidth = i % 6 === 0 ? 2 : 1.2; ctx.stroke();
    }
    ctx.font = '700 17px Barlow, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    [['N', 0], ['O', 90], ['S', 180], ['W', 270]].forEach(function (d) {
      a = (d[1] - rot) * Math.PI / 180;
      var x = c + Math.sin(a) * (r0 - 9), y = c - Math.cos(a) * (r0 - 9);
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(d[0], x, y);
      ctx.fillStyle = d[0] === 'N' ? '#ff4d4d' : '#fff'; ctx.fillText(d[0], x, y);
    });
    ctx.restore();
  }

  function dot(ctx, x, y, r, color) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
  }
  HF.MapView = MapView;

  // ---------- Höhenprofil ----------
  // dists/eles: Arrays; pos: aktuelle Distanz (oder null); color: Linienfarbe
  HF.drawProfile = function (canvas, dists, eles, pos, color) {
    var ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    var n = dists.length;
    if (n < 2) return;
    var lo = Infinity, hi = -Infinity, i;
    for (i = 0; i < n; i++) { if (!isNaN(eles[i])) { if (eles[i] < lo) lo = eles[i]; if (eles[i] > hi) hi = eles[i]; } }
    if (!isFinite(lo)) return;
    var span = Math.max(50, hi - lo); lo -= span * 0.08; hi += span * 0.1;
    var total = dists[n - 1] || 1;
    var X = function (d) { return 6 + d / total * (W - 12); };
    var Y = function (e) { return 6 + (1 - (e - lo) / (hi - lo)) * (H - 12); };
    var step = Math.max(1, Math.floor(n / W));
    var line = new Path2D(), started = false;
    for (i = 0; i < n; i += step) if (!isNaN(eles[i])) { if (started) line.lineTo(X(dists[i]), Y(eles[i])); else { line.moveTo(X(dists[i]), Y(eles[i])); started = true; } }
    if (!isNaN(eles[n - 1])) line.lineTo(X(total), Y(eles[n - 1]));
    var area = new Path2D(line);
    area.lineTo(X(total), H); area.lineTo(X(0), H); area.closePath();
    ctx.fillStyle = color + '33'; ctx.fill(area);
    if (pos != null) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, X(pos), H); ctx.clip();
      ctx.fillStyle = color + '88'; ctx.fill(area); ctx.restore();
    }
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke(line);
    if (pos != null) {
      var lo2 = 0, hi2 = n - 1;
      while (hi2 - lo2 > 1) { var m = (lo2 + hi2) >> 1; if (dists[m] <= pos) lo2 = m; else hi2 = m; }
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(X(pos), 0); ctx.lineTo(X(pos), H); ctx.stroke();
      dot(ctx, X(pos), Y(eles[lo2]), 5, '#2fb7ff');
    }
  };
})();
