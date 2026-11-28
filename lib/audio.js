(function () {
  var NS = (window.WSSound = window.WSSound || {});
  var SR = 48000;
  var MAX_AUDIO_BYTES = 1000000;
  var cache = new WeakMap();

  function b64(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  async function sha256b64(bytes) {
    var h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return b64(h);
  }

  function decode(file) {
    if (!cache.has(file)) {
      var p = (async function () {
        var buf = await file.arrayBuffer();
        var ctx = new OfflineAudioContext(1, SR, SR);
        return await ctx.decodeAudioData(buf);
      })();
      p.catch(function () { cache.delete(file); });
      cache.set(file, p);
    }
    return cache.get(file);
  }

  async function probe(file) {
    var d = await decode(file);
    return { duration: d.duration, channels: d.numberOfChannels, sampleRate: d.sampleRate };
  }

  function configCandidates() {
    var base = { codec: "opus", sampleRate: SR, numberOfChannels: 1, bitrate: 32000 };
    return [
      Object.assign({}, base, { bitrateMode: "variable", opus: { frameDuration: 20000, complexity: 10, application: "voip" } }),
      Object.assign({}, base, { bitrateMode: "variable", opus: { frameDuration: 20000 } }),
      base
    ];
  }

  async function pickConfig() {
    if (typeof AudioEncoder === "undefined") throw new Error("Browser ini belum mendukung WebCodecs AudioEncoder");
    var candidates = configCandidates();
    for (var i = 0; i < candidates.length; i++) {
      try {
        var r = await AudioEncoder.isConfigSupported(candidates[i]);
        if (r.supported) return candidates[i];
      } catch (e) {}
    }
    throw new Error("Browser ini tidak bisa membuat Opus");
  }

  async function encodeOpus(pcm) {
    var config = await pickConfig();
    var packets = [];
    var description = null;
    var failure = null;
    var encoder = new AudioEncoder({
      output: function (chunk, meta) {
        var b = new Uint8Array(chunk.byteLength);
        chunk.copyTo(b);
        packets.push(b);
        if (!description && meta && meta.decoderConfig && meta.decoderConfig.description) {
          var d = meta.decoderConfig.description;
          description = d instanceof ArrayBuffer
            ? new Uint8Array(d)
            : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
        }
      },
      error: function (e) { failure = e; }
    });
    encoder.configure(config);
    var block = 960;
    for (var i = 0; i < pcm.length; i += block) {
      var data = new Float32Array(block);
      var n = Math.min(block, pcm.length - i);
      data.set(pcm.subarray(i, i + n));
      var frame = new AudioData({
        format: "f32-planar",
        sampleRate: SR,
        numberOfFrames: block,
        numberOfChannels: 1,
        timestamp: Math.round((i / SR) * 1000000),
        data: data
      });
      encoder.encode(frame);
      frame.close();
    }
    await encoder.flush();
    encoder.close();
    if (failure) throw failure;
    return { packets: packets, preSkip: description ? NS.ogg.preSkipFrom(description) : 312 };
  }

  async function verify(bytes) {
    try {
      var ctx = new OfflineAudioContext(1, SR, SR);
      var buf = await ctx.decodeAudioData(bytes.slice().buffer);
      return { ok: true, duration: buf.duration };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }

  async function prepare(file, start, duration) {
    var decoded = await decode(file);
    var s = Math.max(0, Number(start) || 0);
    if (s >= decoded.duration) throw new Error("Posisi awal melebihi durasi audio");
    var actual = Math.min(Number(duration) || 0, decoded.duration - s);
    if (actual < 0.1) throw new Error("Tramo audio terlalu pendek");
    var len = Math.max(1, Math.round(actual * SR));
    var ctx = new OfflineAudioContext(1, len, SR);
    var src = ctx.createBufferSource();
    var gain = ctx.createGain();
    var fade = Math.min(Math.floor(len / 2), Math.round(0.008 * SR));
    if (fade > 0) {
      gain.gain.setValueAtTime(0, 0);
      gain.gain.linearRampToValueAtTime(1, fade / SR);
      gain.gain.setValueAtTime(1, (len - fade) / SR);
      gain.gain.linearRampToValueAtTime(0, actual);
    }
    src.buffer = decoded;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0, s, actual);
    var rendered = await ctx.startRendering();
    var encoded = await encodeOpus(rendered.getChannelData(0));
    var bytes = NS.ogg.writeOgg(encoded.packets, {
      preSkip: encoded.preSkip,
      totalSamples: len,
      vendor: "WSSound"
    });
    if (bytes.length > MAX_AUDIO_BYTES) throw new Error("Audio melebihi 1 MB");
    var check = await verify(bytes);
    if (!check.ok) throw new Error("Audio hasil konversi tidak bisa diputar: " + check.error);
    return {
      blob: new Blob([bytes], { type: "audio/ogg; codecs=opus" }),
      bytes: bytes,
      duration: actual,
      seconds: Math.max(1, Math.round(actual)),
      sha256: await sha256b64(bytes)
    };
  }

  NS.audio = { probe: probe, prepare: prepare, sha256b64: sha256b64 };
})();
