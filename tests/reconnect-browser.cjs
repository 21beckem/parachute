// This file contains AI-generated code.
// Real hosted MeshClient and relay; synthetic sensors and controlled room matches.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createDetectorPreview } = require('./detector-preview.cjs');

(async () => {
    const server = createDetectorPreview({ relayTest: true });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    try {
        browser = await chromium.launch({ channel: 'msedge', headless: true });
        const context = await browser.newContext({ reducedMotion: 'reduce' });
        const pages = await Promise.all([context.newPage(), context.newPage()]);
        const localBase = `http://localhost:${server.address().port}`;
        const base = process.argv.includes('--hosted') ? 'https://21beckem.github.io/parachute/' : `${localBase}/`;
        const errors = [];
        for (const page of pages) {
            page.setDefaultTimeout(60000);
            page.on('pageerror', error => errors.push(error.message));
            page.on('console', message => { if (message.type() === 'warning' || message.type() === 'error') console.log('BROWSER:', message.text()); });
            if (process.argv.includes('--hosted')) {
                // Serve local app code at its production origin; detector requests
                // remain real, including GitHub's same-origin redirect behavior.
                await page.route('https://21beckem.github.io/**', async route => {
                    const url = new URL(route.request().url());
                    if (url.pathname.startsWith('/same-room-detector/')) return route.continue();
                    const pathname = url.pathname.startsWith('/parachute/') ? url.pathname.slice('/parachute'.length) : url.pathname;
                    const response = await route.fetch({ url: `${localBase}${pathname}${url.search}` });
                    await route.fulfill({ response });
                });
            }
        }
        await Promise.all(pages.map(page => page.goto(base)));
        const [a, b] = pages;
        for (const [page, name] of [[a, 'Sender'], [b, 'Receiver']]) {
            await page.evaluate(() => {
                // Shared context provides the test-only discovery broadcast bus;
                // give each page a distinct identity to represent two devices.
                window.parachuteConnection.deviceId = crypto.randomUUID();
                window.sensorCalls = { audio: 0, location: 0 };
                const audio = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
                const geo = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
                navigator.mediaDevices.getUserMedia = (...args) => { window.sensorCalls.audio++; return audio(...args); };
                navigator.geolocation.getCurrentPosition = (...args) => { window.sensorCalls.location++; return geo(...args); };
                window.pageMarker = crypto.randomUUID();
            });
            await page.locator('#display-name').fill(name);
            await page.locator('#welcome-connect').click();
            await page.waitForFunction(() => window.parachuteConnection?.active);
        }
        await Promise.all(pages.map(page => page.waitForFunction(() => window.parachuteConnection.devices.size === 1)));
        const original = await a.evaluate(() => ({ uid: window.parachuteConnection.mesh.uid, marker: window.pageMarker }));
        await a.evaluate(() => {
            window.testSend = window.parachuteSharing.send({ files: [new File([new Uint8Array(200000).fill(37)], 'reconnect.bin')] });
        });
        await b.waitForFunction(() => window.parachuteSharing.offers.size === 1);
        await a.evaluate(() => {
            window.reconnectStates = [];
            new MutationObserver(() => window.reconnectStates.push(document.getElementById('connection-state').textContent))
                .observe(document.getElementById('connection-state'), { childList: true });
            window.parachuteConnection.mesh.interruptForTest();
        });
        try {
            await a.waitForFunction(old => !window.parachuteConnection.reconnecting && window.parachuteConnection.mesh.uid !== old, original.uid, { timeout: 20000, polling: 100 });
        } catch (error) {
            console.log('RECOVERY STATE:', await a.evaluate(() => ({ uid: window.parachuteConnection.mesh.uid,
                reconnecting: window.parachuteConnection.reconnecting, active: window.parachuteConnection.active,
                closed: window.parachuteConnection.lastDisconnect, message: window.parachuteConnection.message.textContent,
                states: window.reconnectStates, failures: window.parachuteConnection.reconnectFailures, sensorCalls: window.sensorCalls })));
            throw error;
        }
        assert.equal(await a.evaluate(() => window.reconnectStates.some(state => /Reconnecting/.test(state))), true);
        await b.waitForFunction(old => !window.parachuteSharing.offers.has(old) && window.parachuteSharing.offers.size === 1, original.uid);
        await b.evaluate(() => {
            const [uid, item] = [...window.parachuteSharing.offers][0];
            item.delivery.cancel('received');
            window.parachuteSharing.catchOffer(uid, item);
        });
        await a.evaluate(() => window.testSend);
        await b.waitForFunction(() => window.parachuteSharing.entries.size === 1);
        const result = await a.evaluate(() => ({ marker: window.pageMarker, calls: window.sensorCalls, count: window.parachuteConnection.nearbyPeers().length }));
        assert.equal(result.marker, original.marker);
        assert.deepEqual(result.calls, { audio: 1, location: 1 });
        assert.equal(result.count, 1);
        const received = await b.evaluate(async () => {
            const item = [...window.parachuteSharing.entries][0].items[0];
            const bytes = new Uint8Array(await (await fetch(item.link.href)).arrayBuffer());
            return bytes.length === 200000 && bytes.every(byte => byte === 37);
        });
        assert.equal(received, true);
        assert.deepEqual(errors, []);
        console.log('LIVE RECONNECT PASSED: new server UID, same page, one sensor request each, one nearby entry, offer preserved and file bytes verified.');
    } finally {
        await browser?.close();
        server.shutdown();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
