(function () {
  var runtime = window.chrome && window.chrome.runtime;
  var NS = window.WSSound;
  if (!runtime || !NS || !NS.wa) return;

  function bytesFrom(value) {
    if (!value) return null;
    if (value instanceof ArrayBuffer) return value;
    if (ArrayBuffer.isView(value)) return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
    if (typeof value !== "string") return null;
    var binary = atob(value);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  async function publish(message) {
    var payload = message.payload || {};
    var webp = bytesFrom(payload.webp);
    var ogg = bytesFrom(payload.ogg);
    if (!webp) throw new Error("Data stiker tidak lengkap");
    var result = {
      webp: new Blob([webp], { type: "image/webp" }),
      ogg: ogg ? new Blob([ogg], { type: "audio/ogg; codecs=opus" }) : null,
      side: payload.side || 512,
      fps: payload.fps || 1,
      isAnimated: Boolean(payload.isAnimated),
      seconds: payload.seconds || 1,
      duration: payload.duration || payload.seconds || 1,
      withSound: Boolean(payload.withSound)
    };
    return await NS.wa.publish(result, { target: payload.target || "active" });
  }

  runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== "WSS_PUBLISH") return;
    publish(message).then(function () {
      sendResponse({ ok: true });
    }).catch(function (e) {
      sendResponse({ ok: false, error: e && e.message ? e.message : String(e) });
    });
    return true;
  });
})();
