(function () {
  var NS = (window.WSSound = window.WSSound || {});
  var TE = new TextEncoder();
  var TABLE = new Uint32Array(256);

  for (var i = 0; i < 256; i++) {
    var r = i << 24;
    for (var j = 0; j < 8; j++) {
      r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    }
    TABLE[i] = r >>> 0;
  }

  function crc32(bytes) {
    var c = 0;
    for (var i = 0; i < bytes.length; i++) {
      c = ((c << 8) ^ TABLE[((c >>> 24) ^ bytes[i]) & 0xff]) >>> 0;
    }
    return c >>> 0;
  }

  function lacing(len) {
    var out = [];
    while (len >= 255) {
      out.push(255);
      len -= 255;
    }
    out.push(len);
    return out;
  }

  function page(headerType, granule, serial, sequence, packets) {
    var segments = [];
    for (var i = 0; i < packets.length; i++) {
      segments.push.apply(segments, lacing(packets[i].length));
    }
    if (segments.length > 255) throw new Error("Halaman Ogg terlalu penuh");
    var bodyLen = 0;
    for (var j = 0; j < packets.length; j++) bodyLen += packets[j].length;
    var out = new Uint8Array(27 + segments.length + bodyLen);
    var dv = new DataView(out.buffer);
    out.set(TE.encode("OggS"), 0);
    out[4] = 0;
    out[5] = headerType;
    dv.setBigUint64(6, BigInt(granule), true);
    dv.setUint32(14, serial >>> 0, true);
    dv.setUint32(18, sequence >>> 0, true);
    dv.setUint32(22, 0, true);
    out[26] = segments.length;
    out.set(segments, 27);
    var pos = 27 + segments.length;
    for (var k = 0; k < packets.length; k++) {
      out.set(packets[k], pos);
      pos += packets[k].length;
    }
    dv.setUint32(22, crc32(out), true);
    return out;
  }

  function opusHead(preSkip) {
    var b = new Uint8Array(19);
    b.set(TE.encode("OpusHead"), 0);
    b[8] = 1;
    b[9] = 1;
    new DataView(b.buffer).setUint16(10, preSkip, true);
    new DataView(b.buffer).setUint32(12, 48000, true);
    return b;
  }

  function opusTags(vendor) {
    var v = TE.encode(vendor);
    var b = new Uint8Array(8 + 4 + v.length + 4);
    b.set(TE.encode("OpusTags"), 0);
    new DataView(b.buffer).setUint32(8, v.length, true);
    b.set(v, 12);
    return b;
  }

  function preSkipFrom(description) {
    try {
      var d = description instanceof ArrayBuffer
        ? new Uint8Array(description)
        : new Uint8Array(description.buffer || description);
      if (d.length >= 12 && String.fromCharCode.apply(null, d.subarray(0, 8)) === "OpusHead") {
        return d[10] | (d[11] << 8);
      }
    } catch (e) {}
    return 312;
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

  function writeOgg(packets, options) {
    options = options || {};
    if (!packets.length) throw new Error("Audio kosong");
    var preSkip = options.preSkip == null ? 312 : options.preSkip;
    var totalSamples = options.totalSamples == null ? packets.length * 960 : options.totalSamples;
    var serial = options.serial == null ? (Math.random() * 0xffffffff) >>> 0 : options.serial >>> 0;
    var pages = [];
    var seq = 0;
    pages.push(page(0x02, 0, serial, seq++, [opusHead(preSkip)]));
    pages.push(page(0x00, 0, serial, seq++, [opusTags(options.vendor || "WSSound")]));
    var perPage = 50;
    for (var i = 0; i < packets.length; i += perPage) {
      var group = packets.slice(i, i + perPage);
      var last = i + perPage >= packets.length;
      var done = (i + group.length) * 960;
      var granule = preSkip + (last ? totalSamples : Math.min(done, totalSamples));
      pages.push(page(last ? 0x04 : 0x00, granule, serial, seq++, group));
    }
    return concat(pages);
  }

  NS.ogg = { crc32: crc32, preSkipFrom: preSkipFrom, writeOgg: writeOgg };
})();
