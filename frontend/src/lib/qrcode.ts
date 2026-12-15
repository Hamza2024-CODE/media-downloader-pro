// Pure-TypeScript ISO/IEC 18004 QR Code encoder (Byte mode, EC Level L, Versions 1..12)

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    EXP[i] = EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function rsGeneratorPoly(ecLen: number): Uint8Array {
  let poly: number[] = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return Uint8Array.from(poly);
}

function rsEncode(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    for (let j = 0; j < ecLen - 1; j++) {
      res[j] = res[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    res[ecLen - 1] = gfMul(gen[ecLen], factor);
  }
  return res;
}

interface VersionSpec {
  version: number;
  ecPerBlock: number;
  blocks: Array<{ count: number; dataCw: number }>;
  align: number[];
}

const VERSIONS: VersionSpec[] = [
  { version: 1, ecPerBlock: 7, blocks: [{ count: 1, dataCw: 19 }], align: [] },
  { version: 2, ecPerBlock: 10, blocks: [{ count: 1, dataCw: 34 }], align: [6, 18] },
  { version: 3, ecPerBlock: 15, blocks: [{ count: 1, dataCw: 55 }], align: [6, 22] },
  { version: 4, ecPerBlock: 20, blocks: [{ count: 1, dataCw: 80 }], align: [6, 26] },
  { version: 5, ecPerBlock: 26, blocks: [{ count: 1, dataCw: 108 }], align: [6, 30] },
  { version: 6, ecPerBlock: 18, blocks: [{ count: 2, dataCw: 68 }], align: [6, 34] },
  { version: 7, ecPerBlock: 20, blocks: [{ count: 2, dataCw: 78 }], align: [6, 22, 38] },
  { version: 8, ecPerBlock: 24, blocks: [{ count: 2, dataCw: 97 }], align: [6, 24, 42] },
  { version: 9, ecPerBlock: 30, blocks: [{ count: 2, dataCw: 116 }], align: [6, 26, 46] },
  { version: 10, ecPerBlock: 18, blocks: [{ count: 2, dataCw: 68 }, { count: 2, dataCw: 69 }], align: [6, 28, 50] },
  { version: 11, ecPerBlock: 20, blocks: [{ count: 4, dataCw: 81 }], align: [6, 30, 54] },
  { version: 12, ecPerBlock: 24, blocks: [{ count: 2, dataCw: 92 }, { count: 2, dataCw: 93 }], align: [6, 32, 58] },
];

function formatBits(mask: number): number {
  // EC Level L = 01
  const data = (1 << 3) | (mask & 7);
  let rem = data << 10;
  const gen = 0x537;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= gen << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBits(version: number): number {
  let rem = version << 12;
  const gen = 0x1f25;
  for (let i = 17; i >= 12; i--) {
    if ((rem >> i) & 1) rem ^= gen << (i - 12);
  }
  return (version << 12) | rem;
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec =
    VERSIONS.find((v) => {
      const cap = v.blocks.reduce((a, b) => a + b.count * b.dataCw, 0);
      const headerBytes = v.version >= 10 ? 3 : 2;
      return bytes.length + headerBytes <= cap;
    }) || VERSIONS[VERSIONS.length - 1];

  const totalDataCw = spec.blocks.reduce((a, b) => a + b.count * b.dataCw, 0);
  const countBits = spec.version >= 10 ? 16 : 8;
  const maxBytes = totalDataCw - (spec.version >= 10 ? 3 : 2);
  const payload = bytes.length > maxBytes ? bytes.slice(0, maxBytes) : bytes;

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(payload.length, countBits);
  for (const b of payload) pushBits(b, 8);

  const totalDataBits = totalDataCw * 8;
  pushBits(0, Math.min(4, totalDataBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = new Uint8Array(totalDataCw);
  let cwIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    dataCw[cwIdx++] = byte;
  }
  const padBytes = [0xec, 0x11];
  let padToggle = 0;
  while (cwIdx < totalDataCw) {
    dataCw[cwIdx++] = padBytes[padToggle++ % 2];
  }

  // Split into RS blocks and interleave
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const grp of spec.blocks) {
    for (let c = 0; c < grp.count; c++) {
      const blk = dataCw.slice(offset, offset + grp.dataCw);
      offset += grp.dataCw;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, spec.ecPerBlock));
    }
  }

  const finalCodewords: number[] = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) finalCodewords.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of ecBlocks) {
      if (i < blk.length) finalCodewords.push(blk[i]);
    }
  }

  const size = spec.version * 4 + 17;
  const grid: number[][] = Array.from({ length: size }, () => new Array(size).fill(-1));
  const reserved: boolean[][] = Array.from({ length: size }, () => new Array(size).fill(false));

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r][c] = dark ? 1 : 0;
      reserved[r][c] = true;
    }
  };

  const drawFinder = (tr: number, tc: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const dark =
          r >= 0 &&
          r <= 6 &&
          c >= 0 &&
          c <= 6 &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFn(tr + r, tc + c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Dark module
  setFn(size - 8, 8, true);

  // Alignment patterns
  const centers = spec.align;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const r0 = centers[i];
      const c0 = centers[j];
      if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setFn(r0 + dr, c0 + dc, dark);
        }
      }
    }
  }

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  // Version info (V7+)
  if (spec.version >= 7) {
    const vb = versionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vb >> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFn(r, c, dark);
      setFn(c, r, dark);
    }
  }

  // Place data bits in zig-zag
  const bitstream: number[] = [];
  for (const cw of finalCodewords) {
    for (let b = 7; b >= 0; b--) bitstream.push((cw >> b) & 1);
  }

  let bitIdx = 0;
  let dirUp = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = dirUp ? size - 1 - i : i;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (!reserved[r][c]) {
          grid[r][c] = bitIdx < bitstream.length ? bitstream[bitIdx++] : 0;
        }
      }
    }
    dirUp = !dirUp;
  }

  // Choose lowest penalty mask among 0..3 for fast clean encoding
  let bestMask = 0;
  let bestScore = Infinity;
  const maskFns = [
    (r: number, c: number) => (r + c) % 2 === 0,
    (r: number) => r % 2 === 0,
    (_r: number, c: number) => c % 3 === 0,
    (r: number, c: number) => (r + c) % 3 === 0,
  ];

  const evaluate = (mGrid: number[][]): number => {
    let score = 0;
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (mGrid[r][c] === mGrid[r][c - 1]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else {
          run = 1;
        }
      }
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (mGrid[r][c] === mGrid[r - 1][c]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else {
          run = 1;
        }
      }
    }
    return score;
  };

  let bestGrid: number[][] = grid;
  for (let m = 0; m < maskFns.length; m++) {
    const copy = grid.map((row, r) =>
      row.map((val, c) => (!reserved[r][c] && maskFns[m](r, c) ? val ^ 1 : val)),
    );
    const fb = formatBits(m);
    for (let i = 0; i < 6; i++) copy[8][i] = (fb >> (14 - i)) & 1;
    copy[8][7] = (fb >> 8) & 1;
    copy[8][8] = (fb >> 7) & 1;
    copy[7][8] = (fb >> 6) & 1;
    for (let i = 9; i < 15; i++) copy[14 - i][8] = (fb >> (14 - i)) & 1;
    for (let i = 0; i < 8; i++) copy[8][size - 1 - i] = (fb >> i) & 1;
    for (let i = 0; i < 7; i++) copy[size - 1 - i][8] = (fb >> (14 - i)) & 1;

    const sc = evaluate(copy);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = m;
      bestGrid = copy;
    }
  }
  void bestMask;

  return bestGrid.map((row) => row.map((cell) => cell === 1));
}
