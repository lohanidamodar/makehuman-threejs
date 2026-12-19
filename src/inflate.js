/**
 * Minimal, zero-dependency, synchronous RFC 1951 raw DEFLATE decompressor.
 * Works identically in browsers, Web Workers, Node.js, Deno, and Bun.
 */

const LEN_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
]);
const LEN_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
]);
const DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
  257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145,
  8193, 12289, 16385, 24577,
]);
const DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
]);
const CL_ORDER = new Uint8Array([
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
]);

function buildHuffmanTable(lengths, numSyms) {
  let maxBits = 0;
  for (let i = 0; i < numSyms; i++) {
    if (lengths[i] > maxBits) maxBits = lengths[i];
  }
  if (maxBits === 0) {
    return { maxBits: 1, table: new Int32Array(2) };
  }

  const blCount = new Int32Array(maxBits + 1);
  for (let i = 0; i < numSyms; i++) {
    const len = lengths[i];
    if (len > 0) blCount[len]++;
  }

  const nextCode = new Int32Array(maxBits + 1);
  let code = 0;
  for (let bits = 1; bits <= maxBits; bits++) {
    code = (code + blCount[bits - 1]) << 1;
    nextCode[bits] = code;
  }

  // Flat lookup table indexed by bit-reversed code of width maxBits
  // Entry packing: (symbol << 5) | bitLength
  const tableSize = 1 << maxBits;
  const table = new Int32Array(tableSize);
  for (let sym = 0; sym < numSyms; sym++) {
    const len = lengths[sym];
    if (len === 0) continue;
    let c = nextCode[len]++;
    // Reverse len bits
    let rev = 0;
    for (let b = 0; b < len; b++) {
      rev = (rev << 1) | (c & 1);
      c >>= 1;
    }
    const entry = (sym << 5) | len;
    const step = 1 << len;
    for (let idx = rev; idx < tableSize; idx += step) {
      table[idx] = entry;
    }
  }
  return { maxBits, table };
}

const FIXED_LIT_TABLE = (() => {
  const lens = new Uint8Array(288);
  for (let i = 0; i <= 143; i++) lens[i] = 8;
  for (let i = 144; i <= 255; i++) lens[i] = 9;
  for (let i = 256; i <= 279; i++) lens[i] = 7;
  for (let i = 280; i <= 287; i++) lens[i] = 8;
  return buildHuffmanTable(lens, 288);
})();

const FIXED_DIST_TABLE = (() => {
  const lens = new Uint8Array(32);
  lens.fill(5);
  return buildHuffmanTable(lens, 32);
})();

/**
 * Inflate a raw RFC 1951 DEFLATE byte buffer synchronously.
 * @param {Uint8Array} src - Compressed bytes (raw deflate, no zlib/gzip header).
 * @param {number} [expectedSize] - Optional exact/estimated output byte length.
 * @returns {Uint8Array}
 */
export function inflateRaw(src, expectedSize = 0) {
  let out = new Uint8Array(expectedSize > 0 ? expectedSize : Math.max(256, src.length * 3));
  let outPos = 0;

  let bytePos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  const ensureOut = (needed) => {
    if (outPos + needed <= out.length) return;
    let newLen = out.length * 2;
    while (newLen < outPos + needed) newLen *= 2;
    const next = new Uint8Array(newLen);
    next.set(out.subarray(0, outPos));
    out = next;
  };

  const readBits = (n) => {
    while (bitCount < n) {
      bitBuf |= (src[bytePos++] || 0) << bitCount;
      bitCount += 8;
    }
    const val = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCount -= n;
    return val;
  };

  const decodeSym = (huff) => {
    const { maxBits, table } = huff;
    while (bitCount < maxBits && bytePos < src.length) {
      bitBuf |= src[bytePos++] << bitCount;
      bitCount += 8;
    }
    const entry = table[bitBuf & ((1 << maxBits) - 1)];
    const len = entry & 31;
    if (len === 0) {
      throw new Error("Invalid Huffman code in deflate stream");
    }
    bitBuf >>>= len;
    bitCount -= len;
    return entry >>> 5;
  };

  let isFinal = 0;
  while (!isFinal) {
    isFinal = readBits(1);
    const btype = readBits(2);

    if (btype === 0) {
      // Uncompressed block: align to byte boundary
      bitBuf = 0;
      bitCount = 0;
      const len = src[bytePos] | (src[bytePos + 1] << 8);
      const nlen = src[bytePos + 2] | (src[bytePos + 3] << 8);
      bytePos += 4;
      if ((len ^ 0xffff) !== nlen) {
        throw new Error("Corrupted stored block length in deflate stream");
      }
      ensureOut(len);
      out.set(src.subarray(bytePos, bytePos + len), outPos);
      bytePos += len;
      outPos += len;
    } else if (btype === 1 || btype === 2) {
      let litTable = FIXED_LIT_TABLE;
      let distTable = FIXED_DIST_TABLE;

      if (btype === 2) {
        const hlit = readBits(5) + 257;
        const hdist = readBits(5) + 1;
        const hclen = readBits(4) + 4;

        const clLens = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) {
          clLens[CL_ORDER[i]] = readBits(3);
        }
        const clTable = buildHuffmanTable(clLens, 19);

        const total = hlit + hdist;
        const codeLens = new Uint8Array(total);
        let idx = 0;
        while (idx < total) {
          const sym = decodeSym(clTable);
          if (sym < 16) {
            codeLens[idx++] = sym;
          } else if (sym === 16) {
            const repeat = readBits(2) + 3;
            const prev = codeLens[idx - 1];
            for (let r = 0; r < repeat; r++) codeLens[idx++] = prev;
          } else if (sym === 17) {
            const repeat = readBits(3) + 3;
            idx += repeat; // already zero-initialized
          } else if (sym === 18) {
            const repeat = readBits(7) + 11;
            idx += repeat; // already zero-initialized
          } else {
            throw new Error(`Unexpected code-length symbol ${sym}`);
          }
        }

        litTable = buildHuffmanTable(codeLens.subarray(0, hlit), hlit);
        distTable = buildHuffmanTable(codeLens.subarray(hlit, total), hdist);
      }

      while (true) {
        const sym = decodeSym(litTable);
        if (sym < 256) {
          ensureOut(1);
          out[outPos++] = sym;
        } else if (sym === 256) {
          break;
        } else {
          const lenIdx = sym - 257;
          const length = LEN_BASE[lenIdx] + (LEN_EXTRA[lenIdx] ? readBits(LEN_EXTRA[lenIdx]) : 0);
          const distSym = decodeSym(distTable);
          const dist = DIST_BASE[distSym] + (DIST_EXTRA[distSym] ? readBits(DIST_EXTRA[distSym]) : 0);
          ensureOut(length);
          let copySrc = outPos - dist;
          for (let i = 0; i < length; i++) {
            out[outPos++] = out[copySrc++];
          }
        }
      }
    } else {
      throw new Error(`Invalid deflate block type ${btype}`);
    }
  }

  return outPos === out.length ? out : out.subarray(0, outPos);
}

/**
 * Decode Base64 string to Uint8Array in both browsers and Node.js.
 * @param {string} b64
 * @returns {Uint8Array}
 */
export function decodeBase64(b64) {
  if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
    const buf = Buffer.from(b64, "base64");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}
