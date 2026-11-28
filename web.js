(function () {
  var NS = window.WSSound;
  var status = document.getElementById("status");

  function byId(id) {
    return document.getElementById(id);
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

  async function share() {
    if (!current) return;
    var file = new File([current.webp], "stiker-suara.webp", { type: "image/webp" });
    var can = false;
    try {
      can = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
    } catch (e) {}
    if (!can || typeof navigator.share !== "function") {
      download();
      log("Browser ini tidak bisa berbagi file. File sudah ter-download; kirim dari WhatsApp.");
      return;
    }
    try {
      await navigator.share({
        files: [file],
        title: "Stiker Suara",
        text: "Stiker suara buatan lokal"
      });
      log("Dialog berbagi terbuka. Pilih WhatsApp, lalu tekan Kirim di sana.");
    } catch (e) {
      if (e && e.name === "AbortError") {
        log("Dibatalkan.");
        return;
      }
      download();
      log("Share gagal: " + (e && e.message ? e.message : String(e)) + ". File sudah ter-download; kirim manual dari WhatsApp.");
    }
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

  byId("visual").addEventListener("change", async function () {
    var file = this.files[0];
    var info = byId("visual-info");
    info.textContent = "Belum dipilih";
    syncToggles(file);
    if (!file) return;
    try {
      var text = await probeVisual(file);
      info.textContent = text;
      if (NS.convert.isVideo(file)) {
        var m = text.match(/([0-9.]+) dtk/);
        if (m) byId("duration").value = Math.min(10, Math.max(0.1, Number(m[1]))).toFixed(1);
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
    var duration = Math.min(10, Math.max(0.1, Number(byId("duration").value || 5)));
    current = null;
    byId("result").hidden = true;
    setBusy(true);
    setStatus("Memulai…");
    try {
      var result = await NS.convert.buildSticker({
        visualFile: visualFile,
        audioFile: withSound ? visualFile : null,
        withSound: withSound,
        crop: byId("crop").checked,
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
      log(result.withSound ? "Selesai. Coba putar suaranya di pemutar atas." : "Selesai. Stiker tanpa suara.");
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
