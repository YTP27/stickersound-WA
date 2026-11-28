(function () {
  var NS = (window.WSSound = window.WSSound || {});
  var SOUND_PROPS = [
    "sound_stickers_consumption_enabled",
    "sound_stickers_creation_enabled",
    "sound_stickers_audio_playing_enabled"
  ];

  function waitLoader(timeout) {
    timeout = timeout || 20000;
    return new Promise(function (resolve, reject) {
      var start = Date.now();
      var timer = setInterval(function () {
        if (typeof window.require === "function" || typeof window.importNamespace === "function") {
          clearInterval(timer);
          resolve();
        } else if (Date.now() - start > timeout) {
          clearInterval(timer);
          reject(new Error("WhatsApp Web belum siap"));
        }
      }, 100);
    });
  }

  function ns(name) {
    if (typeof window.importNamespace === "function") {
      try {
        var m = window.importNamespace(name);
        if (m) return m;
      } catch (e) {}
    }
    return window.require(name);
  }

  function def(name) {
    var m = ns(name);
    return m && m.default !== undefined ? m.default : m;
  }

  async function load(name, timeout) {
    try {
      var m = ns(name);
      if (m) return m;
    } catch (e) {}
    if (typeof window.requireLazy !== "function") throw new Error("Modul " + name + " tidak tersedia");
    await new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error("Waktu habis memuat " + name)); }, timeout || 15000);
      window.requireLazy([name], function () {
        clearTimeout(timer);
        resolve();
      });
    });
    return ns(name);
  }

  function forceSoundStickers() {
    var patched = false;
    try {
      var AB = ns("WAWebABProps");
      var orig = AB.getABPropConfigValue;
      if (typeof orig === "function" && !orig.__wss) {
        var wrapper = function (name) {
          if (SOUND_PROPS.indexOf(name) !== -1) return true;
          return orig.apply(this, arguments);
        };
        wrapper.__wss = true;
        AB.getABPropConfigValue = wrapper;
      }
      patched = true;
    } catch (e) {}

    var gatingOk = false;
    try {
      var G = ns("WAWebSoundStickerGating");
      G.isSoundStickerConsumptionEnabled = function () { return true; };
      G.isSoundStickerCreationEnabled = function () { return true; };
      G.isSoundStickerPlaybackEnabled = function () { return true; };
      gatingOk = G.isSoundStickerCreationEnabled() === true && G.isSoundStickerConsumptionEnabled() === true;
    } catch (e) {}

    return patched || gatingOk;
  }

  function getActiveChat() {
    try {
      return ns("WAWebChatCollection").ChatCollection.getActive() || null;
    } catch (e) {
      return null;
    }
  }

  async function getSelfChat() {
    var Me = ns("WAWebUserPrefsMeUser");
    var CC = ns("WAWebChatCollection").ChatCollection;
    var getters = ["getMaybeMePnUser", "getMeUserOrThrow", "getMaybeMeLidUser"];
    var first = null;
    for (var i = 0; i < getters.length; i++) {
      var wid = null;
      try {
        wid = Me[getters[i]] && Me[getters[i]]();
      } catch (e) {}
      if (!wid) continue;
      first = first || wid;
      var chat = null;
      try {
        chat = CC.get(wid) || CC.get(String(wid._serialized || wid));
      } catch (e) {}
      if (chat) return chat;
    }
    if (!first) throw new Error("Nomor sendiri tidak ditemukan");
    var result = await ns("WAWebFindChatAction").findOrCreateLatestChat(first, "forwardSelectedModals");
    return result && (result.chat || result);
  }

  function toB64(value) {
    if (value == null) return value;
    if (typeof value === "string") return value;
    var bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer || value);
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  async function uploadAudio(oggBlob, seconds, chat) {
    var MT = ns("WAWebMmsMediaTypes").MEDIA_TYPES;
    var uploadOrigin = 1;
    try {
      uploadOrigin = def("WAWebMediaGetUploadOriginForChat")(chat);
    } catch (e) {}

    var noopQpl = new Proxy({}, { get: function () { return function () {}; } });
    var params = {
      blob: oggBlob,
      type: MT.AUDIO,
      signal: new AbortController().signal,
      uploadQpl: noopQpl,
      uploadOrigin: uploadOrigin,
      fileOrigin: undefined,
      userUploadAttemptCount: 0,
      forwardedFromWeb: false,
      isViewOnce: false,
      isHdPhoto: false
    };

    var res;
    try {
      var metrics = def("WAWebCreateMediaUploadMetrics")(params);
      res = await def("WAWebUploadManagerMainThread").encryptAndUpload(params, metrics);
    } catch (e) {
      res = await def("WAWebUploadManager").encryptAndUpload(params);
    }

    var bytes = new Uint8Array(await oggBlob.arrayBuffer());
    var stickerAudio = {
      deprecatedMms3Url: res.url || undefined,
      directPath: res.directPath,
      mediaKey: toB64(res.mediaKey),
      mediaKeyTimestamp: res.mediaKeyTimestamp,
      filehash: await NS.audio.sha256b64(bytes),
      encFilehash: toB64(res.encFilehash),
      size: bytes.length,
      mimetype: "audio/ogg; codecs=opus",
      duration: Math.max(1, Math.round(seconds))
    };

    try {
      var valid = ns("WAWebSoundStickerUtils").isCompleteStickerAudio(stickerAudio);
      if (valid === false) throw new Error("WhatsApp menolak audio stiker");
    } catch (e) {
      if (String(e.message || "").indexOf("menolak") !== -1) throw e;
    }
    return stickerAudio;
  }

  async function sendSticker(chat, webpBlob, side, isAnimated, stickerAudio, withSound) {
    var Opaque = def("WAWebMediaOpaqueData");
    var MediaPrep = def("WAWebMediaPrep");
    var opaque = await Opaque.createFromData(webpBlob, "image/webp");
    var data = {
      type: "sticker",
      mediaBlob: opaque,
      mimetype: "image/webp",
      size: webpBlob.size,
      fullWidth: side || 512,
      fullHeight: side || 512,
      isAnimated: Boolean(isAnimated),
      emojis: withSound ? ["sound"] : ["sticker"]
    };
    var prep = new MediaPrep("sticker", Promise.resolve(data));
    var res = await prep.sendToChat({ chat: chat, options: stickerAudio ? { stickerAudio: stickerAudio } : {} });
    try {
      var OK = ns("WAWebSendMsgResultAction").SendMsgResult.OK;
      if (res && res.messageSendResult && res.messageSendResult !== OK) {
        throw new Error("Gagal mengirim stiker");
      }
    } catch (e) {
      if (String(e.message || "").indexOf("Gagal") !== -1) throw e;
    }
    return res && res.msg;
  }

  async function publish(result, options) {
    options = options || {};
    await waitLoader();
    forceSoundStickers();
    var chat = options.target === "self" ? await getSelfChat() : getActiveChat();
    if (!chat) throw new Error("Buka chat tujuan dulu, atau pilih Kirim ke saya");
    var withSound = Boolean(result.withSound && result.ogg);
    var stickerAudio = withSound ? await uploadAudio(result.ogg, result.seconds || result.duration, chat) : null;
    return await sendSticker(chat, result.webp, result.side, result.isAnimated, stickerAudio, withSound);
  }

  NS.wa = { publish: publish, forceSoundStickers: forceSoundStickers, waitLoader: waitLoader };
})();
