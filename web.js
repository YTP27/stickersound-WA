(function () {
  var NS = window.WSSound;
  var status = document.getElementById("status");
  var EXTENSION_ID = "khobhlgeffhblbmpbaacpeklpkdjkabj";
  var MAX_DURATION = 20;
  var cropState = { ratio: 1, scale: 1, x: 0.5, y: 0.5, free: true, rect: { x: 0.5, y: 0.5, w: 1, h: 1 }, lastScale: 1 };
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

  function setStatus(text, append) {
    if (!status) return;
    status.textContent = append ? status.textContent + text + "\n" : text;
    status.textContent = status.textContent.replace(/\n+$/, "") + "\n";
    status.scrollTop = status.scrollHeight;
  }

  function log(text) {
    setStatus(text, true);
  }

  function fmt(seconds) {
    return Number.isFinite(seconds) ? seconds.toFixed(1) + " dtk" : "?";
  }

  function kb(bytes) {
    return Math.round(bytes / 1024) + " KB";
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
    if (NS.convert.isVideo(file)) {
      return "Video " + fmt(await videoDuration(file));
    }
    var bmp = await createImageBitmap(file);
    var size = bmp.width + "x" + bmp.height;
    bmp.close();
    return (NS.convert.isGif(file) ? "GIF " : "Gambar ") + size;
  }

  function setBusy(busy) {
    byId("go").disabled = busy;
    byId("download").disabled = busy;
    byId("share").disabled = busy;
    byId("go").textContent = busy ? "Membuat…" : "Bikin Stiker";
  }

  var current = null;
  var urls = { webp: null, ogg: null };

  function releaseUrls() {
    if (urls.webp) URL.revokeObjectURL(urls.webp);
    if (urls.ogg) URL.revokeObjectURL(urls.ogg);
    urls.webp = null;
    urls.ogg = null;
  }

  async function inspect(result) {
    var bmp = await createImageBitmap(result.webp);
    var width = bmp.width;
    var height = bmp.height;
    bmp.close();
    var bytes = new Uint8Array(await result.webp.arrayBuffer());
    var text = new TextDecoder().decode(bytes);
    var sound = result.ogg ? await NS.audio.probe(result.ogg) : null;
    return {
      width: width,
      height: height,
      exif: text.indexOf("sound-sha256") !== -1,
      sound: sound
    };
  }

  function download() {
    if (!current) return;
    var url = URL.createObjectURL(current.webp);
    var a = document.createElement("a");
    a.href = url;
    a.download = "stiker-suara.webp";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  async function blobToBase64(blob) {
    var bytes = new Uint8Array(await blob.arrayBuffer());
    var text = "";
    for (var i = 0; i < bytes.length; i += 8192) {
      text += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return btoa(text);
  }

  async function sendToExtension(result, target) {
    if (!window.chrome || !window.chrome.runtime || typeof window.chrome.runtime.sendMessage !== "function") return null;
    var payload = {
      webp: await blobToBase64(result.webp),
      ogg: result.ogg ? await blobToBase64(result.ogg) : null,
      side: result.side,
      fps: result.fps,
      isAnimated: Boolean(result.isAnimated),
      seconds: result.seconds,
      duration: result.duration,
      withSound: Boolean(result.withSound),
      target: target || "active"
    };
    return await new Promise(function (resolve) {
      try {
        window.chrome.runtime.sendMessage(EXTENSION_ID, { type: "WSS_PUBLISH", payload: payload }, function (response) {
          var err = window.chrome.runtime.lastError ? window.chrome.runtime.lastError.message : null;
          if (err) return resolve({ ok: false, error: err });
          resolve(response || { ok: false, error: "Ekstensi tidak merespons" });
        });
      } catch (e) {
        resolve({ ok: false, error: e && e.message ? e.message : String(e) });
      }
    });
  }

  async function share() {
    if (!current) return;
    var target = byId("target") ? byId("target").value : "active";
    var ext = await sendToExtension(current, target);
    if (ext && ext.ok) {
      log("Berhasil ditambahkan ke WhatsApp" + (current.withSound ? " dengan suara." : "."));
      return;
    }
    var error = ext && ext.error ? ext.error : "Ekstensi tidak terdeteksi";
    if (/Could not establish connection|Receiving end does not exist|Invalid extension id/i.test(error)) {
      download();
      log("Pasang ekstensi Stiker Suara Lokal sekali. Setelah itu tombol ini langsung kirim stiker; file ter-download sebagai cadangan.");
      return;
    }
    log("Belum bisa kirim: " + error);
  }

  if (!NS || !NS.convert || !NS.audio) {
    setStatus("Library gagal dimuat. Pastikan folder lib ikut bersama index.html.");
    return;
  }

  function syncToggles(file) {
    var isVideo = Boolean(file) && NS.convert.isVideo(file);
    var toggle = byId("sound-toggle");
    toggle.disabled = !isVideo;
    toggle.checked = isVideo;
    toggle.parentNode.classList.toggle("is-disabled", !isVideo);
    byId("toggle-note").textContent = isVideo
      ? "Suara diambil dari video ini. Matikan toggle untuk stiker biasa."
      : "Suara otomatis mati untuk gambar/GIF.";
  }

  function activeMedia() {
    return byId("source-video").hidden ? byId("source-image") : byId("source-video");
  }

  function syncStageSize() {
    var stage = byId("crop-stage");
    var media = activeMedia();
    var sourceW = media.videoWidth || media.naturalWidth || 0;
    var sourceH = media.videoHeight || media.naturalHeight || 0;
    if (!sourceW || !sourceH) return;
    var parent = stage.parentElement;
    var style = parent ? getComputedStyle(parent) : null;
    var hostWidth = parent ? parent.clientWidth - parseFloat(style.paddingLeft || 0) - parseFloat(style.paddingRight || 0) : stage.clientWidth;
    var width = Math.min(Math.max(120, hostWidth), 420 * sourceW / sourceH);
    var height = width * sourceH / sourceW;
    stage.style.width = width + "px";
    stage.style.height = height + "px";
    updateCropBox();
  }

  function mediaBox() {
    var stage = byId("crop-stage");
    var media = activeMedia();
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

  function cropBase(media, ratio) {
    var width = Math.min(media.width, media.height * ratio);
    return { width: width, height: width / ratio };
  }

  function cropSize(media) {
    if (cropState.free) return { width: media.width * cropState.rect.w, height: media.height * cropState.rect.h };
    var base = cropBase(media, cropState.ratio);
    return { width: base.width * cropState.scale, height: base.height * cropState.scale };
  }

  function updateCropBox() {
    if (byId("source-video").hidden && byId("source-image").hidden) return;
    var media = mediaBox();
    var size = cropSize(media);
    var width = Math.min(media.width, Math.max(1, size.width));
    var height = Math.min(media.height, Math.max(1, size.height));
    var left;
    var top;
    if (cropState.free) {
      cropState.rect.w = width / media.width;
      cropState.rect.h = height / media.height;
      cropState.rect.x = Math.min(1 - cropState.rect.w / 2, Math.max(cropState.rect.w / 2, cropState.rect.x));
      cropState.rect.y = Math.min(1 - cropState.rect.h / 2, Math.max(cropState.rect.h / 2, cropState.rect.y));
      left = media.left + (cropState.rect.x - cropState.rect.w / 2) * media.width;
      top = media.top + (cropState.rect.y - cropState.rect.h / 2) * media.height;
    } else {
      var maxX = Math.max(0, media.width - width);
      var maxY = Math.max(0, media.height - height);
      left = media.left + maxX * cropState.x;
      top = media.top + maxY * cropState.y;
    }
    var box = byId("crop-box");
    box.style.left = left + "px";
    box.style.top = top + "px";
    box.style.width = width + "px";
    box.style.height = height + "px";
    cropGeometry = { left: left, top: top, width: width, height: height };
  }

  function cropForConvert() {
    if (!byId("crop").checked || !cropGeometry) return false;
    var media = mediaBox();
    if (!media.width || !media.height) return false;
    if (media.sourceW <= 1 || media.sourceH <= 1) return true;
    return {
      x: (cropGeometry.left - media.left) / media.width * media.sourceW,
      y: (cropGeometry.top - media.top) / media.height * media.sourceH,
      w: cropGeometry.width / media.width * media.sourceW,
      h: cropGeometry.height / media.height * media.sourceH
    };
  }

  function setActiveRatioButton(activeButton) {
    Array.prototype.forEach.call(byId("ratios").querySelectorAll("button[data-ratio]"), function (item) {
      item.classList.toggle("active", item === activeButton);
    });
  }

  function resetScaleSlider() {
    byId("crop-scale").value = "1";
    byId("crop-scale-value").textContent = "100%";
    cropState.lastScale = 1;
  }

  function showPreview(file) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    cropState.ratio = 1;
    cropState.scale = 1;
    cropState.x = 0.5;
    cropState.y = 0.5;
    cropState.free = true;
    cropState.rect = { x: 0.5, y: 0.5, w: 1, h: 1 };
    resetScaleSlider();
    setActiveRatioButton(byId("ratios").querySelector('button[data-ratio="free"]'));
    var video = byId("source-video");
    var image = byId("source-image");
    if (NS.convert.isVideo(file)) {
      image.hidden = true;
      image.removeAttribute("src");
      video.src = previewUrl;
      video.hidden = false;
      video.muted = false;
      video.volume = 1;
      video.onloadedmetadata = function () {
        syncStageSize();
        initTrim();
      };
      video.load();
    } else {
      video.hidden = true;
      video.removeAttribute("src");
      trimState.total = 0;
      byId("trim").hidden = true;
      image.src = previewUrl;
      image.hidden = false;
      image.onload = syncStageSize;
    }
    byId("editor").hidden = false;
    syncStageSize();
  }

  function setRatio(ratio, activeButton) {
    cropState.free = false;
    cropState.ratio = ratio;
    cropState.scale = 1;
    cropState.x = 0.5;
    cropState.y = 0.5;
    resetScaleSlider();
    setActiveRatioButton(activeButton);
    updateCropBox();
  }

  function setFreeRatio(activeButton) {
    if (!cropState.free && cropGeometry) {
      var media = mediaBox();
      cropState.rect = {
        x: (cropGeometry.left - media.left + cropGeometry.width / 2) / media.width,
        y: (cropGeometry.top - media.top + cropGeometry.height / 2) / media.height,
        w: cropGeometry.width / media.width,
        h: cropGeometry.height / media.height
      };
    }
    cropState.free = true;
    resetScaleSlider();
    setActiveRatioButton(activeButton);
    updateCropBox();
  }

  function applyCustomRatio(activeButton) {
    var width = Math.max(1, Number(byId("ratio-w").value) || 1);
    var height = Math.max(1, Number(byId("ratio-h").value) || 1);
    setRatio(width / height, activeButton);
  }

  function updateTrim() {
    var video = byId("source-video");
    if (video.hidden || !trimState.total) return;
    var left = trimState.start / trimState.total * 100;
    var right = (1 - trimState.end / trimState.total) * 100;
    byId("trim-window").style.left = left + "%";
    byId("trim-window").style.right = right + "%";
    byId("trim-start").style.left = left + "%";
    byId("trim-end").style.left = trimState.end / trimState.total * 100 + "%";
    byId("trim-playhead").style.left = Math.min(100, Math.max(0, video.currentTime / trimState.total * 100)) + "%";
    byId("trim-start-label").textContent = trimState.start.toFixed(1) + " dtk";
    byId("trim-end-label").textContent = trimState.end.toFixed(1) + " dtk";
    var startField = byId("start");
    var durationField = byId("duration");
    var scrubField = byId("scrub");
    if (document.activeElement !== startField) startField.value = trimState.start.toFixed(1);
    if (document.activeElement !== durationField) durationField.value = (trimState.end - trimState.start).toFixed(1);
    var progress = (video.currentTime - trimState.start) / Math.max(0.001, trimState.end - trimState.start);
    if (document.activeElement !== scrubField) scrubField.value = Math.round(Math.min(1, Math.max(0, progress)) * 1000);
    byId("time-label").textContent = video.currentTime.toFixed(1) + " dtk";
  }

  function syncTrimFromInputs() {
    if (!trimState.total) return;
    var start = Math.max(0, Number(byId("start").value || 0));
    var duration = Math.min(MAX_DURATION, Math.max(0.1, Number(byId("duration").value || 5)));
    trimState.start = Math.min(start, Math.max(0, trimState.total - 0.1));
    trimState.end = Math.min(trimState.total, trimState.start + duration);
    updateTrim();
  }

  function initTrim() {
    var video = byId("source-video");
    trimState.total = Number.isFinite(video.duration) ? video.duration : 0;
    trimState.start = 0;
    trimState.end = trimState.total ? Math.min(MAX_DURATION, trimState.total) : 0;
    byId("trim").hidden = !trimState.total;
    updateCropBox();
    updateTrim();
    if (trimState.total) video.currentTime = 0;
  }

  (function setupCropControls() {
    var box = byId("crop-box");
    function applyScale(value) {
      var scale = Number(value);
      if (cropState.free) {
        var factor = scale / cropState.lastScale;
        cropState.rect.w = Math.min(1, Math.max(0.05, cropState.rect.w * factor));
        cropState.rect.h = Math.min(1, Math.max(0.05, cropState.rect.h * factor));
        cropState.lastScale = scale;
      } else {
        cropState.scale = scale;
      }
      byId("crop-scale-value").textContent = Math.round(scale * 100) + "%";
      updateCropBox();
    }
    function resizeWithHandle(handle, media, origin, dx, dy) {
      var dirX = /e/.test(handle) ? 1 : -1;
      var dirY = /s/.test(handle) ? 1 : -1;
      var anchorX = dirX > 0 ? origin.left : origin.left + origin.width;
      var anchorY = dirY > 0 ? origin.top : origin.top + origin.height;
      var maxW = dirX > 0 ? media.left + media.width - anchorX : anchorX - media.left;
      var maxH = dirY > 0 ? media.top + media.height - anchorY : anchorY - media.top;
      var width = Math.max(8, Math.min(maxW, origin.width + dirX * dx));
      var height = Math.max(8, Math.min(maxH, origin.height + dirY * dy));
      if (!cropState.free) {
        var fw = width / Math.max(1, origin.width);
        var fh = height / Math.max(1, origin.height);
        var factor = Math.abs(fw - 1) >= Math.abs(fh - 1) ? fw : fh;
        width = origin.width * factor;
        height = origin.height * factor;
        var cap = Math.min(maxW / Math.max(1, width), maxH / Math.max(1, height), 1);
        if (cap < 1) {
          width *= cap;
          height *= cap;
        }
      }
      var left = dirX > 0 ? anchorX : anchorX - width;
      var top = dirY > 0 ? anchorY : anchorY - height;
      if (cropState.free) {
        cropState.rect.w = width / media.width;
        cropState.rect.h = height / media.height;
        cropState.rect.x = (left - media.left + width / 2) / media.width;
        cropState.rect.y = (top - media.top + height / 2) / media.height;
      } else {
        var base = cropBase(media, cropState.ratio);
        cropState.scale = width / base.width;
        var maxX = Math.max(0, media.width - width);
        var maxY = Math.max(0, media.height - height);
        cropState.x = maxX ? (left - media.left) / maxX : 0.5;
        cropState.y = maxY ? (top - media.top) / maxY : 0.5;
      }
      updateCropBox();
    }
    box.addEventListener("pointerdown", function (event) {
      event.preventDefault();
      var handle = event.target.dataset && event.target.dataset.handle;
      var media = mediaBox();
      var origin = { left: cropGeometry.left, top: cropGeometry.top, width: cropGeometry.width, height: cropGeometry.height };
      var originX = cropState.x;
      var originY = cropState.y;
      var originRect = { x: cropState.rect.x, y: cropState.rect.y };
      var startX = event.clientX;
      var startY = event.clientY;
      box.setPointerCapture(event.pointerId);
      function move(moveEvent) {
        var dx = moveEvent.clientX - startX;
        var dy = moveEvent.clientY - startY;
        if (handle) return resizeWithHandle(handle, media, origin, dx, dy);
        var size = cropSize(media);
        var halfW = size.width / media.width / 2;
        var halfH = size.height / media.height / 2;
        if (cropState.free) {
          cropState.rect.x = Math.min(1 - halfW, Math.max(halfW, originRect.x + dx / media.width));
          cropState.rect.y = Math.min(1 - halfH, Math.max(halfH, originRect.y + dy / media.height));
        } else {
          var maxX = Math.max(1, media.width - size.width);
          var maxY = Math.max(1, media.height - size.height);
          cropState.x = Math.min(1, Math.max(0, originX + dx / maxX));
          cropState.y = Math.min(1, Math.max(0, originY + dy / maxY));
        }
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
    byId("ratios").addEventListener("click", function (event) {
      var button = event.target.closest("button[data-ratio]");
      if (!button) return;
      if (button.dataset.ratio === "free") return setFreeRatio(button);
      if (button.dataset.ratio === "custom") return applyCustomRatio(button);
      setRatio(Number(button.dataset.ratio), button);
    });
    bindNumberCommit("ratio-w", function () {
      applyCustomRatio(byId("ratios").querySelector('button[data-ratio="custom"]'));
    });
    bindNumberCommit("ratio-h", function () {
      applyCustomRatio(byId("ratios").querySelector('button[data-ratio="custom"]'));
    });
    byId("crop-scale").addEventListener("input", function () {
      applyScale(this.value);
    });
    bindNumberCommit("start", syncTrimFromInputs);
    bindNumberCommit("duration", syncTrimFromInputs);
    window.addEventListener("resize", function () {
      syncStageSize();
      updateTrim();
    });
  })();

  (function setupTrimControls() {
    var track = byId("trim-track");
    var video = byId("source-video");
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
      active = event.target.id === "trim-start" ? "start" : event.target.id === "trim-end" ? "end" : "window";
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
    byId("play-toggle").addEventListener("click", function () {
      if (video.hidden || !trimState.total) return;
      if (video.paused) playVideo();
      else video.pause();
    });
    byId("scrub").addEventListener("input", function () {
      if (video.hidden || !trimState.total) return;
      video.pause();
      var fraction = Number(this.value) / 1000;
      video.currentTime = trimState.start + fraction * (trimState.end - trimState.start);
      updateTrim();
    });
    video.addEventListener("play", function () {
      byId("play-toggle").textContent = "Jeda";
    });
    video.addEventListener("pause", function () {
      byId("play-toggle").textContent = "Putar";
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
  })();

  byId("visual").addEventListener("change", async function () {
    var file = this.files[0];
    var info = byId("visual-info");
    info.textContent = "Belum dipilih";
    syncToggles(file);
    if (!file) {
      byId("editor").hidden = true;
      return;
    }
    showPreview(file);
    try {
      var text = await probeVisual(file);
      info.textContent = text;
      if (NS.convert.isVideo(file)) {
        var m = text.match(/([0-9.]+) dtk/);
        if (m) byId("duration").value = Math.min(MAX_DURATION, Math.max(0.1, Number(m[1]))).toFixed(1);
      }
    } catch (e) {
      info.textContent = "Gagal membaca";
      log("Gagal membaca visual: " + (e && e.message ? e.message : String(e)));
    }
  });

  byId("go").addEventListener("click", async function () {
    var visualFile = byId("visual").files[0];
    if (!visualFile) return log("Pilih video, GIF, atau gambar dulu.");
    var toggle = byId("sound-toggle");
    var withSound = NS.convert.isVideo(visualFile) && !toggle.disabled && toggle.checked;
    var start = Math.max(0, Number(byId("start").value || 0));
    var duration = Math.min(MAX_DURATION, Math.max(0.1, Number(byId("duration").value || 5)));
    current = null;
    byId("result").hidden = true;
    setBusy(true);
    setStatus("Memulai…");
    try {
      var result = await NS.convert.buildSticker({
        visualFile: visualFile,
        audioFile: withSound ? visualFile : null,
        withSound: withSound,
        crop: cropForConvert(),
        start: start,
        duration: duration,
        pack: byId("pack").value,
        author: byId("author").value,
        onProgress: function (text) { log(text); }
      });
      var info = await inspect(result);
      releaseUrls();
      urls.webp = URL.createObjectURL(result.webp);
      byId("preview").src = urls.webp;
      if (result.ogg) {
        urls.ogg = URL.createObjectURL(result.ogg);
        byId("sound").src = urls.ogg;
        byId("sound-box").hidden = false;
      } else {
        byId("sound").removeAttribute("src");
        byId("sound-box").hidden = true;
      }
      var meta = [
        info.width + "x" + info.height + " · " + result.fps + "fps",
        "WebP " + kb(result.webpBytes)
      ];
      if (result.withSound) {
        meta.push("Audio " + kb(result.audioBytes) + " · " + fmt(info.sound.duration));
        meta.push("EXIF sound-sha256: " + (info.exif ? "ada" : "tidak ada"));
      } else {
        meta.push("Suara: mati · stiker biasa");
      }
      byId("meta").textContent = meta.join(" | ");
      current = result;
      byId("result").hidden = false;
      log("Selesai. Klik Add to WhatsApp buat kirim ke chat.");
      byId("share").focus();
    } catch (e) {
      log("Error: " + (e && e.message ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  });

  byId("download").addEventListener("click", download);
  byId("share").addEventListener("click", share);
  syncToggles(null);
  setStatus("Siap.");
})();
