const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const ROOT = __dirname;
const PROFILE = path.join(ROOT, ".wa-profile");
const PORT_HTTP = 4174;
const PORT_CDP = 9224;
const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
];
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8"
};
const FILE_MIME = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".gif": "image/gif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp"
};

const args = process.argv.slice(2);
const flags = {
  active: args.includes("--active"),
  dry: args.includes("--dry"),
  noSound: args.includes("--no-sound"),
  noCrop: args.includes("--no-crop")
};
const values = {};
const valueFlags = ["--start", "--duration", "--pack", "--author"];
let inputFile = null;
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (!arg.startsWith("--")) {
    if (!inputFile) inputFile = arg;
    continue;
  }
  if (arg.includes("=")) {
    const pair = arg.slice(2).split("=");
    values[pair[0]] = pair.slice(1).join("=");
  } else if (valueFlags.includes(arg) && args[i + 1] && !args[i + 1].startsWith("--")) {
    values[arg.slice(2)] = args[++i];
  }
}
const start = Number(values.start || 0);
const duration = Number(values.duration || 5);
const pack = values.pack || "Stiker Saya";
const author = values.author || "Saya";
const target = flags.active ? "active" : "self";
const withSound = !flags.noSound;
const crop = !flags.noCrop;

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.seq = 0;
    this.pending = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        this.pending.get(message.id)(message);
        this.pending.delete(message.id);
      }
    };
    await this.send("Page.enable");
    await this.send("Runtime.enable");
  }

  send(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("CDP timeout: " + method));
      }, 60000);
      this.pending.set(id, (message) => {
        clearTimeout(timer);
        if (message.error) return reject(new Error(message.error.message));
        resolve(message.result);
      });
      this.ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
    });
  }

  async evaluate(expression, awaitPromise) {
    const result = await this.send("Runtime.evaluate", {
      expression: expression,
      awaitPromise: Boolean(awaitPromise),
      returnByValue: true,
      userGesture: true
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception && result.exceptionDetails.exception.description || "Evaluasi gagal");
    }
    return result.result ? result.result.value : null;
  }

  close() {
    this.ws.close();
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(fn, timeout, label) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await sleep(300);
  }
  throw new Error(label);
}

function startServer() {
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    } catch (e) {
      res.writeHead(400).end();
      return;
    }
    const targetPath = path.resolve(ROOT, "." + (pathname === "/" ? "/index.html" : pathname));
    if (!targetPath.startsWith(ROOT)) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(targetPath, (error, data) => {
      if (error) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(targetPath)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(PORT_HTTP, "127.0.0.1", () => resolve(server)));
}

async function waitCdp() {
  return await waitFor(async () => {
    try {
      const response = await fetch("http://127.0.0.1:" + PORT_CDP + "/json/version");
      return response.ok;
    } catch (e) {
      return false;
    }
  }, 30000, "Chrome tidak merespons");
}

async function newTab(url) {
  const response = await fetch("http://127.0.0.1:" + PORT_CDP + "/json/new?" + encodeURIComponent(url), { method: "PUT" });
  if (!response.ok) throw new Error("Gagal membuka tab: " + url);
  return await response.json();
}

async function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("Chrome atau Edge tidak ditemukan");
}

function attach(wsUrl) {
  return new CDP(wsUrl);
}

async function main() {
  if (!inputFile) throw new Error("Masukkan file video/GIF/gambar. Contoh: node personal.js video.mp4");
  const filePath = path.resolve(inputFile);
  if (!fs.existsSync(filePath)) throw new Error("File tidak ditemukan: " + filePath);

  fs.mkdirSync(PROFILE, { recursive: true });
  const server = await startServer();
  const chromePath = await findChrome();
  const chrome = spawn(chromePath, [
    "--remote-debugging-port=" + PORT_CDP,
    "--user-data-dir=" + PROFILE,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-blink-features=AutomationControlled",
    "about:blank"
  ], { stdio: "ignore" });

  let local;
  let wa;
  try {
    await waitCdp();
    const localTarget = await newTab("http://127.0.0.1:" + PORT_HTTP + "/index.html");
    local = attach(localTarget.webSocketDebuggerUrl);
    await local.connect();
    await local.send("Page.addScriptToEvaluateOnNewDocument", {
      source: "window.__wssPayload = null; window.chrome = { runtime: { lastError: null, sendMessage: function (id, message, callback) { window.__wssPayload = message.payload; callback({ ok: true }); } } };"
    });
    await local.send("Page.navigate", { url: "http://127.0.0.1:" + PORT_HTTP + "/index.html" });
    await sleep(1200);

    const bytes = fs.readFileSync(filePath);
    const base64 = bytes.toString("base64");
    const type = FILE_MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    const name = path.basename(filePath);
    await local.evaluate(`(async function () {
      var binary = atob(${JSON.stringify(base64)});
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      var file = new File([bytes], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} });
      var dt = new DataTransfer();
      dt.items.add(file);
      var visual = document.getElementById("visual");
      visual.files = dt.files;
      visual.dispatchEvent(new Event("change"));
      document.getElementById("start").value = ${JSON.stringify(String(start))};
      document.getElementById("duration").value = ${JSON.stringify(String(duration))};
      document.getElementById("pack").value = ${JSON.stringify(pack)};
      document.getElementById("author").value = ${JSON.stringify(author)};
      document.getElementById("target").value = ${JSON.stringify(target)};
      document.getElementById("crop").checked = ${crop ? "true" : "false"};
      document.getElementById("sound-toggle").checked = ${withSound ? "true" : "false"};
      document.getElementById("go").click();
      return true;
    })()`, true);

    const state = await waitFor(async () => {
      const value = await local.evaluate(`({
        ready: !document.getElementById("result").hidden,
        status: document.getElementById("status").textContent
      })`);
      if (/Error:|^Gagal|Belum dipilih/.test(value.status) && !value.ready) throw new Error(value.status.trim());
      return value.ready ? value : null;
    }, 120000, "Generate stiker timeout");

    await local.evaluate(`document.getElementById("share").click()`, false);
    const payload = await waitFor(async () => await local.evaluate(`window.__wssPayload`), 15000, "Payload tidak terbentuk");
    const summary = {
      target: payload.target,
      withSound: payload.withSound,
      side: payload.side,
      fps: payload.fps,
      webpBytes: Math.ceil(payload.webp.length * 3 / 4),
      oggBytes: payload.ogg ? Math.ceil(payload.ogg.length * 3 / 4) : 0
    };
    console.log("GENERATED " + JSON.stringify(summary));
    if (flags.dry) {
      console.log("DRY " + JSON.stringify(payload).slice(0, 200) + " ...");
      return;
    }

    console.log("Membuka WA Web. Kalau belum login, scan QR sekali; profil ini dipakai ulang.");
    const waTarget = await newTab("https://web.whatsapp.com");
    wa = attach(waTarget.webSocketDebuggerUrl);
    await wa.connect();
    await waitFor(async () => await wa.evaluate(`(function () {
      try {
        return typeof window.require === "function" && Boolean(window.require("WAWebChatCollection"));
      } catch (e) { return false; }
    })()`), 180000, "WA Web belum siap. Scan QR dulu, lalu jalankan ulang script.");

    for (const name of ["lib/ogg.js", "lib/audio.js", "lib/wa.js"]) {
      const code = fs.readFileSync(path.join(ROOT, name), "utf8");
      await wa.evaluate(code, false);
    }

    const sent = await wa.evaluate(`(async function () {
      function bytes(value) {
        var text = atob(value);
        var result = new Uint8Array(text.length);
        for (var i = 0; i < text.length; i++) result[i] = text.charCodeAt(i);
        return result;
      }
      var payload = ${JSON.stringify(payload)};
      var sticker = {
        webp: new Blob([bytes(payload.webp)], { type: "image/webp" }),
        ogg: payload.ogg ? new Blob([bytes(payload.ogg)], { type: "audio/ogg; codecs=opus" }) : null,
        side: payload.side,
        fps: payload.fps,
        isAnimated: payload.isAnimated,
        seconds: payload.seconds,
        duration: payload.duration,
        withSound: payload.withSound
      };
      var message = await window.WSSound.wa.publish(sticker, { target: payload.target });
      return { ok: true, id: message && message.id };
    })()`, true);
    console.log("SENT " + JSON.stringify(sent));
  } finally {
    if (local) local.close();
    if (wa) wa.close();
    chrome.kill();
    server.close();
  }
}

main().catch((error) => {
  console.log("FAIL " + (error && error.message ? error.message : String(error)));
  process.exitCode = 1;
});
