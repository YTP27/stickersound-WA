(function () {
  var NS = (window.WSSound = window.WSSound || {});
  var SIDE = 512;
  var MAX_WEBP = 950000;
  var COMBOS = [
    { side: 512, fps: 10, q: 0.72 },
    { side: 512, fps: 8, q: 0.68 },
    { side: 384, fps: 12, q: 0.65 },
    { side: 384, fps: 8, q: 0.6 },
    { side: 320, fps: 8, q: 0.55 },
    { side: 256, fps: 6, q: 0.48 },
    { side: 192, fps: 5, q: 0.4 }
  ];
  var STILL_COMBOS = [
    { side: 512, q: 0.75 },
    { side: 384, q: 0.62 },
    { side: 256, q: 0.45 }
  ];

  function isVideo(file) {
    return /^video\//i.test(file.type || "") || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name || "");
  }

  function isGif(file) {
    return /^image\/gif$/i.test(file.type || "") || /\.gif$/i.test(file.name || "");
  }

  function sourceSize(src) {
    return { w: src.videoWidth || src.displayWidth || src.width || 1, h: src.videoHeight || src.displayHeight || src.height || 1 };
  }

  function drawFit(canvas, ctx, src, crop) {
    var size = sourceSize(src);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (crop && typeof crop === "object" && crop.w > 0 && crop.h > 0) {
      var scale = Math.min(canvas.width / crop.w, canvas.height / crop.h);
      var width = crop.w * scale;
      var height = crop.h * scale;
      ctx.drawImage(src, crop.x, crop.y, crop.w, crop.h, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      return;
    }
    if (crop) {
      var side = Math.min(size.w, size.h);
      ctx.drawImage(src, (size.w - side) / 2, (size.h - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
      return;
    }
    var scale = Math.min(canvas.width / size.w, canvas.height / size.h);
    var w = size.w * scale;
    var h = size.h * scale;
    ctx.drawImage(src, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  }

  function fingerprint(canvas) {
    var small = new OffscreenCanvas(32, 32);
    var ctx = small.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(canvas, 0, 0, 32, 32);
    return ctx.getImageData(0, 0, 32, 32).data;
  }

  function sameBytes(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function loadVideo(file) {
    return new Promise(function (resolve, reject) {
      var v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      var url = URL.createObjectURL(file);
      var timer = setTimeout(function () {
        URL.revokeObjectURL(url);
        reject(new Error("Waktu habis memuat video"));
      }, 30000);
      v.onloadeddata = function () {
        clearTimeout(timer);
        var offset = Number.isFinite(v.currentTime) ? v.currentTime : 0;
        resolve({ el: v, url: url, offset: offset, duration: Number.isFinite(v.duration) ? Math.max(0, v.duration - offset) : 0 });
      };
      v.onerror = function () {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        reject(new Error("Browser tidak bisa membaca video ini"));
      };
      v.src = url;
    });
  }

  function seek(v, t) {
    return new Promise(function (resolve, reject) {
      if (Math.abs(v.currentTime - t) < 0.0005 && v.readyState >= 2) return resolve();
      var timer = setTimeout(function () {
        v.removeEventListener("seeked", done);
        reject(new Error("Waktu habis saat membaca video"));
      }, 8000);
      function done() {
        clearTimeout(timer);
        resolve();
      }
      v.addEventListener("seeked", done, { once: true });
      v.currentTime = t;
    });
  }

  function releaseVideo(loaded) {
    try {
      URL.revokeObjectURL(loaded.url);
      loaded.el.removeAttribute("src");
      loaded.el.load();
    } catch (e) {}
  }

  async function captureVideo(file, start, dur, fps, side, onProgress, crop) {
    var loaded = await loadVideo(file);
    try {
      if (!loaded.el.videoWidth || !loaded.el.videoHeight) throw new Error("Video tidak memiliki gambar");
      var canvas = new OffscreenCanvas(side, side);
      var ctx = canvas.getContext("2d");
      var n = Math.max(1, Math.round(dur * fps));
      var out = [];
      var prev = null;
      var maxT = loaded.offset + Math.max(0, loaded.duration - 0.001);
      for (var i = 0; i < n; i++) {
        var t = loaded.offset + start + (i + 0.5) / fps;
        await seek(loaded.el, Math.min(t, maxT));
        drawFit(canvas, ctx, loaded.el, crop);
        var fp = fingerprint(canvas);
        if (prev && sameBytes(fp, prev.fp)) {
          out.push(prev);
        } else {
          var item = { bmp: await createImageBitmap(canvas), fp: fp };
          out.push(item);
          prev = item;
        }
        if (onProgress) onProgress("Membaca gambar " + (i + 1) + "/" + n, (i + 1) / n * 0.6);
      }
      return { frames: out, captureFps: fps, duration: dur };
    } finally {
      releaseVideo(loaded);
    }
  }

  async function captureImage(file, side, crop) {
    var bmp = await createImageBitmap(file);
    try {
      var canvas = new OffscreenCanvas(side, side);
      var ctx = canvas.getContext("2d");
      drawFit(canvas, ctx, bmp, crop);
      return { frames: [{ bmp: await createImageBitmap(canvas), fp: fingerprint(canvas) }], captureFps: 1, duration: 0 };
    } finally {
      bmp.close();
    }
  }

  async function captureGif(file, dur, fps, side, onProgress, crop) {
    if (typeof ImageDecoder === "undefined" || !(await ImageDecoder.isTypeSupported("image/gif"))) {
      return captureImage(file, side, crop);
    }
    var decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: "image/gif" });
    try {
      await decoder.completed;
      await decoder.tracks.ready;
      var track = decoder.tracks.selectedTrack;
      var count = track && track.frameCount ? track.frameCount : 1;
      var ends = [];
      var acc = 0;
      for (var i = 0; i < count; i++) {
        var probe = await decoder.decode({ frameIndex: i });
        var ms = probe.image.duration != null ? probe.image.duration / 1000 : 100;
        ends.push(acc + (ms > 10 ? ms : 100));
        acc = ends[ends.length - 1];
        probe.image.close();
      }
      var total = acc || 1;
      var n = Math.max(1, Math.round(dur * fps));
      var want = [];
      for (var k = 0; k < n; k++) {
        var t = ((k + 0.5) * 1000 / fps) % total;
        var idx = 0;
        while (idx < ends.length - 1 && ends[idx] <= t) idx++;
        want.push(idx);
      }
      var needed = want.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
      var canvas = new OffscreenCanvas(side, side);
      var ctx = canvas.getContext("2d");
      var byIndex = new Map();
      for (var j = 0; j < needed.length; j++) {
        var frame = await decoder.decode({ frameIndex: needed[j] });
        drawFit(canvas, ctx, frame.image, crop);
        frame.image.close();
        byIndex.set(needed[j], { bmp: await createImageBitmap(canvas), fp: fingerprint(canvas) });
        if (onProgress) onProgress("Membaca GIF " + (j + 1) + "/" + needed.length, (j + 1) / needed.length * 0.6);
      }
      var frames = [];
      var prev = null;
      for (var m = 0; m < want.length; m++) {
        var item = byIndex.get(want[m]);
        if (prev && sameBytes(item.fp, prev.fp)) frames.push(prev);
        else {
          frames.push(item);
          prev = item;
        }
      }
      return { frames: frames, captureFps: fps, duration: dur };
    } finally {
      decoder.close();
    }
  }

  function plan(nCaptured, dur, fps, captureFps) {
    var totalMs = Math.round(dur * 1000);
    var count = Math.max(1, Math.round(dur * fps));
    var out = [];
    for (var k = 0; k < count; k++) {
      var startMs = Math.round(k * 1000 / fps);
      var endMs = k === count - 1 ? totalMs : Math.min(totalMs, Math.round((k + 1) * 1000 / fps));
      var idx = Math.min(nCaptured - 1, Math.max(0, Math.round(k * captureFps / fps)));
      out.push({ idx: idx, durationMs: Math.max(1, endMs - startMs) });
    }
    return out;
  }

  async function encodeWebp(captured, dur, meta, side, fps, q, still, onProgress) {
    var canvas = new OffscreenCanvas(side, side);
    var ctx = canvas.getContext("2d");
    var steps = plan(captured.frames.length, dur, fps, captured.captureFps);
    var out = [];
    var lastFp = null;
    for (var i = 0; i < steps.length; i++) {
      var f = captured.frames[steps[i].idx];
      if (out.length && lastFp && sameBytes(f.fp, lastFp)) {
        out[out.length - 1].durationMs += steps[i].durationMs;
        continue;
      }
      var enc = await NS.webp.encodeFrame(f.bmp, q, canvas, ctx);
      if (out.length && sameBytes(out[out.length - 1].payload, enc.payload)) {
        out[out.length - 1].durationMs += steps[i].durationMs;
        lastFp = f.fp;
        continue;
      }
      out.push({ payload: enc.payload, hasAlpha: enc.hasAlpha, durationMs: steps[i].durationMs });
      lastFp = f.fp;
      if (onProgress) onProgress("Menyusun stiker " + (i + 1) + "/" + steps.length, 0.6 + (i + 1) / steps.length * 0.4);
    }
    return NS.webp.build(out, meta, side, still);
  }

  function closeFrames(captured) {
    if (!captured || !captured.frames) return;
    var seen = new Set();
    for (var i = 0; i < captured.frames.length; i++) {
      var bmp = captured.frames[i].bmp;
      if (seen.has(bmp)) continue;
      seen.add(bmp);
      try { bmp.close(); } catch (e) {}
    }
  }

  async function buildSticker(options) {
    var visualFile = options.visualFile;
    var start = Math.max(0, Number(options.start) || 0);
    var dur = Math.min(20, Math.max(0.1, Number(options.duration) || 5));
    var onProgress = options.onProgress || function () {};
    var withSound = options.withSound !== false;
    var crop = options.crop || false;
    var kind = isVideo(visualFile) ? "video" : isGif(visualFile) ? "gif" : "image";
    var audioFile = options.audioFile || (withSound && kind !== "image" ? visualFile : null);
    var audio = null;
    if (withSound && audioFile) audio = await NS.audio.prepare(audioFile, start, dur);
    var baseDur = audio ? audio.duration : dur;
    var visualDur = baseDur;

    if (kind === "video") {
      var loaded = await loadVideo(visualFile);
      try {
        visualDur = Math.max(0.1, Math.min(baseDur, loaded.duration - start));
      } finally {
        releaseVideo(loaded);
      }
    }

    var fps = kind === "image" ? 1 : visualDur <= 4 ? 15 : visualDur <= 7 ? 12 : 10;
    onProgress("Membaca gambar…", 0.05);
    var captured;
    if (kind === "video") captured = await captureVideo(visualFile, start, visualDur, fps, SIDE, onProgress, crop);
    else if (kind === "gif") captured = await captureGif(visualFile, visualDur, fps, SIDE, onProgress, crop);
    else captured = await captureImage(visualFile, SIDE, crop);

    var still = kind === "image" || captured.frames.length === 1;
    var packId = crypto.randomUUID ? crypto.randomUUID() : "stiker-" + Date.now();
    var meta = {
      "sticker-pack-id": packId,
      "sticker-pack-name": String(options.pack || "").slice(0, 128),
      "sticker-pack-publisher": String(options.author || "").slice(0, 128),
      emojis: ["sound"]
    };
    if (audio) meta["sound-sha256"] = audio.sha256;

    var bytes = null;
    var used = null;
    var combos = still ? STILL_COMBOS : COMBOS;
    try {
      for (var i = 0; i < combos.length; i++) {
        var combo = combos[i];
        var f = still ? 1 : Math.min(combo.fps, captured.captureFps);
        bytes = await encodeWebp(captured, visualDur, meta, combo.side, f, combo.q, still, onProgress);
        used = { side: combo.side, fps: f, q: combo.q };
        if (bytes.length <= MAX_WEBP) break;
      }
    } finally {
      closeFrames(captured);
    }

    if (!bytes || bytes.length > MAX_WEBP) throw new Error("Gambar tidak muat di batas 1 MB");
    return {
      webp: new Blob([bytes], { type: "image/webp" }),
      ogg: audio ? audio.blob : null,
      seconds: audio ? audio.seconds : Math.max(1, Math.round(visualDur)),
      duration: visualDur,
      side: used.side,
      fps: used.fps,
      isAnimated: !still,
      withSound: Boolean(audio),
      webpBytes: bytes.length,
      audioBytes: audio ? audio.bytes.length : 0
    };
  }

  NS.convert = { isVideo: isVideo, isGif: isGif, buildSticker: buildSticker, limits: { side: SIDE, maxWebp: MAX_WEBP, maxDuration: 20 } };
})();
