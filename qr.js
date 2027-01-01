// A small QR code maker: version 5, error level L, mask 0. Room for 106 bytes, which is plenty for a link.
// ponytail: one size only. Use a library if longer text ever needs a code.
function qrModules(text) {
  const SIZE = 37,
    DATA = 108,
    EC = 26,
    bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > DATA - 2) throw Error('Too long for the code');

  // The bits: byte mode, how many, the bytes, an end mark, then filler.
  const bits = [];
  const put = (v, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1);
  };
  put(4, 4);
  put(bytes.length, 8);
  bytes.forEach(b => put(b, 8));
  put(0, 4);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; data.length < DATA; i++) data.push(i % 2 ? 17 : 236);

  // Reed-Solomon, over GF(256) with 285.
  const exp = [],
    log = [];
  for (let i = 0, x = 1; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x = x & 128 ? (x << 1) ^ 285 : x << 1;
  }
  const mul = (a, b) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);
  let gen = [1];
  for (let i = 0; i < EC; i++) gen = [...gen, 0].map((c, k) => c ^ mul(gen[k - 1] || 0, exp[i]));
  const rest = [...data, ...Array(EC).fill(0)];
  for (let i = 0; i < DATA; i++) {
    const f = rest[i];
    gen.forEach((g, k) => (rest[i + k] ^= mul(g, f)));
  }
  const all = [...data, ...rest.slice(DATA)];

  // The fixed parts.
  const m = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  const square = (r, c, n, on) => {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (m[r + y]?.[c + x] !== undefined) m[r + y][c + x] = on(Math.max(Math.abs(y - (n - 1) / 2), Math.abs(x - (n - 1) / 2)));
  };
  for (const [r, c] of [
    [-1, -1],
    [-1, SIZE - 8],
    [SIZE - 8, -1],
  ])
    square(r, c, 9, d => +(d !== 2 && d !== 4));
  square(28, 28, 5, d => +(d !== 1));
  for (let i = 8; i < SIZE - 8; i++) m[6][i] = m[i][6] = +(i % 2 === 0);
  m[SIZE - 8][8] = 1;
  const FORMAT = 0b111011111000100; // level L, mask 0
  for (let i = 0; i < 15; i++) {
    const bit = (FORMAT >> i) & 1;
    m[i < 6 ? i : i < 8 ? i + 1 : SIZE - 15 + i][8] = bit;
    m[8][i < 8 ? SIZE - 1 - i : i < 9 ? 7 : 14 - i] = bit;
  }

  // The bits, in pairs of columns, up and down from the right.
  let n = 0;
  for (let right = SIZE - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let k = 0; k < SIZE; k++)
      for (const c of [right, right - 1]) {
        const r = up ? SIZE - 1 - k : k;
        if (m[r][c] !== null) continue;
        m[r][c] = (((all[n >> 3] ?? 0) >> (7 - (n & 7))) & 1) ^ +((r + c) % 2 === 0);
        n++;
      }
  }
  return m;
}
function drawQr(canvas, text) {
  const m = qrModules(text),
    edge = 4, // the quiet space around it
    size = m.length + edge * 2,
    ctx = canvas.getContext('2d');
  canvas.width = canvas.height = size * 5;
  ctx.scale(5, 5);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000';
  m.forEach((row, r) => row.forEach((on, c) => on && ctx.fillRect(c + edge, r + edge, 1, 1)));
}
