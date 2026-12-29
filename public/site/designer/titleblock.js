// The TITLE BLOCK under a saved test-fit plan (owner, 12/2026: "should they
// also have the building number, suite number, sf … so if someone saves it its
// got all the info there"; "format professionally with Korman Commercial and
// Neshaminy Interplex logos"). One drawing, used by the unit page when it saves
// a layout's 2D picture (SpaceCard) and by scripts/testfits/render.cjs for the
// shipped pictures — so the space page, the Layouts PDF and a picture someone
// right-clicks and saves all carry the same block.
//
//   window.__kcpTitleBlock(planCanvas, {
//     unit: "4080-208", building: "Building 8", suite: "Suite 208",
//     rsf: 4342, people: 24,       // shown as "4,342 SF · 24 Employees · 181 SF/Employee"
//     north: null   // degrees clockwise from the top of the plan to TRUE north
//   }) → Promise<HTMLCanvasElement>
//
// A north arrow is drawn ONLY when `north` is a number: it must be true north,
// tied to the building (owner: "north arrow would have to show true north"),
// so with no surveyed figure there is no arrow rather than a guess.
(function () {
  var INTERPLEX = /^(36[124]0|40[5-8]0|40[abc]0)-/i;
  var FONT = '"Hanken Grotesk", "Helvetica Neue", Arial, sans-serif';
  var NAVY = "#0B4A7D", INK = "#101828", MUTED = "#475467", RULE = "#D0D5DD";

  var cache = {};
  function img(src) {
    if (!cache[src]) cache[src] = new Promise(function (ok) {
      var i = new Image();
      i.onload = function () { ok(i); };
      i.onerror = function () { ok(null); };
      i.src = src;
    });
    return cache[src];
  }

  function fit(g, text, weight, size, max) {
    var s = size;
    g.font = weight + " " + s + "px " + FONT;
    while (s > 8 && g.measureText(text).width > max) { s -= 1; g.font = weight + " " + s + "px " + FONT; }
    return s;
  }

  function spaced(g, text, x, y, track) {
    for (var i = 0; i < text.length; i++) { g.fillText(text[i], x, y); x += g.measureText(text[i]).width + track; }
    return x;
  }
  function spacedWidth(g, text, track) {
    var w = 0;
    for (var i = 0; i < text.length; i++) w += g.measureText(text[i]).width + track;
    return w - track;
  }

  function arrow(g, cx, cy, r, deg) {
    g.save();
    g.translate(cx, cy);
    g.strokeStyle = RULE; g.lineWidth = Math.max(1, r * 0.05);
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
    g.rotate(deg * Math.PI / 180);
    // a split needle: the north half solid navy, the south half outlined
    g.fillStyle = NAVY;
    g.beginPath(); g.moveTo(0, -r * 0.82); g.lineTo(r * 0.26, 0); g.lineTo(-r * 0.26, 0); g.closePath(); g.fill();
    g.strokeStyle = NAVY; g.lineWidth = Math.max(1, r * 0.06);
    g.beginPath(); g.moveTo(0, r * 0.82); g.lineTo(r * 0.26, 0); g.lineTo(-r * 0.26, 0); g.closePath(); g.stroke();
    g.restore();
    g.fillStyle = NAVY; g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.font = "800 " + Math.round(r * 0.42) + "px " + FONT;
    g.fillText("TRUE N", cx, cy - r - r * 0.22);
    g.textAlign = "left";
  }

  // The planner's snapshot is the whole stage: the white sheet of paper the
  // plan is drawn on, floating in a grey surround. The deliverable is the
  // SHEET, so the plan is cut to the paper first (owner: "focus on a bigger
  // 2d view"); a snapshot with no white paper in it is kept as it is.
  function paperOf(c) {
    try {
      var g = c.getContext("2d"), w = c.width, h = c.height, d = g.getImageData(0, 0, w, h).data;
      var x0 = w, y0 = h, x1 = -1, y1 = -1, step = Math.max(1, Math.round(w / 700));
      for (var y = 0; y < h; y += step) for (var x = 0; x < w; x += step) {
        var i = (y * w + x) * 4;
        if (d[i] > 251 && d[i + 1] > 251 && d[i + 2] > 251) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 - x0 < w * 0.2 || y1 - y0 < h * 0.2) return c;
      x0 = Math.max(0, x0 - step); y0 = Math.max(0, y0 - step);
      x1 = Math.min(w - 1, x1 + step); y1 = Math.min(h - 1, y1 + step);
      var o = document.createElement("canvas");
      o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
      o.getContext("2d").drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
      return o;
    } catch (e) { return c; }
  }

  window.__kcpTitleBlock = function (plan, info) {
    info = info || {};
    plan = paperOf(plan);
    // A tall, narrow suite (4080-300 is 317 px wide) would squeeze the title
    // block into a strip where the logos run into the text, so the sheet is
    // widened with white paper to at least square; the plan keeps its size.
    if (plan.width < plan.height) {
      var wide = document.createElement("canvas");
      wide.width = plan.height; wide.height = plan.height;
      var wg = wide.getContext("2d");
      wg.fillStyle = "#ffffff"; wg.fillRect(0, 0, wide.width, wide.height);
      wg.drawImage(plan, Math.round((wide.width - plan.width) / 2), 0);
      plan = wide;
    }
    var interplex = INTERPLEX.test(info.unit || "");
    return Promise.all([
      img("/site/email/korman-signature.png"),
      interplex ? img("/site/interplex/assets/logo-ip.png") : Promise.resolve(null),
    ]).then(function (logos) {
      var korman = logos[0], ip = logos[1];
      var W = plan.width, s = W / 1000;
      var band = Math.round(150 * s), pad = Math.round(34 * s);
      var out = document.createElement("canvas");
      out.width = W; out.height = plan.height + band;
      var g = out.getContext("2d");
      g.fillStyle = "#ffffff"; g.fillRect(0, 0, out.width, out.height);
      g.drawImage(plan, 0, 0);

      var y0 = plan.height;
      // the sheet's border: a navy rule across the top of the block
      g.fillStyle = NAVY; g.fillRect(0, y0, W, Math.max(2, Math.round(3 * s)));
      var mid = y0 + band / 2 + Math.round(1.5 * s);

      // LEFT — the logos, stacked on one baseline with a hairline between
      var x = pad, logoH = 38 * s;
      if (korman) {
        var kw = korman.width * (logoH * 0.62) / korman.height;
        g.drawImage(korman, x, mid - logoH * 0.31, kw, logoH * 0.62);
        x += kw;
      }
      if (ip) {
        x += 22 * s;
        g.fillStyle = RULE; g.fillRect(x, mid - logoH * 0.62, Math.max(1, s), logoH * 1.24);
        x += 22 * s;
        var iw = ip.width * logoH * 1.1 / ip.height;
        g.drawImage(ip, x, mid - logoH * 0.55, iw, logoH * 1.1);
        x += iw;
      }
      var leftEnd = x + 30 * s;

      // RIGHT — the north arrow (only with a true-north figure)
      var right = W - pad;
      var hasNorth = typeof info.north === "number" && isFinite(info.north);
      if (hasNorth) {
        var r = 30 * s;
        arrow(g, right - r, mid + 8 * s, r, info.north);
        right -= r * 2 + 26 * s;
        g.fillStyle = RULE; g.fillRect(right + 12 * s, y0 + 28 * s, Math.max(1, s), band - 56 * s);
      }

      // MIDDLE-RIGHT — the suite, the layout, the note (right-aligned block)
      var avail = right - leftEnd;
      g.textBaseline = "alphabetic";
      var title = [info.building, info.suite].filter(Boolean).join(" · ") || "Suite";
      fit(g, title, "800", Math.round(30 * s), avail);
      g.fillStyle = INK; g.textAlign = "right";
      g.fillText(title, right, mid - 12 * s);

      // The portal's own words: SF, Employees, SF/Employee — never RSF, and no
      // layout name (owner: "remove Roomy from the deliverable").
      var parts = [];
      if (info.rsf) parts.push(Number(info.rsf).toLocaleString("en-US") + " SF");
      if (info.people) parts.push(info.people + (info.people === 1 ? " Employee" : " Employees"));
      if (info.rsf && info.people) parts.push(Math.round(info.rsf / info.people).toLocaleString("en-US") + " SF/Employee");
      var line = parts.join("  ·  ");
      fit(g, line, "700", Math.round(17 * s), avail);
      g.fillStyle = NAVY;
      g.fillText(line, right, mid + 16 * s);

      g.font = "700 " + Math.max(8, Math.round(11 * s)) + "px " + FONT;
      g.fillStyle = MUTED; g.textAlign = "left";
      // The deliverable's one caveat, said once, here (owner: "i like the text
      // of the longer one but the style/location of the first one"). One line
      // where it fits, else two at the sentence break.
      var note = "CONCEPTUAL LAYOUT FOR DISCUSSION. DIMENSIONS ARE APPROXIMATE AND SHOULD BE FIELD VERIFIED; FURNITURE IS ILLUSTRATIVE.";
      var lines = [note], track = 1.2 * s;
      if (spacedWidth(g, note, track) > avail) {
        lines = ["CONCEPTUAL LAYOUT FOR DISCUSSION. DIMENSIONS ARE APPROXIMATE", "AND SHOULD BE FIELD VERIFIED; FURNITURE IS ILLUSTRATIVE."];
        while (track > 0 && spacedWidth(g, lines[0], track) > avail) track = Math.max(0, track - 0.3 * s);
        var ns = Math.max(8, Math.round(11 * s));
        while (ns > 8 && spacedWidth(g, lines[0], track) > avail) { ns -= 1; g.font = "700 " + ns + "px " + FONT; }
      }
      lines.forEach(function (t, i) {
        var nw = spacedWidth(g, t, track);
        spaced(g, t, right - nw, mid + (lines.length > 1 ? 37 : 42) * s + i * 14 * s, track);
      });
      return out;
    });
  };
})();
