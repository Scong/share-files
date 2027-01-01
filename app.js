// Two pages, one link between them. One shows three words, the other types them, and the first one says yes.
// What goes over the link: JSON text for messages, and raw pieces for the file that was announced last.

const $ = id => document.getElementById(id);
const WORDS =
  'apple arrow badge baker banjo beach berry bison blanket boat bottle branch bread brick bridge brush bucket button cabin cactus camel candle canoe carpet carrot castle cedar cello chalk cherry circus clock cloud clover coconut comet copper coral cotton cricket crown cup daisy desert dolphin donkey dragon drum eagle ember engine falcon feather fern fiddle flute forest fossil fox garden garlic ginger giraffe glacier globe goose grape guitar hammer harbor hazel hedge helmet heron honey igloo island ivory jacket jaguar jelly jungle kettle kitten koala ladder lagoon lantern laurel lemon lily lizard lobster magnet mango maple marble meadow melon mirror mitten moose mountain muffin needle noodle oak oasis ocean olive onion orange orchid otter owl paddle panda paper parrot peach pebble pelican pencil penguin pepper piano pickle pigeon pillow planet plum pocket pony potato pumpkin puppet puzzle quartz rabbit raccoon radish raven ribbon river robin rocket saddle salmon sandal scarf shell silver sparrow spider spoon squirrel stone sunset swan table tiger timber tomato topaz tractor trumpet tulip tunnel turnip turtle umbrella valley velvet violet violin waffle wagon walnut walrus whale willow window winter wizard yogurt zebra zipper'.split(
    ' ',
  );
const PREFIX = 'share-files-',
  PIECE = 64 * 1024,
  MAX_FILE = 200 * 1024 * 1024,
  MAX_TEXT = 5e6,
  AHEAD = 1024 * 1024, // how much may wait to be sent, so a big file does not fill the memory
  JOIN_TIME = 20000;
// Only these help two browsers find their own address. Nothing is relayed: no direct link, no connection.
const PEER_OPTS = { config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };

let peer,
  conn = null, // the other device, or one that is asking
  linked = false, // both sides said yes
  coming = null, // the file being received
  queue = Promise.resolve(), // one thing is sent at a time
  timer;

const status = text => ($('status').textContent = text);
const say = message => conn.send(JSON.stringify(message));
function show(part) {
  for (const id of ['pair', 'ask', 'share']) $(id).hidden = id !== part;
}
function newWords() {
  return [...crypto.getRandomValues(new Uint32Array(3))].map(n => WORDS[n % WORDS.length]).join('-');
}
const deviceName = () =>
  (/iPhone|iPad|Android|Windows|Mac|Linux|CrOS/.exec(navigator.userAgent)?.[0] || 'device').replace('CrOS', 'Chromebook');
const sizeText = n => (n < 1e3 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1e3)} KB` : `${(n / 1e6).toFixed(1)} MB`);

// ---------- linking ----------
function host(text = 'Waiting for your other device.') {
  reset();
  show('pair');
  status('Getting ready…');
  const code = newWords(),
    mine = (peer = new Peer(PREFIX + code, PEER_OPTS));
  mine.on('open', () => {
    if (peer !== mine) return;
    const link = `${location.origin}${location.pathname}#${code}`;
    $('words').textContent = code.replaceAll('-', ' ');
    $('copyLink').disabled = false;
    $('copyLink').onclick = () => copy(link, $('copyLink'));
    try {
      drawQr($('qr'), link);
      $('qr').hidden = false;
    } catch {
      $('qr').hidden = true; // a very long address: the words still work
    }
    status(text);
  });
  mine.on('connection', c => {
    if (conn) return c.on('open', () => c.close()); // one at a time
    take(c, false);
  });
  keepUp(mine);
}
function join(code) {
  reset();
  status('Connecting…');
  const mine = (peer = new Peer(PEER_OPTS));
  mine.on('open', () => peer === mine && !conn && take(mine.connect(PREFIX + code, { reliable: true, serialization: 'raw' }), true));
  timer = setTimeout(() => host('Could not connect. Use the same Wi-Fi, turn off any VPN, and check the words.'), JOIN_TIME);
  keepUp(mine);
}
function keepUp(mine) {
  mine.on('disconnected', () => setTimeout(() => !mine.destroyed && mine.disconnected && mine.reconnect(), 3000)); // the matchmaker only
  mine.on('error', e => {
    if (peer !== mine || linked) return;
    if (e.type === 'unavailable-id') return host();
    if (e.type === 'peer-unavailable') return host('No device has those words. Check them, and keep the other page open.');
    status('No connection to the internet. Reload the page to try again.');
  });
}
function take(c, asking) {
  conn = c;
  c.on('open', () => {
    if (conn !== c) return;
    if (!asking) return;
    clearTimeout(timer);
    say({ hello: deviceName() });
    status('Now tap "Yes, connect" on the other device.');
  });
  c.on('data', d => conn === c && got(d, asking));
  const gone = () =>
    conn === c && host(linked ? 'The other device left. Here are new words to connect again.' : 'Not connected. Here are new words.');
  c.on('close', gone);
  c.on('error', gone);
}
function reset() {
  clearTimeout(timer);
  const old = peer;
  peer = conn = null;
  linked = false;
  if (coming) coming.fail();
  coming = null;
  $('words').textContent = '';
  $('copyLink').disabled = true;
  $('qr').hidden = true;
  history.replaceState(null, '', location.pathname); // the words are used up
  old?.destroy();
}
function link() {
  linked = true;
  show('share');
  status('Connected. Send something from either device.');
}

// ---------- what comes in ----------
// Nothing counts before both sides agreed, and everything is checked: the other page may not be this one.
function got(d, asking) {
  if (typeof d !== 'string') return linked && piece(d);
  let m;
  try {
    m = JSON.parse(d);
  } catch {
    return;
  }
  if (!m || typeof m !== 'object') return;
  if (!linked) {
    if (asking && m.ok === true) link();
    else if (!asking && typeof m.hello === 'string') {
      $('who').textContent = `${m.hello.slice(0, 30)} typed your words. Is it yours?`;
      show('ask');
      status('A device wants to connect.');
    }
    return;
  }
  if (typeof m.text === 'string') return gotText(m.text.slice(0, MAX_TEXT));
  if (m.file) startFile(m.file);
}
$('yes').onclick = () => {
  if (!conn?.open) return host();
  say({ ok: true });
  link();
};
$('no').onclick = () => host();
$('bye').onclick = () => host();

function gotText(text) {
  const li = item('Text received'),
    pre = document.createElement('pre'),
    b = document.createElement('button');
  pre.textContent = text;
  b.textContent = 'Copy';
  b.className = 'main';
  b.onclick = () => copy(text, b);
  li.append(pre, b);
}
function startFile({ name, size, type }) {
  if (coming) coming.fail();
  coming = null;
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_FILE) return;
  const shown = String(name || 'file')
      .replace(/[/\\\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '_')
      .slice(0, 200),
    li = item(shown, `Receiving ${sizeText(size)}`),
    bar = progress(li, size);
  const now = (coming = {
    size,
    have: 0,
    parts: [],
    bar,
    fail: () => {
      bar.remove();
      note(li, 'Stopped before the end. Send it again.');
    },
    done: () => {
      bar.remove();
      note(li, `Received, ${sizeText(size)}`);
      const a = document.createElement('a');
      // Photos, videos, sound and PDF keep their type. Everything else is only a file to save.
      a.href = URL.createObjectURL(
        new Blob(now.parts, {
          type: /^(image\/(png|jpeg|gif|webp|heic)|(video|audio)\/[\w.+-]+|application\/pdf)$/.test(type)
            ? type
            : 'application/octet-stream',
        }),
      );
      a.download = shown;
      a.className = 'save';
      a.textContent = 'Save';
      li.append(a);
    },
  });
  if (!size) finish();
}
function piece(d) {
  const size = d?.byteLength;
  if (!coming || !size) return;
  if (coming.have + size > coming.size) {
    coming.fail();
    coming = null;
    return;
  }
  coming.parts.push(d);
  coming.have += size;
  coming.bar.value = coming.have;
  if (coming.have === coming.size) finish();
}
function finish() {
  coming.done();
  coming = null;
}

// ---------- what goes out ----------
const later = job => (queue = queue.then(job).catch(() => {}));
function sendText() {
  const text = $('text').value;
  if (!text || !linked) return;
  if (text.length > MAX_TEXT) return status('That text is too long. Send it as a file.');
  $('text').value = '';
  const to = conn;
  later(() => {
    if (conn !== to) return;
    say({ text });
    item('Text sent', text.length > 80 ? text.slice(0, 80) + '…' : text);
  });
}
function sendFiles(files) {
  if (!linked) return status('Connect your other device first.');
  const to = conn;
  for (const f of files) {
    if (f.size > MAX_FILE) {
      item(f.name, `Too big to send: ${sizeText(f.size)}. The most is ${sizeText(MAX_FILE)}.`);
      continue;
    }
    const li = item(f.name, `Waiting to send, ${sizeText(f.size)}`);
    later(() => sendFile(f, li, to));
  }
}
async function sendFile(f, li, to) {
  const bar = progress(li, f.size),
    here = () => conn === to && linked && to.open;
  try {
    if (!here()) throw Error('gone');
    note(li, `Sending ${sizeText(f.size)}`);
    say({ file: { name: f.name, size: f.size, type: f.type } });
    for (let at = 0; at < f.size; at += PIECE) {
      const part = await f.slice(at, at + PIECE).arrayBuffer();
      while (here() && to.dataChannel.bufferedAmount > AHEAD) await new Promise(r => setTimeout(r, 20));
      if (!here()) throw Error('gone');
      to.send(part);
      bar.value = at + part.byteLength;
    }
    note(li, `Sent, ${sizeText(f.size)}`);
  } catch {
    note(li, 'Not sent. Connect and try again.');
  }
  bar.remove();
}

// ---------- the page ----------
function item(title, text = '') {
  const li = document.createElement('li'),
    b = document.createElement('b'),
    p = document.createElement('span');
  b.textContent = title;
  p.className = 'hint';
  p.textContent = text;
  li.append(b, p);
  $('items').prepend(li);
  return li;
}
const note = (li, text) => (li.querySelector('.hint').textContent = text);
function progress(li, max) {
  const bar = Object.assign(document.createElement('progress'), { max: max || 1, value: 0 });
  li.append(bar);
  return bar;
}
async function copy(text, b) {
  const was = b.textContent;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // plain http: the old way still works
    const box = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    if (!done) return status('Could not copy. Select the text and copy it by hand.');
  }
  b.textContent = 'Copied';
  setTimeout(() => (b.textContent = was), 1500);
}
const codeFrom = text =>
  text
    .trim()
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
    .join('-');
$('join').onsubmit = e => {
  e.preventDefault();
  const code = codeFrom($('code').value.split('#').pop()); // a pasted link works too
  if (code.split('-').length !== 3) return status('Type all three words.');
  join(code);
};
$('send').onclick = sendText;
$('text').onkeydown = e => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) sendText();
};
$('pick').onclick = () => $('files').click();
$('files').onchange = () => {
  sendFiles([...$('files').files]);
  $('files').value = '';
};
addEventListener('paste', e => e.clipboardData.files.length && (e.preventDefault(), sendFiles([...e.clipboardData.files])));
addEventListener('dragover', e => {
  e.preventDefault();
  document.body.classList.add('drop');
});
addEventListener('dragleave', e => !e.relatedTarget && document.body.classList.remove('drop'));
addEventListener('drop', e => {
  e.preventDefault();
  document.body.classList.remove('drop');
  sendFiles([...e.dataTransfer.files]);
});
const asked = codeFrom(location.hash);
if (asked.split('-').length === 3) join(asked);
else host();
