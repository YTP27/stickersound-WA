chrome.runtime.onMessageExternal.addListener(function (message, sender, sendResponse) {
  if (!message || message.type !== "WSS_PUBLISH") return;

  (async function () {
    try {
      var tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
      if (!tabs.length) {
        await chrome.tabs.create({ url: "https://web.whatsapp.com" });
        sendResponse({ ok: false, error: "WhatsApp Web dibuka. Tunggu sampai siap, lalu klik kirim lagi." });
        return;
      }
      var result = await new Promise(function (resolve) {
        chrome.tabs.sendMessage(tabs[0].id, { type: "WSS_PUBLISH", payload: message.payload }, function (response) {
          resolve({
            response: response,
            error: chrome.runtime.lastError ? chrome.runtime.lastError.message : null
          });
        });
      });
      if (result.error) {
        sendResponse({ ok: false, error: "WA Web belum siap: " + result.error });
        return;
      }
      sendResponse(result.response || { ok: true });
    } catch (e) {
      sendResponse({ ok: false, error: e && e.message ? e.message : String(e) });
    }
  })();

  return true;
});
