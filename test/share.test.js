// Runs the page in two real Chrome windows that link over PeerJS. node test/share.test.js
const { spawn } = require('node:child_process'),
  assert = require('node:assert'),
  http = require('node:http'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const ROOT = path.join(__dirname, '..'),
  CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' },
  PORT = 9931;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(what, f, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100))
    if (
      await Promise.resolve()
        .then(f)
        .catch(() => false)
    )
      return; // the page may still be loading
  throw Error('Waited too long for: ' + what);
}
async function open(url) {
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${url}`, { method: 'PUT' })).json(),
    ws = new WebSocket(t.webSocketDebuggerUrl),
    waits = new Map(),
    errors = [];
  await new Promise(r => (ws.onopen = r));
  let id = 0;
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) waits.get(d.id)(d);
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description);
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text);
  };
  const send = (method, params = {}) => new Promise(r => (waits.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  await send('Runtime.enable');
  await send('Log.enable');
  return {
    errors,
    send,
    async run(code) {
      const { result } = await send('Runtime.evaluate', {
        expression: `(async () => {${code}})()`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
      return result.result.value;
    },
    async shot(file) {
      fs.writeFileSync(file, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'));
    },
  };
}
(async () => {
  const server = http
    .createServer((q, r) => {
      const f = path.join(ROOT, path.normalize(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
      if (!fs.existsSync(f)) return r.writeHead(404).end();
      r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain' }).end(fs.readFileSync(f));
    })
    .listen(0);
  await new Promise(r => server.once('listening', r));
  const url = `http://localhost:${server.address().port}/`,
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'share-')),
    chrome = spawn(
      CHROME,
      [
        '--headless=new',
        '--no-first-run',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        `--remote-debugging-port=${PORT}`,
        `--user-data-dir=${dir}`,
        'about:blank',
      ],
      { stdio: 'ignore' },
    );
  try {
    await until('Chrome', () =>
      fetch(`http://127.0.0.1:${PORT}/json/version`).then(
        () => true,
        () => false,
      ),
    );
    const a = await open(url);
    await until('the words', () => a.run("return !$('copyLink').disabled"));
    const words = await a.run("return $('words').textContent");
    assert.match(words, /^[a-z]+ [a-z]+ [a-z]+$/);
    // A real reader gets the link back from the code, where this browser has one.
    const read = await a.run(
      "if (!('BarcodeDetector' in window)) return 'none'; try { return (await new BarcodeDetector({ formats: ['qr_code'] }).detect($('qr')))[0]?.rawValue } catch (e) { return 'none ' + e.message }",
    );
    const link = url + '#' + words.replaceAll(' ', '-');
    if (/^none/.test(read)) console.log('QR code not read:', read);
    else assert.equal(read, link);
    if (process.env.SHOTS) await a.shot(path.join(process.env.SHOTS, 'share-1.png'));

    const b = await open(url);
    await until('page b', () => b.run("return !$('copyLink').disabled"));
    await b.run(`$('code').value = ${JSON.stringify(words.toUpperCase())}; $('join').requestSubmit()`);
    await until('the question', () => a.run("return !$('ask').hidden"));
    if (process.env.SHOTS) await a.shot(path.join(process.env.SHOTS, 'share-2.png'));
    // Nothing gets in before the yes, and the one who typed the words cannot say it for the other side.
    await b.run("say({ ok: true }); say({ text: 'too early' }); say({ file: { name: 'x', size: 3 } }); conn.send(new ArrayBuffer(3))");
    await sleep(500);
    assert.deepEqual(await a.run("return [linked, $('items').children.length]"), [false, 0]);
    await a.run("$('yes').click()");
    await until('the link', () => b.run('return linked'));

    // Text both ways, as text and never as page code.
    const text = '<img src=x onerror=alert(1)> héllo 👋\nline two';
    await b.run(`$('text').value = ${JSON.stringify(text)}; $('send').click()`);
    await until('the text', () => a.run("return !!document.querySelector('#items pre')"));
    assert.deepEqual(await a.run("return [document.querySelector('#items pre').textContent, document.images.length]"), [text, 0]);

    // Files: a big one, an empty one and one with a nasty name, sent together, arrive whole and in order.
    const HASH = "const hash = async x => [...new Uint8Array(await crypto.subtle.digest('SHA-256', x))].join();",
      began = Date.now();
    // The page's own rules keep a blob from being fetched, so keep what it was made from.
    await b.run(
      'window.made = []; const Real = Blob; window.Blob = class extends Real { constructor(p, o) { super(p, o); made.push([new Real(p), o.type]) } }',
    );
    const sent = await a.run(`${HASH}
      const big = new Uint8Array(30e6); for (let i = 0; i < big.length; i += 65536) crypto.getRandomValues(big.subarray(i, i + 65536));
      sendFiles([new File([big], 'big.bin'), new File([], 'empty.txt'), new File(['<script>1</script>'], '../a/page.html', { type: 'text/html' })]);
      return hash(big)`);
    await until('the files', () => b.run("return document.querySelectorAll('.save').length === 3"), 40000);
    console.log(`30 MB in ${((Date.now() - began) / 1000).toFixed(1)} s`);
    assert.deepEqual(await b.run(`${HASH} return [await hash(await made[0][0].arrayBuffer()), ...made.map(x => x[0].size), made[2][1]]`), [
      sent,
      30e6,
      0,
      18,
      'application/octet-stream', // a web page is only a file to save
    ]);
    const names = await b.run("return [...document.querySelectorAll('.save')].map(x => x.download)");
    assert(names.length === 3 && names.every(n => !n.includes('/')), names.join());

    // A file bigger than it said, or than is allowed, is dropped.
    await a.run("say({ file: { name: 'liar', size: 2 } }); conn.send(new ArrayBuffer(5)); say({ file: { name: 'huge', size: 1e12 } })");
    await sleep(500);
    assert.deepEqual(await b.run("return [coming, document.querySelectorAll('.save').length]"), [null, 3]);
    if (process.env.SHOTS) await b.shot(path.join(process.env.SHOTS, 'share-3.png'));

    // Disconnecting gives new words, and the old ones are used up.
    await b.run("$('bye').click()");
    await until('the goodbye', () => a.run("return !linked && !$('pair').hidden && !$('copyLink').disabled"));
    assert.notEqual(await a.run("return $('words').textContent"), words);
    assert.deepEqual([a.errors, b.errors], [[], []]);
    console.log('ok');
  } finally {
    chrome.kill();
    server.close();
  }
})().then(
  () => process.exit(0),
  e => {
    console.error(e);
    process.exit(1);
  },
);
