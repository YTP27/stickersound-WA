(function () {
  var NS = (window.WSSound = window.WSSound || {});
  var TE = new TextEncoder();

  function tag(bytes, offset) {
    return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
  }

  function readChunks(bytes) {
    if (tag(bytes, 0) !== "RIFF" || tag(bytes, 8) !== "WEBP") throw new Error("WebP tidak valid");
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var out = [];
    var i = 12;
    while (i + 8 <= bytes.length) {
      var fourcc = tag(bytes, i);
      var size = dv.getUint32(i + 4, true);
      out.push({ fourcc: fourcc, data: bytes.subarray(i + 8, i + 8 + size) });
      i += 8 + size + (size & 1);
    }
    return out;
  }

  function chunk(fourcc, data) {
    var pad = data.length & 1;
    var out = new Uint8Array(8 + data.length + pad);
    out.set(TE.encode(fourcc), 0);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
  }

  function concat(parts) {
    var len = 0;
    for (var i = 0; i < parts.length; i++) len += parts[i].length;
    var out = new Uint8Array(len);
    var pos = 0;
    for (var j = 0; j < parts.length; j++) {
      out.set(parts[j], pos);
      pos += parts[j].length;
    }
    return out;
  }

  function u24(arr, off, value) {
    arr[off] = value & 255;
    arr[off + 1] = (value >> 8) & 255;
    arr[off + 2] = (value >> 16) & 255;
  }

  async function encodeFrame(bitmap, quality, canvas, ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    var blob = await canvas.convertToBlob({ type: "image/webp", quality: quality });
    if (blob.type !== "image/webp") throw new Error("Browser tidak bisa membuat WebP");
    var bytes = new Uint8Array(await blob.arrayBuffer());
    var parts = readChunks(bytes).filter(function (c) {
      return c.fourcc === "ALPH" || c.fourcc === "VP8 " || c.fourcc === "VP8L";
    });
    if (!parts.some(function (c) { return c.fourcc === "VP8 " || c.fourcc === "VP8L"; })) {
      throw new Error("WebP tidak berisi gambar");
    }
    var payload = concat(parts.map(function (c) { return chunk(c.fourcc, c.data); }));
    var hasAlpha = parts.some(function (c) { return c.fourcc === "ALPH" || c.fourcc === "VP8L"; });
    return { payload: payload, hasAlpha: hasAlpha };
  }

  function exif(meta) {
    var js = TE.encode(JSON.stringify(meta));
    var out = new Uint8Array(26 + js.length);
    var dv = new DataView(out.buffer);
    out.set([0x4d, 0x4d, 0x00, 0x2a], 0);
    dv.setUint32(4, 8);
    dv.setUint16(8, 1);
    dv.setUint16(10, 0x5741);
    dv.setUint16(12, 7);
    dv.setUint32(14, js.length);
    dv.setUint32(18, 26);
    dv.setUint32(22, 0);
    out.set(js, 26);
    return out;
  }

  function header(body) {
    var riff = new Uint8Array(12);
    riff.set(TE.encode("RIFF"), 0);
    new DataView(riff.buffer).setUint32(4, 4 + body.length, true);
    riff.set(TE.encode("WEBP"), 8);
    return concat([riff, body]);
  }

  function build(frames, meta, side, still) {
    var ex = exif(meta);
    var anyAlpha = frames.some(function (f) { return f.hasAlpha; });
    var vp8x = new Uint8Array(10);
    vp8x[0] = (anyAlpha ? 0x10 : 0) | 0x08 | (still ? 0 : 0x02);
    u24(vp8x, 4, side - 1);
    u24(vp8x, 7, side - 1);
    var parts = [chunk("VP8X", vp8x)];
    if (!still) {
      parts.push(chunk("ANIM", new Uint8Array(6)));
    }
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i];
      if (still && i > 0) break;
      if (!still) {
        var hdr = new Uint8Array(16);
        u24(hdr, 0, 0);
        u24(hdr, 3, 0);
        u24(hdr, 6, side - 1);
        u24(hdr, 9, side - 1);
        u24(hdr, 12, Math.max(1, Math.min(0xffffff, Math.round(f.durationMs))));
        hdr[15] = 0x02;
        parts.push(chunk("ANMF", concat([hdr, f.payload])));
      } else {
        parts.push(f.payload);
      }
    }
    parts.push(chunk("EXIF", ex));
    return header(concat(parts));
  }

  NS.webp = { encodeFrame: encodeFrame, build: build, exif: exif, readChunks: readChunks };
})();
