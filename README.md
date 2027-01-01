# Share Files

Send text and files straight from one device to another, in the browser. No accounts, no uploads.

1. Open the page on both devices.
2. Type the three words from one device on the other, or scan the code.
3. Tap **Yes, connect**, then send from either side.

Both pages have to stay open. Files can be up to 200 MB each.

## What goes where

- Text and files go directly between the two browsers over WebRTC, which encrypts them. There is no relay, so if a direct link is not possible (a VPN, or some office networks), it does not connect.
- The free [PeerJS](https://peerjs.com) server introduces the two devices. It sees the three words and the connection details, such as internet addresses, and never the files.
- Google's and Cloudflare's STUN servers tell each device its own internet address.

## Running it

It is a plain static page with no build step: `python3 -m http.server 8090`, then open <http://localhost:8090>.

`node test/share.test.js` runs it in two real Chrome windows (needs Node 22 and Chrome, and the internet for PeerJS).

| File | What it does |
| --- | --- |
| `app.js` | Linking, sending and receiving |
| `qr.js` | Draws the code to scan |
| `lib/peerjs.min.js` | PeerJS 1.5.5 (MIT license, included in the file) |
