(function () {
  var NS = window.WSSound;

  function byId(id) {
    return document.getElementById(id);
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
    if (NS.convert.isVideo(file)) {
      var d = await videoDuration(file);
      return "Video " + fmt(d);
    }
    var bmp = await createImageBitmap(file);
    var size = bmp.width + "x" + bmp.height;
    bmp.close();
    return (NS.convert.isGif(file) ? "GIF " : "Gambar ") + size;
  }

  function updatePreview(visualInfo, audioInfo) {
    var parts = [];
    if (visualInfo) parts.push("Visual: " + visualInfo);
    if (audioInfo) parts.push("Audio: " + fmt(audioInfo.duration));
    if (!parts.length) parts.push("Pilih gambar/video, lalu audio bila perlu.");
    byId("wss-preview").textContent = parts.join(" | ");
  }

  function setBusy(busy) {
    var button = byId("wss-go");
    button.disabled = busy;
    button.textContent = busy ? "Memproses…" : "Bikin & Kirim";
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
      '<label for="wss-audio">Audio (opsional untuk video, wajib untuk gambar)</label>' +
      '<input id="wss-audio" type="file" accept="audio/*,video/*">' +
      '<div id="wss-row">' +
      '<label for="wss-start">Mulai (detik)<input id="wss-start" type="number" min="0" step="0.1" value="0"></label>' +
      '<label for="wss-duration">Durasi (maks 10)<input id="wss-duration" type="number" min="0.1" max="10" step="0.1" value="5"></label>' +
      '</div>' +
      '<label for="wss-pack">Nama paket<input id="wss-pack" type="text" placeholder="Stiker Saya"></label>' +
      '<label for="wss-author">Penulis<input id="wss-author" type="text" placeholder="Saya"></label>' +
      '<label for="wss-target">Tujuan<select id="wss-target"><option value="active">Chat yang dibuka</option><option value="self">Kirim ke saya</option></select></label>' +
      '<div id="wss-preview"></div>' +
      '<button id="wss-go" type="button">Bikin & Kirim</button>' +
      '<pre id="wss-status"></pre>' +
      '</section>';
    document.body.appendChild(root);

    var visualInfo = null;
    var audioInfo = null;

    byId("wss-toggle").addEventListener("click", function () {
      var panel = byId("wss-panel");
      panel.hidden = !panel.hidden;
    });

    byId("wss-visual").addEventListener("change", async function () {
      var file = this.files[0];
      visualInfo = null;
      if (!file) return updatePreview(null, audioInfo);
      try {
        visualInfo = await probeVisual(file);
        if (!byId("wss-audio").files[0] && NS.convert.isVideo(file)) {
          var m = visualInfo.match(/([0-9.]+) dtk/);
          if (m) byId("wss-duration").value = Math.min(10, Math.max(0.1, Number(m[1]))).toFixed(1);
        }
        updatePreview(visualInfo, audioInfo);
      } catch (e) {
        log("Gagal membaca visual: " + e.message);
      }
    });

    byId("wss-audio").addEventListener("change", async function () {
      var file = this.files[0];
      audioInfo = null;
      if (!file) return updatePreview(visualInfo, null);
      try {
        audioInfo = await NS.audio.probe(file);
        var max = Math.min(10, Math.max(0.1, audioInfo.duration - Number(byId("wss-start").value || 0)));
        byId("wss-duration").value = max.toFixed(1);
        updatePreview(visualInfo, audioInfo);
      } catch (e) {
        log("Gagal membaca audio: " + e.message);
      }
    });

    byId("wss-go").addEventListener("click", async function () {
      var visualFile = byId("wss-visual").files[0];
      if (!visualFile) return log("Pilih gambar, video, atau GIF dulu.");
      var audioFile = byId("wss-audio").files[0] || (NS.convert.isVideo(visualFile) ? visualFile : null);
      if (!audioFile) return log("Pilih audio, atau pakai video yang ada suaranya.");
      var start = Number(byId("wss-start").value || 0);
      var duration = Math.min(10, Math.max(0.1, Number(byId("wss-duration").value || 5)));
      setBusy(true);
      log("Memulai…");
      try {
        var result = await NS.convert.buildSticker({
          visualFile: visualFile,
          audioFile: audioFile,
          start: start,
          duration: duration,
          pack: byId("wss-pack").value,
          author: byId("wss-author").value,
          onProgress: function (text) { log(text); }
        });
        log("Stiker siap: " + result.side + "px, " + result.fps + "fps, WebP " + Math.round(result.webpBytes / 1024) + " KB, audio " + Math.round(result.audioBytes / 1024) + " KB.");
        log("Mengunggah dan mengirim…");
        await NS.wa.publish(result, { target: byId("wss-target").value });
        log("Terkirim.");
      } catch (e) {
        log("Error: " + (e && e.message ? e.message : String(e)));
      } finally {
        setBusy(false);
      }
    });

    updatePreview(null, null);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
