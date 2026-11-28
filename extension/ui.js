(function () {
  var NS = window.WSSound;
  var MAX_DURATION = 20;
  var cropState = { ratio: 1, scale: 1, x: 0.5, y: 0.5 };
  var cropGeometry = null;
  var previewUrl = null;
  var trimState = { total: 0, start: 0, end: 0 };

  function byId(id) {
    return document.getElementById(id);
  }

  function bindNumberCommit(id, apply) {
    var input = byId(id);
    input.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        apply();
      }
    });
    input.addEventListener("change", apply);
  }

  function log(line) {
    var box = byId("wss-status");
    if (!box) return;
    box.textContent += line + "\n";
    box.scrollTop = box.scrollHeight;
  }

  function fmt(seconds) {
    if (!Number.isFinite(seconds)) return "?";
    return seconds.toFixed(1) + " dtk";
  }

  function videoDuration(file) {
    return new Promise(function (resolve, reject) {
      var v = document.createElement("video");
      v.preload = "metadata";
      var url = URL.createObjectURL(file);
      var timer = setTimeout(function () {
        URL.revokeObjectURL(url);
        reject(new Error("Waktu habis membaca video"));
      }, 15000);
      v.onloadedmetadata = function () {
        clearTimeout(timer);
        var d = v.duration;
        URL.revokeObjectURL(url);
        resolve(d);
      };
      v.onerror = function () {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        reject(new Error("Video tidak bisa dibaca"));
      };
      v.src = url;
    });
  }

  async function probeVisual(file) {
    if (NS.convert.isVideo(file)) return "Video " + fmt(await videoDuration(file));
    var bmp = await createImageBitmap(file);
    var size = bmp.width + "x" + bmp.height;
    bmp.close();
    return (NS.convert.isGif(file) ? "GIF " : "Gambar ") + size;
  }

  function syncToggles(file) {
    var isVideo = Boolean(file) && NS.convert.isVideo(file);
    var toggle = byId("wss-sound");
    toggle.disabled = !isVideo;
    toggle.checked = isVideo;
    toggle.parentNode.classList.toggle("wss-disabled", !isVideo);
    byId("wss-toggle-note").textContent = isVideo
      ? "Suara diambil dari video ini."
      : "Suara otomatis mati untuk gambar/GIF.";
  }

  function mediaBox() {
    var stage = byId("wss-crop-stage");
    var media = byId("wss-source-video").hidden ? byId("wss-source-image") : byId("wss-source-video");
    var sourceW = media.videoWidth || media.naturalWidth || 1;
    var sourceH = media.videoHeight || media.naturalHeight || 1;
    var rect = stage.getBoundingClientRect();
    var scale = Math.min(rect.width / sourceW, rect.height / sourceH);
    var width = sourceW * scale;
    var height = sourceH * scale;
    return {
      left: (rect.width - width) / 2,
      top: (rect.height - height) / 2,
      width: width,
      height: height,
      sourceW: sourceW,
      sourceH: sourceH
    };
  }

  function updateCropBox() {
    if (byId("wss-source-video").hidden && byId("wss-source-image").hidden) return;
    var media = mediaBox();
    var width = Math.min(media.width, media.height * cropState.ratio) * cropState.scale;
    var height = width / cropState.ratio;
    var maxX = Math.max(0, media.width - width);
    var maxY = Math.max(0, media.height - height);
    var left = media.left + maxX * cropState.x;
    var top = media.top + maxY * cropState.y;
    var box = byId("wss-crop-box");
    box.style.left = left + "px";
    box.style.top = top + "px";
    box.style.width = width + "px";
    box.style.height = height + "px";
    cropGeometry = { left: left, top: top, width: width, height: height };
  }

  function cropForConvert() {
    if (!cropGeometry) return true;
    var media = mediaBox();
    if (!media.width || !media.height) return true;
    if (media.sourceW <= 1 || media.sourceH <= 1) return true;
    return {
      x: (cropGeometry.left - media.left) / media.width * media.sourceW,
      y: (cropGeometry.top - media.top) / media.height * media.sourceH,
      w: cropGeometry.width / media.width * media.sourceW,
      h: cropGeometry.height / media.height * media.sourceH
    };
  }

  function showPreview(file) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    cropState.x = 0.5;
    cropState.y = 0.5;
    var video = byId("wss-source-video");
    var image = byId("wss-source-image");
    if (NS.convert.isVideo(file)) {
      image.hidden = true;
      image.removeAttribute("src");
      video.src = previewUrl;
      video.hidden = false;
      video.muted = false;
      video.volume = 1;
      video.onloadedmetadata = function () {
        updateCropBox();
        initTrim();
      };
      video.load();
    } else {
      video.hidden = true;
      video.removeAttribute("src");
      trimState.total = 0;
      byId("wss-trim").hidden = true;
      image.src = previewUrl;
      image.hidden = false;
      image.onload = updateCropBox;
    }
    byId("wss-editor").hidden = false;
    updateCropBox();
  }

  function setRatio(ratio, activeButton) {
    cropState.ratio = ratio;
    Array.prototype.forEach.call(byId("wss-ratios").querySelectorAll("button[data-ratio]"), function (item) {
      item.classList.toggle("active", item === activeButton);
    });
    updateCropBox();
  }

  function applyCustomRatio(activeButton) {
    var width = Math.max(1, Number(byId("wss-ratio-w").value) || 1);
    var height = Math.max(1, Number(byId("wss-ratio-h").value) || 1);
    setRatio(width / height, activeButton);
  }

  function updateTrim() {
    var video = byId("wss-source-video");
    if (video.hidden || !trimState.total) return;
    var left = trimState.start / trimState.total * 100;
    var right = (1 - trimState.end / trimState.total) * 100;
    byId("wss-trim-window").style.left = left + "%";
    byId("wss-trim-window").style.right = right + "%";
    byId("wss-trim-start").style.left = left + "%";
    byId("wss-trim-end").style.left = trimState.end / trimState.total * 100 + "%";
    byId("wss-trim-playhead").style.left = Math.min(100, Math.max(0, video.currentTime / trimState.total * 100)) + "%";
    byId("wss-trim-start-label").textContent = trimState.start.toFixed(1) + " dtk";
    byId("wss-trim-end-label").textContent = trimState.end.toFixed(1) + " dtk";
    var startField = byId("wss-start");
    var durationField = byId("wss-duration");
    var scrubField = byId("wss-scrub");
    if (document.activeElement !== startField) startField.value = trimState.start.toFixed(1);
    if (document.activeElement !== durationField) durationField.value = (trimState.end - trimState.start).toFixed(1);
    var progress = (video.currentTime - trimState.start) / Math.max(0.001, trimState.end - trimState.start);
    if (document.activeElement !== scrubField) scrubField.value = Math.round(Math.min(1, Math.max(0, progress)) * 1000);
    byId("wss-time-label").textContent = video.currentTime.toFixed(1) + " dtk";
  }

  function syncTrimFromInputs() {
    if (!trimState.total) return;
    var start = Math.max(0, Number(byId("wss-start").value || 0));
    var duration = Math.min(MAX_DURATION, Math.max(0.1, Number(byId("wss-duration").value || 5)));
    trimState.start = Math.min(start, Math.max(0, trimState.total - 0.1));
    trimState.end = Math.min(trimState.total, trimState.start + duration);
    updateTrim();
  }

  function initTrim() {
    var video = byId("wss-source-video");
    trimState.total = Number.isFinite(video.duration) ? video.duration : 0;
    trimState.start = 0;
    trimState.end = trimState.total ? Math.min(MAX_DURATION, trimState.total) : 0;
    byId("wss-trim").hidden = !trimState.total;
    updateCropBox();
    updateTrim();
    if (trimState.total) video.currentTime = 0;
  }

  function updatePreview(info) {
    byId("wss-preview").textContent = info || "Pilih gambar, video, atau GIF dulu.";
  }

  function setBusy(busy) {
    var button = byId("wss-go");
    button.disabled = busy;
    button.textContent = busy ? "Memproses…" : "Bikin & Kirim";
  }

  function setupCropControls() {
    var box = byId("wss-crop-box");
    box.addEventListener("pointerdown", function (event) {
      event.preventDefault();
      var media = mediaBox();
      var startX = event.clientX;
      var startY = event.clientY;
      var originX = cropState.x;
      var originY = cropState.y;
      box.setPointerCapture(event.pointerId);
      function move(moveEvent) {
        var width = Math.min(media.width, media.height * cropState.ratio) * cropState.scale;
        var height = width / cropState.ratio;
        var dx = (moveEvent.clientX - startX) / Math.max(1, media.width - width);
        var dy = (moveEvent.clientY - startY) / Math.max(1, media.height - height);
        cropState.x = Math.min(1, Math.max(0, originX + dx));
        cropState.y = Math.min(1, Math.max(0, originY + dy));
        updateCropBox();
      }
      function stop() {
        box.removeEventListener("pointermove", move);
        box.removeEventListener("pointerup", stop);
        box.removeEventListener("pointercancel", stop);
      }
      box.addEventListener("pointermove", move);
      box.addEventListener("pointerup", stop);
      box.addEventListener("pointercancel", stop);
    });
    byId("wss-ratios").addEventListener("click", function (event) {
      var button = event.target.closest("button[data-ratio]");
      if (!button) return;
      if (button.dataset.ratio === "custom") return applyCustomRatio(button);
      setRatio(Number(button.dataset.ratio), button);
    });
    bindNumberCommit("wss-ratio-w", function () {
      applyCustomRatio(byId("wss-ratios").querySelector('button[data-ratio="custom"]'));
    });
    bindNumberCommit("wss-ratio-h", function () {
      applyCustomRatio(byId("wss-ratios").querySelector('button[data-ratio="custom"]'));
    });
    byId("wss-crop-scale").addEventListener("input", function () {
      cropState.scale = Number(this.value);
      byId("wss-crop-scale-value").textContent = Math.round(cropState.scale * 100) + "%";
      updateCropBox();
    });
    bindNumberCommit("wss-start", syncTrimFromInputs);
    bindNumberCommit("wss-duration", syncTrimFromInputs);
    window.addEventListener("resize", function () {
      updateCropBox();
      updateTrim();
    });
  }

  function setupTrimControls() {
    var track = byId("wss-trim-track");
    var video = byId("wss-source-video");
    var active = null;
    var startX = 0;
    var originStart = 0;
    var originEnd = 0;
    function clampPlayhead() {
      if (!trimState.total) return;
      var max = Math.min(MAX_DURATION, trimState.total);
      if (video.currentTime < trimState.start || video.currentTime >= max - 0.02) video.currentTime = trimState.start;
    }
    function playVideo() {
      clampPlayhead();
      video.play().catch(function () {});
    }
    track.addEventListener("pointerdown", function (event) {
      if (!trimState.total) return;
      active = event.target.id === "wss-trim-start" ? "start" : event.target.id === "wss-trim-end" ? "end" : "window";
      startX = event.clientX;
      originStart = trimState.start;
      originEnd = trimState.end;
      event.target.setPointerCapture(event.pointerId);
    });
    window.addEventListener("pointermove", function (event) {
      if (!active) return;
      var width = Math.max(1, track.getBoundingClientRect().width);
      var delta = (event.clientX - startX) / width * trimState.total;
      var maxEnd = Math.min(MAX_DURATION, trimState.total);
      if (active === "start") {
        trimState.start = Math.max(0, Math.min(originEnd - 0.1, originStart + delta));
      } else if (active === "end") {
        trimState.end = Math.min(maxEnd, Math.max(originStart + 0.1, originEnd + delta));
      } else {
        var length = originEnd - originStart;
        trimState.start = Math.max(0, Math.min(maxEnd - length, originStart + delta));
        trimState.end = trimState.start + length;
      }
      updateTrim();
    });
    window.addEventListener("pointerup", function () {
      if (!active) return;
      active = null;
      clampPlayhead();
    });
    byId("wss-play-toggle").addEventListener("click", function () {
      if (video.hidden || !trimState.total) return;
      if (video.paused) playVideo();
      else video.pause();
    });
    byId("wss-scrub").addEventListener("input", function () {
      if (video.hidden || !trimState.total) return;
      video.pause();
      var fraction = Number(this.value) / 1000;
      video.currentTime = trimState.start + fraction * (trimState.end - trimState.start);
      updateTrim();
    });
    video.addEventListener("play", function () {
      byId("wss-play-toggle").textContent = "Jeda";
    });
    video.addEventListener("pause", function () {
      byId("wss-play-toggle").textContent = "Putar";
    });
    function tick() {
      if (!video.hidden && trimState.total && !video.paused && !video.seeking && video.currentTime >= trimState.end - 0.02) {
        video.pause();
        video.currentTime = trimState.start;
      }
      updateTrim();
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function boot() {
    if (byId("wss-root")) return;
    var root = document.createElement("div");
    root.id = "wss-root";
    root.innerHTML =
      '<button id="wss-toggle" type="button">Stiker Suara</button>' +
      '<section id="wss-panel" hidden>' +
      '<h2>Stiker Suara Lokal</h2>' +
      '<p>Diproses di browser, dikirim lewat WhatsApp Web yang sedang dibuka.</p>' +
      '<label for="wss-visual">Gambar / video / GIF</label>' +
      '<input id="wss-visual" type="file" accept="image/*,video/*">' +
      '<div id="wss-editor" hidden>' +
      '<div class="wss-editor-head"><strong>Preview & crop</strong>' +
      '<button type="button" id="wss-play-toggle" class="wss-play-button">Putar</button>' +
      '<div class="wss-ratios" id="wss-ratios">' +
      '<button type="button" data-ratio="1" class="active">1:1</button>' +
      '<button type="button" data-ratio="0.8">4:5</button>' +
      '<button type="button" data-ratio="0.75">3:4</button>' +
      '<button type="button" data-ratio="0.5625">9:16</button>' +
      '<button type="button" data-ratio="1.7778">16:9</button>' +
      '<button type="button" data-ratio="custom">Custom</button>' +
      '<label class="wss-ratio-custom"><input id="wss-ratio-w" type="number" min="1" max="99" value="16"><span>:</span><input id="wss-ratio-h" type="number" min="1" max="99" value="9"></label>' +
      '</div></div>' +
      '<div class="wss-crop-stage" id="wss-crop-stage">' +
      '<video id="wss-source-video" playsinline controls hidden></video>' +
      '<img id="wss-source-image" alt="Preview sumber" hidden>' +
      '<div class="wss-crop-box" id="wss-crop-box"></div>' +
      '</div>' +
      '<div class="wss-trim" id="wss-trim" hidden>' +
      '<div class="wss-trim-track" id="wss-trim-track">' +
      '<div class="wss-trim-window" id="wss-trim-window"></div>' +
      '<div class="wss-trim-playhead" id="wss-trim-playhead"></div>' +
      '<div class="wss-trim-handle wss-trim-start" id="wss-trim-start"></div>' +
      '<div class="wss-trim-handle wss-trim-end" id="wss-trim-end"></div>' +
      '</div>' +
      '<div class="wss-trim-labels"><span id="wss-trim-start-label">0.0 dtk</span><span id="wss-trim-end-label">0.0 dtk</span></div>' +
      '<label class="wss-range wss-scrub"><span>Frame</span><input id="wss-scrub" type="range" min="0" max="1000" value="0"><span id="wss-time-label">0.0 dtk</span></label>' +
      '</div>' +
      '<label class="wss-range">Ukuran crop <input id="wss-crop-scale" type="range" min="0.5" max="1" step="0.05" value="1"><span id="wss-crop-scale-value">100%</span></label>' +
      '</div>' +
      '<label class="wss-switch"><input id="wss-sound" type="checkbox" checked><span>Suara dari video</span></label>' +
      '<p id="wss-toggle-note" class="wss-hint">Suara otomatis mati untuk gambar/GIF.</p>' +
      '<div id="wss-row">' +
      '<label for="wss-start">Mulai (detik)<input id="wss-start" type="number" min="0" step="0.1" value="0"></label>' +
      '<label for="wss-duration">Durasi (maks 20)<input id="wss-duration" type="number" min="0.1" max="20" step="0.1" value="5"></label>' +
      '</div>' +
      '<label for="wss-pack">Nama paket<input id="wss-pack" type="text" placeholder="Stiker Saya"></label>' +
      '<label for="wss-author">Penulis<input id="wss-author" type="text" placeholder="Saya"></label>' +
      '<label for="wss-target">Tujuan<select id="wss-target"><option value="active">Chat yang dibuka</option><option value="self">Kirim ke saya</option></select></label>' +
      '<div id="wss-preview"></div>' +
      '<button id="wss-go" type="button">Bikin & Kirim</button>' +
      '<pre id="wss-status"></pre>' +
      '</section>';
    document.body.appendChild(root);

    setupCropControls();
    setupTrimControls();
    var visualInfo = null;
    updatePreview(null);
    syncToggles(null);

    byId("wss-toggle").addEventListener("click", function () {
      var panel = byId("wss-panel");
      panel.hidden = !panel.hidden;
      if (!panel.hidden) updateCropBox();
    });

    byId("wss-visual").addEventListener("change", async function () {
      var file = this.files[0];
      visualInfo = null;
      syncToggles(file);
      if (!file) {
        byId("wss-editor").hidden = true;
        return updatePreview(null);
      }
      showPreview(file);
      try {
        visualInfo = await probeVisual(file);
        if (NS.convert.isVideo(file)) {
          var m = visualInfo.match(/([0-9.]+) dtk/);
          if (m) byId("wss-duration").value = Math.min(MAX_DURATION, Math.max(0.1, Number(m[1]))).toFixed(1);
        }
        updatePreview(visualInfo);
      } catch (e) {
        log("Gagal membaca visual: " + (e && e.message ? e.message : String(e)));
      }
    });

    byId("wss-go").addEventListener("click", async function () {
      var visualFile = byId("wss-visual").files[0];
      if (!visualFile) return log("Pilih gambar, video, atau GIF dulu.");
      var toggle = byId("wss-sound");
      var withSound = NS.convert.isVideo(visualFile) && !toggle.disabled && toggle.checked;
      var start = Math.max(0, Number(byId("wss-start").value || 0));
      var duration = Math.min(MAX_DURATION, Math.max(0.1, Number(byId("wss-duration").value || 5)));
      setBusy(true);
      log("Memulai…");
      try {
        var result = await NS.convert.buildSticker({
          visualFile: visualFile,
          audioFile: withSound ? visualFile : null,
          withSound: withSound,
          crop: cropForConvert(),
          start: start,
          duration: duration,
          pack: byId("wss-pack").value,
          author: byId("wss-author").value,
          onProgress: function (text) { log(text); }
        });
        log("Stiker siap: " + result.side + "px, " + result.fps + "fps, WebP " + Math.round(result.webpBytes / 1024) + " KB.");
        log("Mengunggah dan mengirim…");
        await NS.wa.publish(result, { target: byId("wss-target").value });
        log("Terkirim.");
      } catch (e) {
        log("Error: " + (e && e.message ? e.message : String(e)));
      } finally {
        setBusy(false);
      }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
