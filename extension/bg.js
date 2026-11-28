chrome.runtime.onMessageExternal.addListener(function (message, sender, sendResponse) {
  if (!message || message.type !== "WSS_PUBLISH") return;

  function send(tabId, payload) {
    return new Promise(function (resolve) {
      chrome.tabs.sendMessage(tabId, { type: "WSS_PUBLISH", payload: payload }, function (response) {
        resolve({
          response: response,
          error: chrome.runtime.lastError ? chrome.runtime.lastError.message : null
        });
      });
    });
  }

  (async function () {
    try {
      var tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
      var tab = tabs.length ? tabs[0] : await chrome.tabs.create({ url: "https://web.whatsapp.com" });
      for (var i = 0; i < 40; i++) {
        var result = await send(tab.id, message.payload);
        if (result.response) {
          sendResponse(result.response);
          return;
        }
        if (result.error && !/Receiving end does not exist|Could not establish connection/i.test(result.error)) {
          sendResponse({ ok: false, error: "WA Web belum siap: " + result.error });
          return;
        }
        await new Promise(function (resolve) { setTimeout(resolve, 500); });
      }
      sendResponse({ ok: false, error: "WA Web belum siap. Tunggu sebentar, lalu klik Add to WhatsApp lagi." });
    } catch (e) {
      sendResponse({ ok: false, error: e && e.message ? e.message : String(e) });
    }
  })();

  return true;
});
