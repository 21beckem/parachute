// This file contains AI-generated code.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, deferred, flush } = require('./helpers/mesh-app.cjs');

test('both permissions must succeed before the five-second window; each sensor is requested once', async t => {
    const { client } = setup(t);
    const audio = deferred(), geo = deferred();
    const a = client(1, { audio, geo });
    await a.c.loading;
    const pending = a.c.begin('A');
    audio.resolve({ getTracks: () => [{ stop() {} }] });
    await a.advance(10000);
    assert.equal(a.events.some(event => event.type === 'discovery-warmup-start'), false);
    geo.resolve({ coords: {} }); await flush();
    assert.equal(a.events.some(event => event.type === 'discovery-scanner-ready'), true);
    assert.equal(a.events.find(event => event.type === 'discovery-warmup-start').at, 10000);
    await a.advance(4999); assert.equal(a.c.active, false);
    await a.advance(1); assert.equal(await pending, true);
    assert.equal(a.permissionCalls.audio, 1);
    assert.equal(a.permissionCalls.location, 1);
    assert.notEqual(a.c.panel.open, true, 'connecting leaves the nearby panel closed');
});

test('a slow analyzer keeps sharing locked beyond five seconds', async t => {
    const { client } = setup(t);
    const beginResult = deferred();
    const a = client(1, { beginResult });
    await a.c.loading;
    const pending = a.c.begin('A'); await flush();
    assert.equal(a.events.some(event => event.type === 'discovery-scanner-ready'), false);
    await a.advance(8000); assert.equal(a.c.active, false);
    beginResult.resolve({ success: true }); await flush(); await a.advance(0);
    assert.equal(await pending, true);
});

test('location failure restores browser APIs, stops the microphone, and explains the error', async t => {
    const { client } = setup(t);
    const geo = deferred();
    const a = client(1, { geo });
    const audioAPI = a.browserAPIs.mediaDevices.getUserMedia;
    const locationAPI = a.browserAPIs.geolocation.getCurrentPosition;
    const messages = [];
    const pending = a.c.begin('A', message => messages.push(message)); await flush();
    assert.equal(a.permissionCalls.locationOptions.timeout, 30000);
    assert.equal(a.permissionCalls.locationOptions.maximumAge, 60000);
    geo.reject({ code: 3, message: 'Timeout' });
    assert.equal(await pending, false);
    assert.match(messages.at(-1), /Finding your location timed out/);
    assert.equal(a.stopped, 1);
    assert.equal(a.browserAPIs.mediaDevices.getUserMedia, audioAPI);
    assert.equal(a.browserAPIs.geolocation.getCurrentPosition, locationAPI);
});

test('nearby identities are text and sending needs no recipient selection', async t => {
    const { client, start, match } = setup(t);
    const a = client(1), b = client(2);
    await start(a, 'A'); await start(b, '<b>B</b>'); match(a, b); await flush();
    assert.equal(a.c.send.disabled, false);
    assert.equal(a.element('nearby-devices').children[0].children[0].textContent, '<b>B</b>');
    assert.equal(a.c.channels.size, 0);
    a.c.receiveMessage({ from: 99, msg: { version: 2, type: 'offer', id: 'unknown' } });
    assert.equal(a.c.channels.size, 0);
});

test('an active file offer survives a sound-match loss without inventing nearby peers', async t => {
    const { client, start, match, unmatch } = setup(t);
    const a = client(1), b = client(2);
    await start(a, 'A'); await start(b, 'B'); match(a, b); await flush();
    const bytes = Uint8Array.from({ length: 150000 }, (_, i) => i % 251);
    const flight = a.sharing.send({ files: [new File([bytes], 'room-change.bin')] }); await flush();
    unmatch(a, b); await flush();
    assert.equal(a.mesh.peers.length, 0);
    assert.equal(a.c.channels.get(2).open, true);
    assert.equal(b.c.channels.get(1).open, true);
    b.catchOffer(1); await flight;
    const receivedURL = [...b.sharing.entries][0].items[0].link.href;
    assert.deepEqual(new Uint8Array(await (await fetch(receivedURL)).arrayBuffer()), bytes);
    match(a, b); await flush();
    const link = b.sharing.send({ url: 'https://example.com/return' }); await flush();
    a.catchOffer(2); await link;
    assert.equal([...a.sharing.entries][0].items[0].link.href, 'https://example.com/return');
});

test('a sustained relay failure closes only that peer after its recovery grace period', async t => {
    const { client, start, match } = setup(t);
    const a = client(1), b = client(2), c = client(3);
    await start(a, 'A'); await start(b, 'B'); await start(c, 'C');
    match(a, b); match(a, c); await flush();
    b.mesh.connected = false;
    const flight = a.sharing.send({ url: 'https://example.com/' }); await flush();
    assert.equal(a.c.channels.has(2), true, 'a single failure preserves the offer');
    assert.equal(a.c.channels.get(3).open, true);
    c.catchOffer(1); await flush();
    await a.advance(30000);
    await flight;
    assert.equal(a.c.channels.has(2), false);
    assert.equal(c.sharing.entries.size, 1);
    assert.match(a.element('transfer-status').textContent, /1 delivered.*1 unavailable/);
});

test('quiet but reachable pages remain nearby beyond the sound grace period', async t => {
    const { client, start, match, unmatch } = setup(t);
    const a = client(1), b = client(2);
    await start(a); await start(b); match(a, b); await flush();
    unmatch(a, b);
    await a.advance(15000); await b.advance(15000);
    assert.deepEqual([...a.c.nearbyPeers()], [2]);
    assert.match(a.element('nearby-devices').children[0].children[0].textContent, /Signal interrupted/);
    assert.equal(a.c.send.disabled, false);
    const delivery = a.sharing.send({ url: 'https://example.com/quiet' }); await flush();
    b.catchOffer(1); await delivery;
    assert.equal(b.sharing.entries.size, 1);
    match(a, b); await flush(); unmatch(a, b);
    await a.advance(29999); assert.equal(a.c.send.disabled, false);
    await a.advance(1); assert.equal(a.c.send.disabled, false);
    assert.deepEqual([...a.c.nearbyPeers()], [2]);
    assert.equal(a.mesh.peers.length, 0, 'the upstream discovery list is untouched');
});

test('deliveries and later offers still work in a quiet room with no renewed match', async t => {
    const { client, start, match, unmatch } = setup(t);
    const a = client(1), b = client(2);
    await start(a); await start(b); match(a, b); await flush();
    const delivery = a.sharing.send({ files: [new File(['quiet delivery'], 'quiet.txt')] }); await flush();
    unmatch(a, b);
    await a.advance(30000); await b.advance(30000);
    assert.equal(a.c.nearbyPeers().length, 1);
    assert.equal(a.c.channels.get(2).open, true);
    b.catchOffer(1); await delivery;
    assert.equal(b.sharing.entries.size, 1);
    const next = a.sharing.send({ url: 'https://example.com/new' }); await flush();
    b.catchOffer(1); await next;
    assert.equal(b.sharing.entries.size, 2);
});

test('an explicit departure immediately removes a waiting peer even before any offer', async t => {
    const { client, start, match, unmatch } = setup(t);
    const a = client(1), b = client(2);
    await start(a); await start(b); match(a, b); await flush();
    assert.equal(a.c.channels.size, 0);
    unmatch(a, b);
    b.c.stopDiscovery(); await flush();
    assert.equal(a.c.nearbyPeers().length, 0);
    assert.equal(a.c.send.disabled, true);
});

test('server disconnect during startup never enables sharing', async t => {
    const { client } = setup(t);
    const a = client(1);
    await a.c.loading;
    const pending = a.c.begin('A'); await flush();
    a.mesh.connected = false; a.mesh.emit('disconnected'); await a.advance(5000);
    assert.equal(await pending, false);
    assert.equal(a.c.send.disabled, true);
    a.c.stopDiscovery(); assert.equal(a.reloads, 1);
});

test('a returning browser replaces its old relay ID even if upstream still lists both', async t => {
    const { client, start, match } = setup(t);
    const storage = new Map();
    const a = client(1), old = client(2, { storage });
    await start(a, 'A'); await start(old, 'B'); match(a, old); await flush();
    const returning = client(3, { storage });
    assert.equal(returning.c.deviceId, old.c.deviceId);
    await start(returning, 'B renamed'); match(a, returning); await flush();
    assert.deepEqual([...a.mesh.peers], [2, 3], 'discovery belongs to MeshClient');
    assert.deepEqual([...a.c.nearbyPeers()], [3]);
    assert.equal(a.c.devices.has(2), false);
    assert.equal(a.c.devices.get(3).name, 'B renamed');
    a.mesh.emit('peerAdded', { uid: 2 });
    a.mesh.emit('peerRemoved', { uid: 2 });
    a.mesh.emit('relayMessage', { from: 2, msg: { type: 'parachute:identity:v1', name: 'B', deviceId: old.c.deviceId } });
    assert.deepEqual([...a.c.nearbyPeers()], [3], 'late events cannot revive the retired connection');
    assert.equal(a.c.signalLost.has(2), false);
    const delivery = a.sharing.send({ url: 'https://example.com/returned' }); await flush();
    assert.equal(old.sharing.offers.size, 0);
    returning.catchOffer(1); await delivery;
    assert.equal(returning.sharing.entries.size, 1);
});

test('separate browsers with identical names stay separate and legacy identities still work', async t => {
    const { client, start, match } = setup(t);
    const a = client(1), b = client(2), c = client(3);
    await start(a); await start(b, 'Same name'); await start(c, 'Same name');
    match(a, b); match(a, c); await flush();
    assert.notEqual(b.c.deviceId, c.c.deviceId);
    assert.deepEqual([...a.c.nearbyPeers()], [2, 3]);
    a.c.receiveMessage({ from: 2, msg: { type: 'parachute:identity:v1', name: 'Legacy' } });
    assert.equal(a.c.devices.get(2).name, 'Legacy');
    assert.deepEqual([...a.c.nearbyPeers()], [2, 3]);
});

test('blocked browser storage allows discovery with a fresh visit identity', async t => {
    const { client, start, match } = setup(t);
    const storage = { get() { throw Error('blocked'); } };
    const a = client(1, { storage }), b = client(2);
    await start(a); await start(b); match(a, b); await flush();
    assert.equal(b.c.devices.get(1).deviceId, a.c.deviceId);
});

test('a reload retires unfinished transfers instead of migrating lost page buffers', async t => {
    const { client, start, match, unmatch } = setup(t);
    const storage = new Map();
    const a = client(1), old = client(2, { storage });
    await start(a); await start(old); match(a, old); await flush();
    const delivery = a.sharing.send({ url: 'https://example.com/unfinished' }); await flush();
    unmatch(a, old);
    const returning = client(3, { storage });
    await start(returning); match(a, returning); await flush(); await delivery;
    assert.equal(a.c.channels.has(2), false);
    assert.equal(a.sharing.transports.has(2), false);
    assert.equal(a.c.signalLost.has(2), false);
    assert.equal(returning.sharing.offers.size, 0);
    assert.deepEqual([...a.c.nearbyPeers()], [3]);
});

test('a stale failed relay cannot mark newer successful traffic as disconnected', async t => {
    const { client, start, match } = setup(t);
    const a = client(1), b = client(2);
    await start(a); await start(b); match(a, b); await flush();
    const channel = a.c.channelFor(2);
    const failed = deferred();
    const relay = a.mesh.relayMessage.bind(a.mesh);
    a.mesh.relayMessage = () => failed.promise;
    const sending = channel.send({ type: 'parachute:transfer-check:v1' });
    a.mesh.relayMessage = relay;
    await channel.send({ type: 'parachute:transfer-check:v1' });
    failed.reject(Error('old request timed out')); await sending;
    assert.equal(channel.interruptedAt, undefined);
});

test('a full server disconnect keeps the page and peers while automatically reconnecting', async t => {
    const { client, start, match, unmatch } = setup(t);
    const a = client(1), b = client(2);
    await start(a); await start(b); match(a, b); await flush(); unmatch(a, b);
    a.mesh.connected = false;
    a.mesh.emit('disconnected', { code: 1012, reason: 'Service restart', wasClean: true });
    assert.equal(a.c.active, true);
    assert.equal(a.c.reconnecting, true);
    assert.equal(a.c.state.textContent, 'Reconnecting…');
    assert.equal(a.c.signalLost.size, 1);
    assert.equal(a.c.lastDisconnect.code, 1012);
    assert.match(a.element('connection-message').textContent, /code 1012.*Service restart/);
    assert.equal(a.c.send.disabled, true);
    await a.advance(1000);
    assert.equal(a.c.reconnecting, false);
    assert.equal(a.reloads, 0);
    assert.equal(a.permissionCalls.audio, 1);
    assert.equal(a.permissionCalls.location, 1);
});

test('server recovery remaps a changed relay ID and preserves an unfinished file and Received items', async t => {
    const { client, start, match } = setup(t);
    const a = client(1, { reconnectUID: 3 }), b = client(2);
    await start(a); await start(b); match(a, b); await flush();
    const size = a.window.ParachuteTransfer.CHUNK_BYTES;
    const bytes = new Uint8Array(size * 10).fill(73);
    const relay = a.mesh.relay.bind(a.mesh);
    let interrupt = true;
    a.mesh.relay = (to, data, options) => interrupt && options.meta.sequence >= 8
        ? Promise.reject(Error('network interruption')) : relay(to, data, options);
    const delivery = a.sharing.send({ files: [new File([bytes], 'resume-after-socket.bin')] }); await flush();
    b.catchOffer(1); await flush();
    assert.equal(b.sharing.transports.get(1).incoming.received, size * 8);
    a.mesh.connected = false; a.mesh.peers = []; a.mesh.emit('disconnected', { code: 1006 });
    interrupt = false;
    await a.advance(1000);
    assert.equal(a.c.reconnecting, false);
    assert.equal(b.sharing.transports.has(1), false);
    assert.equal(b.sharing.transports.get(3).incoming.received, size * 8);
    await a.advance(3000); await delivery;
    assert.equal(b.sharing.entries.size, 1);
    const url = [...b.sharing.entries][0].items[0].link.href;
    assert.deepEqual(new Uint8Array(await (await fetch(url)).arrayBuffer()), bytes);
    b.mesh.connected = false; b.mesh.emit('disconnected', { code: 1006 }); await b.advance(1000);
    assert.equal(b.sharing.entries.size, 1, 'socket recovery does not discard received files');
    assert.equal(a.reloads, 0);
    assert.equal(a.permissionCalls.audio, 1);
    assert.equal(a.permissionCalls.location, 1);
});

test('failed recovery retries with backoff and stopping the page cancels retries', async t => {
    const { client, start } = setup(t);
    const a = client(1);
    await start(a);
    let attempts = 0;
    a.mesh.reconnect = async () => { attempts++; throw Error('server down'); };
    a.mesh.connected = false; a.mesh.emit('disconnected', { code: 1006 });
    await a.advance(999); assert.equal(attempts, 0);
    await a.advance(1); assert.equal(attempts, 1);
    assert.equal(a.c.reconnecting, true);
    await a.advance(2000); assert.equal(attempts, 2);
    a.c.destroy(); await a.advance(30000); assert.equal(attempts, 2);
});

test('an unreachable quiet peer remains for the full grace period before removal', async t => {
    const { client, start, match, unmatch } = setup(t);
    const a = client(1), b = client(2);
    await start(a); await start(b); match(a, b); await flush(); unmatch(a, b);
    b.mesh.connected = false;
    await a.advance(29999); assert.deepEqual([...a.c.nearbyPeers()], [2]);
    await a.advance(1); assert.deepEqual([...a.c.nearbyPeers()], []);
});

test('offline recovery waits for the network without requesting sensors or reloading', async t => {
    const { client, start } = setup(t);
    const a = client(1);
    await start(a);
    a.browserAPIs.onLine = false;
    a.mesh.connected = false; a.mesh.emit('disconnected', { code: 1006 });
    await a.advance(1000);
    assert.equal(a.mesh.calls.includes('reconnect'), false);
    assert.match(a.c.message.textContent, /waiting for your internet/);
    a.browserAPIs.onLine = true;
    await a.advance(5000);
    assert.equal(a.c.reconnecting, false);
    assert.equal(a.permissionCalls.audio, 1);
    assert.equal(a.reloads, 0);
});

test('a closing socket starts recovery even if the upstream disconnect event never arrives', async t => {
    const { client, start } = setup(t);
    const a = client(1);
    await start(a);
    a.mesh.connectionOpen = false;
    await a.advance(1000);
    assert.equal(a.c.reconnecting, true);
    assert.equal(a.c.state.textContent, 'Reconnecting…');
    assert.equal(a.c.active, true);
    a.mesh.connectionOpen = true;
    await a.advance(1000);
    assert.equal(a.c.reconnecting, false);
    assert.equal(a.reloads, 0);
});
