// This file contains AI-generated code.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../mesh-loader.js'), 'utf8').replace('import(clientUrl)', 'window.importMesh(clientUrl)');
// A lifecycle contract fixture, without detector implementation.
const fixture = `
import { ProtocolClient } from '../src/protocol/client.js';
const isHostedLocally = /localhost/.test(window.location.hostname);
const WebSocketServerUri = 'wss://upstream.example';
const link = new ProtocolClient(WebSocketServerUri);
class MeshClientClass {
    #connected = false; #audioReady = false; #locationReady = false; #ready = false;
    constructor() { this.#bindLinkEvents(); }
    #bindLinkEvents() {
        link.on('socket:close', (details) => {
            this.#connected = this.#ready = false;
            this.emit('disconnected', details);
        });
    }
    async init() {}
    emit(...args) { events.push(args); }
    get ready() { return this.#ready; }
}
globalThis.mesh = new MeshClientClass();
`;
function setup(baseURI = 'https://21beckem.github.io/parachute/', options = {}) {
    const blobs = new Map(), revoked = [], requests = [];
    class TestURL extends URL {
        static createObjectURL(blob) { const key = `blob:https://test/${blobs.size}`; blobs.set(key, blob); return key; }
        static revokeObjectURL(key) { revoked.push(key); }
    }
    const window = { Worker: class { addEventListener() {} }, importMesh: async () => ({}) };
    const context = { window, location: new URL(baseURI), document: { baseURI }, URL: TestURL, Blob, AbortSignal,
        fetch: async url => {
            requests.push(url);
            return { ok: true, url: options.redirect || url, text: async () => options.source || fixture };
        } };
    vm.runInNewContext(source, context);
    return { window, blobs, revoked, requests };
}
test('GitHub Pages adapts live MeshClient and resolves imports against its redirect URL', async () => {
    const s = setup(undefined, { redirect: 'https://field.beckersuite.com/durable-object-server/mesh/mesh-client.js' });
    const module = { MeshClient: {} };
    s.window.importMesh = async url => {
        const adapted = await s.blobs.get(url).text();
        assert.match(adapted, /https:\/\/field.beckersuite.com\/durable-object-server\/src\/protocol\/client.js/);
        assert.match(adapted, /async reconnect\(\)/);
        return module;
    };
    assert.equal(await s.window.loadParachuteMesh(), module);
    assert.equal(s.requests[0], 'https://21beckem.github.io/same-room-detector/durable-object-server/mesh/mesh-client.js');
    assert.equal(s.revoked.length, 1);
});
test('cross-origin worker uses a bootstrap and native Worker is restored', async () => {
    const s = setup();
    class NativeWorker {
        constructor(url) { this.url = url; this.listeners = {}; }
        addEventListener(event, callback) { this.listeners[event] = callback; }
    }
    s.window.Worker = NativeWorker;
    s.window.importMesh = async () => {
        const worker = new s.window.Worker('https://field.beckersuite.com/exports/compare/compare-worker.js', { type: 'module' });
        assert.match(worker.url, /^blob:/);
        assert.equal(await s.blobs.get(worker.url).text(), 'import "https://field.beckersuite.com/exports/compare/compare-worker.js";');
        worker.listeners.message();
        assert.equal(new s.window.Worker('/own-worker.js', { type: 'module' }).url, '/own-worker.js');
    };
    await s.window.loadParachuteMesh();
    assert.equal(s.window.Worker, NativeWorker);
    assert.equal(s.revoked.length, 2);
});
test('Node hosts retain the asset bridge and upstream default server', async () => {
    for (const base of ['http://localhost:3000/', 'https://parachute.example/app/']) {
        const s = setup(base);
        await s.window.loadParachuteMesh();
        assert.equal(s.requests[0], `${base}mesh-runtime/durable-object-server/mesh/mesh-client.js`);
        assert.match(await [...s.blobs.values()][0].text(), /const isHostedLocally = false/);
    }
});
test('failed imports restore Worker and release the module blob', async () => {
    const s = setup(), native = s.window.Worker;
    s.window.importMesh = async () => { throw Error('offline'); };
    await assert.rejects(s.window.loadParachuteMesh(), /offline/);
    assert.equal(s.window.Worker, native);
    assert.equal(s.revoked.length, 1);
});
test('upstream contract drift fails clearly before evaluating a broken module', async () => {
    const s = setup(undefined, { source: 'export const MeshClient = {};' });
    await assert.rejects(s.window.loadParachuteMesh(), /connection API changed/);
    assert.equal(s.blobs.size, 0);
});
test('reconnect replaces the protocol link while reusing audio and cached location', async () => {
    const s = setup(), links = [], events = [];
    class ProtocolClient {
        constructor() { this.ready = Promise.resolve(); this.listeners = new Map(); this.uid = links.length + 1; links.push(this); }
        on(name, callback) { this.listeners.set(name, callback); }
        close() { this.closed = true; this.listeners.get('socket:close')?.({ code: 1000 }); }
        async request(type, fields) { this.requested = { type, fields }; }
    }
    const context = { ProtocolClient, events, setTimeout, clearTimeout,
        analyzer: { getLocalPacket: () => ({ buffer: new ArrayBuffer(1) }) },
        Geo: { getLocation: async () => ({ lat: 1, lng: 2 }) }, keepAlive: { enable() {} } };
    const adapted = s.window.adaptParachuteMeshSource(fixture, 'https://host/mesh/mesh-client.js').replace(/^import .+;$/m, '');
    vm.runInNewContext(adapted, context);
    await context.mesh.reconnect();
    assert.equal(context.mesh.ready, true);
    assert.equal(links.length, 2);
    assert.equal(links[0].closed, true);
    assert.equal(links[1].requested.type, 'ready');
    assert.equal(events.some(([name]) => name === 'disconnected'), false);
    links[1].close();
    assert.equal(context.mesh.ready, false);
    assert.equal(events.at(-1)[0], 'disconnected');
});
