// This file contains AI-generated code.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// Minimal DOM/clock doubles keep the real controller and physics deterministic.
function setup({ smokeGate, random = Math.random } = {}) {
    class Element {
        constructor() {
            this.style = {};
            this.dataset = {};
            this.attributes = {};
            this.listeners = {};
            this.offsetWidth = 155;
            this.offsetHeight = 178.25;
            this.children = {};
            this.captured = new Set();
            this.classes = new Set();
            this.classList = {
                add: (...names) =>
                    names.forEach((name) => this.classes.add(name)),
                remove: (...names) =>
                    names.forEach((name) => this.classes.delete(name)),
                toggle: (name, enabled) =>
                    enabled ? this.classes.add(name) : this.classes.delete(name)
            };
        }
        querySelector(name) {
            return (this.children[name] ||= new Element());
        }
        cloneNode() {
            return new Element();
        }
        setAttribute(name, value) {
            this.attributes[name] = value;
        }
        addEventListener(type, fn) {
            (this.listeners[type] ||= []).push(fn);
        }
        dispatchEvent(event) {
            for (const fn of this.listeners[event.type] || []) fn(event);
        }
        append(child) {
            (this.appended ||= []).push(child);
            child.parent = this;
        }
        remove() {
            this.removed = true;
        }
        setPointerCapture(id) {
            this.captured.add(id);
        }
        hasPointerCapture(id) {
            return this.captured.has(id);
        }
        releasePointerCapture(id) {
            this.captured.delete(id);
        }
        getBoundingClientRect() {
            return { left: 500, right: 705, top: 580, bottom: 752 };
        }
        focus() {
            document.activeElement = this;
        }
        animate(keyframes, options) {
            const animation = { keyframes, options, finished: this.className === 'launch-cloud' && smokeGate ? smokeGate.promise : Promise.resolve(), cancel() { this.cancelled = true; } };
            this.lastAnimation = animation;
            return animation;
        }
    }
    const elements = {};
    const document = {
        body: new Element(),
        createElement: () => new Element(),
        querySelector: (name) => (elements[name] ||= new Element()),
        addEventListener() {},
        activeElement: null
    };
    const frames = new Map();
    let frameId = 0;
    const timers = new Map();
    let timerId = 0;
    const window = {
        matchMedia: () => ({ matches: false }),
        addEventListener() {}
    };
    const context = vm.createContext({
        document,
        window,
        Math: Object.assign(Object.create(Math), {random}),
        innerWidth: 1200,
        innerHeight: 800,
        AbortController,
        setTimeout: (fn, delay) => {
            fn.delay = delay;
            timers.set(++timerId, fn);
            return timerId;
        },
        clearTimeout: (id) => timers.delete(id),
        requestAnimationFrame: (fn) => {
            frames.set(++frameId, fn);
            return frameId;
        },
        cancelAnimationFrame: (id) => frames.delete(id),
        CustomEvent: class {
            constructor(type, options) {
                this.type = type;
                this.detail = options.detail;
            }
        }
    });
    vm.runInContext(
        fs.readFileSync(path.join(__dirname, '../parachute.js'), 'utf8'),
        context
    );
    const manager = window.ParachuteAnimation;
    for (const delivery of [...manager.deliveries]) delivery.cancel();
    return { api: window.animation, manager, elements, frames, timers, body: document.body };
}

test('all typed entry points are detached-call safe and run concurrently', () => {
    const { api, manager } = setup();
    const kinds = [
        'File',
        'Folder',
        'Music',
        'Link',
        'Picture',
        'Video',
        'Other'
    ];
    const deliveries = kinds.map((kind) => {
        const drop = api[`drop${kind}`];
        const d = drop();
        assert.equal(
            d.element.querySelector('.delivery-art').attributes.href,
            `#payload-${kind.toLowerCase()}`
        );
        return d;
    });
    assert.equal(manager.deliveries.size, 7);
    assert.equal(new Set(deliveries.map((d) => d.element)).size, 7);
    deliveries[0].cancel();
    assert.equal(manager.deliveries.size, 6);
    assert.equal(deliveries[1].disposed, false);
});

test('left and right release preserve momentum with gradual drag', () => {
    for (const speed of [-220, 220]) {
        const { api } = setup();
        const d = api.dropMusic();
        d.pointer = 1;
        d.vx = speed;
        d.vy = 0;
        d.element.setPointerCapture(1);
        const x = d.x;
        d.release({ type: 'pointerup', pointerId: 1 });
        assert.equal(d.vx, speed);
        assert.equal(d.element.hasPointerCapture(1), false);
        d.last = 0;
        d.tick(16);
        assert.equal(Math.sign(d.x - x), Math.sign(speed));
        assert.ok(
            Math.abs(d.vx) < Math.abs(speed) &&
                Math.abs(d.vx) > Math.abs(speed) * 0.95
        );
    }
});

test('dragging builds sideways velocity before a release', () => {
    const { api, frames } = setup();
    const d = api.dropFile();
    d.element.dispatchEvent({
        type: 'pointerdown',
        pointerId: 2,
        isPrimary: true,
        button: 0,
        clientX: d.x + 10,
        clientY: d.y + 10,
        preventDefault() {}
    });
    d.element.dispatchEvent({
        type: 'pointermove',
        pointerId: 2,
        clientX: d.x + 160,
        clientY: d.y + 10
    });
    for (let t = 0; t <= 160; t += 16) {
        frames.delete(d.frame);
        d.tick(t);
    }
    assert.ok(d.vx > 100);
    d.release({ type: 'pointerup', pointerId: 2 });
    assert.ok(d.vx > 100);
});

test('released drops pass the viewport floor and dispose their nodes and frames', () => {
    const { api, manager, frames } = setup();
    const d = api.dropFolder();
    d.y = 810;
    d.last = 0;
    frames.delete(d.frame);
    d.tick(16);
    assert.ok(d.y > 810);
    assert.equal(d.disposed, false);
    d.y = 1200;
    frames.delete(d.frame);
    d.tick(32);
    assert.equal(d.disposed, true);
    assert.equal(d.element.removed, true);
    assert.equal(d.events.signal.aborted, true);
    assert.equal(manager.deliveries.size, 0);
    assert.equal(frames.size, 0);
    d.cancel(); // Idempotent cleanup.
});

test('receiving animates into the box, cleans up just that delivery, and preserves its payload', async () => {
    const { api, manager } = setup();
    const payload = { name: 'song.mp3', type: 'audio/mpeg' };
    const d = api.dropMusic(payload);
    const other = api.dropVideo();
    let received;
    manager.box.addEventListener('file-received', (event) => {
        received = event.detail.files;
    });
    // The artwork is far from the box; the release pointer controls receipt.
    d.x = 100;
    d.y = 100;
    d.pointer = 1;
    const receipt = d.release({
        type: 'pointerup',
        pointerId: 1,
        clientX: 600,
        clientY: 740
    });
    assert.equal(d.receiving, true);
    assert.equal(d.disposed, false);
    assert.equal(received, undefined);
    await receipt;
    assert.equal(d.disposed, true);
    assert.equal(received[0], payload);
    assert.equal(other.disposed, false);
    assert.equal(manager.deliveries.size, 1);
});

test('offer acceptance fires after the entry animation, never before it', async () => {
    const { api, manager } = setup();
    let caught = 0, expired = 0, received = 0;
    manager.box.addEventListener('file-received', () => received++);
    const delivery = api.dropParachute([], 'file', {
        onCatch: () => caught++, onExpire: () => expired++
    });
    const receipt = delivery.finish();
    assert.equal(caught, 0);
    await receipt;
    assert.equal(caught, 1);
    assert.equal(expired, 0);
    assert.equal(received, 0, 'catching a metadata offer must not announce that a file arrived');
    delivery.cancel();
    assert.equal(expired, 0);
});

test('disconnect releases a held parachute, disables catches, and accelerates it out of view', async () => {
    const { api, manager } = setup();
    let caught = 0;
    const reasons = [];
    const d = api.dropParachute([], 'file', { onCatch: () => caught++, onExpire: reason => reasons.push(reason) });
    const healthy = api.dropFile();
    d.pointer = 42; d.paused = true;
    d.element.setPointerCapture(42);
    d.element.classes.add('is-grabbed');
    d.element.focus();
    d.disconnect();
    d.disconnect();
    assert.equal(d.pointer, null);
    assert.equal(d.element.hasPointerCapture(42), false);
    assert.equal(d.events.signal.aborted, true);
    assert.equal(d.element.disabled, true);
    assert.equal(d.element.tabIndex, -1);
    assert.equal(d.paused, false);
    assert.equal(d.element.querySelector('use').attributes.href, '#parachute-damaged');
    assert.equal(d.disposed, false, 'the disconnected visual stays until it falls away');
    const x = d.x;
    d.keydown({ key: 'ArrowRight', preventDefault() { throw Error('must ignore keyboard'); } });
    d.release({ pointerId: 42, type: 'pointerup', clientX: 600, clientY: 650 });
    await d.finish();
    assert.equal(d.x, x);
    assert.equal(caught, 0);
    for (let time = 0; time < 500; time += 16) d.tick(time);
    assert.ok(d.vy > 500, 'gravity accelerates the torn canopy instead of floating');
    for (let time = 500; time < 3000 && !d.disposed; time += 16) d.tick(time);
    assert.equal(d.disposed, true);
    assert.deepEqual(reasons, ['disconnected']);
    assert.equal(manager.deliveries.size, 1);
    assert.equal(healthy.disposed, false);
});

test('disconnect during box entry cancels acceptance and returns the visual to free fall', async () => {
    const { api, elements } = setup();
    let caught = 0, rejectAnimation;
    const d = api.dropParachute([], 'file', { onCatch: () => caught++ });
    d.element.animate = () => ({
        finished: new Promise((_, reject) => { rejectAnimation = reject; }),
        cancel() { rejectAnimation(Error('cancelled')); }
    });
    const entering = d.finish();
    d.disconnect();
    await entering;
    assert.equal(caught, 0);
    assert.equal(d.receiving, false);
    assert.equal(d.unavailable, true);
    assert.equal(d.disposed, false);
    assert.equal(d.element.parent, elements['.airspace']);
    d.cancel();
});

test('an offer falling out of view expires once', () => {
    const { api } = setup();
    const reasons = [];
    const delivery = api.dropParachute([], 'link', { onExpire: reason => reasons.push(reason) });
    delivery.y = 2000;
    delivery.tick(16);
    delivery.cancel();
    assert.deepEqual(reasons, ['missed']);
});

test('expiration during box entry cannot accept a late offer', async () => {
    const { api } = setup();
    let complete, caught = 0, expired = 0;
    const finished = new Promise(resolve => { complete = resolve; });
    const delivery = api.dropParachute([], 'file', { onCatch: () => caught++, onExpire: () => expired++ });
    delivery.element.animate = () => ({ finished, cancel() {} });
    const receipt = delivery.finish();
    delivery.cancel('expired');
    complete(); await receipt;
    assert.equal(caught, 0);
    assert.equal(expired, 1);
});

test('pointer position highlights the box and release outside does not receive overlapping artwork', () => {
    const { api, manager } = setup();
    const d = api.dropFile();
    d.element.dispatchEvent({
        type: 'pointerdown',
        pointerId: 1,
        isPrimary: true,
        button: 0,
        clientX: 520,
        clientY: 100,
        preventDefault() {}
    });
    assert.ok(d.element.classes.has('is-grabbed'));
    d.element.dispatchEvent({
        type: 'pointermove',
        pointerId: 1,
        clientX: 700,
        clientY: 745
    });
    assert.ok(manager.box.classes.has('is-drop-target'));
    d.x = 600 - d.element.offsetWidth / 2;
    d.y = 650 - d.element.offsetHeight * (187.5 / 230);
    assert.equal(d.isFileOverBox(), true);
    d.release({ type: 'pointerup', pointerId: 1, clientX: 710, clientY: 745 });
    assert.equal(d.receiving, false);
    assert.ok(!d.element.classes.has('is-grabbed'));
    assert.ok(!manager.box.classes.has('is-drop-target'));
});

test('cancelled pointer gestures never receive and box bounds exclude side flaps', () => {
    const { api } = setup();
    const d = api.dropFile();
    assert.equal(d.isPointOverBox(500, 580), true);
    assert.equal(d.isPointOverBox(705, 752), true);
    assert.equal(d.isPointOverBox(490, 600), false);
    for (const type of ['pointercancel', 'lostpointercapture']) {
        d.pointer = 1;
        d.release({ type, pointerId: 1, clientX: 600, clientY: 700 });
        assert.equal(d.receiving, false);
    }
});

test('box reopens three seconds after the latest receipt, unaffected by arriving drops', () => {
    const { api, manager, timers } = setup();
    api.receiveFileInBox();
    const first = manager.boxTimer;
    assert.ok(manager.box.classes.has('is-closed'));
    assert.equal(timers.get(first).delay, 3000);
    api.dropFile();
    assert.ok(manager.box.classes.has('is-closed'));
    assert.ok(timers.has(first));
    api.receiveFileInBox();
    assert.ok(!timers.has(first));
    timers.get(manager.boxTimer)();
    assert.ok(!manager.box.classes.has('is-closed'));
    assert.ok(!manager.box.classes.has('is-receiving'));
    assert.equal(manager.box.attributes['aria-label'], 'Open receiving box');
});

test('cancelling during entry prevents a receipt event', async () => {
    const { api, manager } = setup();
    const d = api.dropFile();
    let finish,
        received = false;
    manager.box.addEventListener('file-received', () => {
        received = true;
    });
    d.element.animate = () => ({
        finished: new Promise((resolve) => {
            finish = resolve;
        }),
        cancel() {}
    });
    const receipt = d.finish();
    d.cancel();
    finish();
    await receipt;
    assert.equal(received, false);
});

test('the held delivery lifts, enters between the box panels, then triggers closure', async () => {
    const { api, manager } = setup();
    const d = api.dropPicture({ name: 'photo.png' });
    const originalElement = d.element;
    const phases = [];
    let received = 0;
    manager.box.addEventListener('file-received', () => received++);
    d.element.animate = (keyframes, options) => {
        let complete;
        const finished = new Promise((resolve) => {
            complete = resolve;
        });
        phases.push({ keyframes, options, complete });
        return { finished, cancel() {} };
    };
    api.receiveFileInBox();
    received = 0;
    d.pointer = 1;
    const receipt = d.release({
        type: 'pointerup',
        pointerId: 1,
        clientX: 600,
        clientY: 700
    });
    assert.equal(phases.length, 1);
    assert.ok(
        !manager.box.classes.has('is-closed'),
        'opens for the incoming delivery'
    );
    assert.notEqual(
        d.element.parent,
        manager.box,
        'lift stays in the foreground'
    );
    phases[0].complete();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(phases.length, 2);
    assert.equal(
        d.element,
        originalElement,
        'uses the held object rather than a replacement'
    );
    assert.equal(d.element.parent, manager.box);
    assert.ok(d.element.classes.has('is-inside-box'));
    assert.equal(received, 0);
    assert.ok(
        !manager.box.classes.has('is-closed'),
        'stays open during descent'
    );
    phases[1].complete();
    await receipt;
    assert.equal(received, 1);
    assert.ok(manager.box.classes.has('is-closed'));
    assert.equal(d.disposed, true);
});

test('payloads choose the matching artwork', async () => {
    const { manager } = setup();
    for (const [payload, expected] of [
        [{ name: 'bundle.zip' }, 'folder'],
        [{ name: 'song.mp3' }, 'music'],
        ['https://example.com', 'link'],
        [{ name: 'photo.png' }, 'picture'],
        [{ type: 'video/mp4' }, 'video'],
        [{ name: 'notes.pdf' }, 'file'],
        [{ name: 'data.bin' }, 'other'],
        [[{ name: 'a' }, { name: 'b' }], 'folder']
    ])
        assert.equal(manager.typeOf(payload), expected);
});

test('thrown rotated deliveries bounce off both walls without leaving the viewport', () => {
    for (const side of [-1, 1]) {
        const { api } = setup();
        const d = api.dropFile();
        d.angle = side * 18;
        d.x = side < 0 ? -100 : 1250;
        d.vx = side * 500;
        d.render();
        assert.equal(d.vx, side * -54);
        const angle = (d.angle * Math.PI) / 180;
        const w = d.element.offsetWidth,
            h = d.element.offsetHeight;
        for (const [x, y] of [
            [0, 0],
            [w, 0],
            [0, h],
            [w, h]
        ]) {
            const screenX =
                d.x +
                w / 2 +
                (x - w / 2) * Math.cos(angle) -
                (y - h * 0.12) * Math.sin(angle);
            assert.ok(screenX >= 4 - 1e-9 && screenX <= 1196 + 1e-9);
        }
        d.render();
        assert.equal(
            d.vx,
            side * -54,
            'does not reverse inward motion a second time'
        );
        assert.equal(d.disposed, false);
    }
});

test('connection preparation and launch work independently without a file', async () => {
    const { api, manager, timers } = setup();
    assert.equal(api.startConnecting(), true);
    assert.equal(api.startConnecting(), false);
    assert.ok(manager.rocketPad.classes.has('is-connecting'));
    let finish;
    const animate = manager.rocket.animate;
    manager.rocket.animate = () => ({
        finished: new Promise((resolve) => {
            finish = resolve;
        }),
        cancel() {}
    });
    const flight = api.launchRocket();
    assert.equal(manager.connecting, false);
    assert.equal(manager.launching, true);
    assert.ok(!manager.rocketPad.classes.has('is-connecting'));
    assert.equal(api.startConnecting(), false);
    assert.equal(await api.launchRocket(), false);
    finish();
    manager.rocket.animate = animate;
    await new Promise(setImmediate);
    assert.equal(manager.rocket.style.visibility, 'hidden', 'departed rocket cannot flash back onto the pad');
    assert.equal(manager.launching, true, 'another launch waits until the claw is finished');
    for (const [id, timer] of timers) if (timer.delay === 1200) { timers.delete(id); timer(); }
    assert.equal(await flight, true);
    assert.equal(manager.launching, false);
    assert.equal(manager.deliveries.size, 0);
    api.startConnecting();
    api.stopConnecting();
    assert.equal(manager.connecting, false);
});

test('each payload symbol exists and the template references swappable artwork', () => {
    const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
    for (const type of [
        'file',
        'folder',
        'music',
        'link',
        'picture',
        'video',
        'other'
    ]) {
        assert.ok(html.includes(`id="payload-${type}"`));
    }
    assert.ok(html.includes('class="delivery-art"'));
    assert.ok(!html.includes('<footer>'));
});


test('launch exhaust outlives the rocket, grows organically, and cleans up after fading', async () => {
    let fade;
    const smokeGate = { promise: new Promise(resolve => { fade = resolve; }) };
    const { api, manager, body, timers } = setup({ smokeGate });
    let finish;
    const animate = manager.rocket.animate;
    manager.rocket.animate = () => ({ finished: new Promise(resolve => { finish = resolve; }), cancel() {} });
    const flight = api.launchRocket();
    const layer = body.appended[0];
    assert.equal(layer.className, 'launch-exhaust');
    assert.equal(layer.attributes['aria-hidden'], 'true');
    assert.equal(layer.style.clipPath, undefined, 'puffs are not cut into a rectangle');
    assert.equal(layer.appended.length, 14);
    for (const cloud of layer.appended) {
        assert.ok(cloud.lastAnimation.options.duration > 3000);
        assert.equal(cloud.lastAnimation.keyframes.at(-1).opacity, 0);
    }
    assert.equal(await api.launchRocket(), false);
    assert.equal(body.appended.length, 1);
    finish(); manager.rocket.animate = animate;
    await new Promise(setImmediate);
    for (const [id, timer] of timers) if (timer.delay === 1200) { timers.delete(id); timer(); }
    await flight;
    assert.notEqual(layer.removed, true, 'rocket completion does not cut off the smoke');
    fade();
    await new Promise(setImmediate);
    assert.equal(layer.removed, true);
    assert.ok(layer.appended.every(cloud => cloud.lastAnimation.cancelled));
});

test('reduced-motion launch does not create the expanding exhaust overlay', async () => {
    const { api, manager, body } = setup();
    manager.reducedMotion.matches = true;
    await api.launchRocket();
    assert.equal(body.appended, undefined);
    assert.equal(manager.rocket.lastAnimation.options.duration, 200);
});


test('new deliveries enter from fully above the screen and settle to the usual fall speed', () => {
    const {api, frames} = setup();
    const d = api.dropFile();
    assert.ok(d.y + d.element.offsetHeight + 80 <= 0, 'canopy, payload and tag start offscreen');
    const start = d.y;
    d.paused = true; d.render();
    assert.equal(d.y, start, 'pausing an entering delivery does not snap it onto the screen');
    d.paused = false;
    for (let t = 0; t <= 4000; t += 16) { frames.delete(d.frame); d.tick(t); }
    assert.ok(d.y > 0, 'the full canopy descends into view');
    assert.ok(d.vy < 60, 'entry speed settles before the catch area');
});

test('the tag leads the payload and canopy, with a smooth alternating gust every ten seconds', () => {
    const {manager} = setup();
    const first = manager.deliverySway(.1);
    assert.ok(first.tag < 0);
    assert.equal(first.payload, 0);
    assert.equal(first.canopy, 0);
    const following = manager.deliverySway(.25);
    assert.ok(following.payload < 0);
    assert.equal(following.canopy, 0);
    assert.ok(manager.deliverySway(.5).canopy < 0);
    assert.ok(manager.deliverySway(.6).tag - Math.sin(.6 * 2.4) * 5 < -8);
    assert.ok(manager.deliverySway(10.6).tag - Math.sin(10.6 * 2.4) * 5 > 8);
    assert.ok(Math.abs(manager.deliverySway(2).tag - Math.sin(2 * 2.4) * 5) < .0001);
    manager.reducedMotion.matches = true;
    assert.deepEqual(JSON.parse(JSON.stringify(manager.deliverySway(3.6))), {canopy:0,payload:0,tag:0});
});

test('delayed decorative sway does not change wind travel, throw velocity, or pointer catch results', async () => {
    const {api,manager} = setup();
    const a = api.dropLink(), b = api.dropLink();
    for (const d of [a,b]) Object.assign(d, {x:300,y:100,vx:12,vy:30,time:3.4,last:0,angle:0,angularVelocity:0,enteringViewport:false});
    a.tick(16);
    const sway = manager.deliverySway;
    manager.deliverySway = () => ({canopy:0,payload:0,tag:0});
    b.tick(16);
    manager.deliverySway = sway;
    for (const field of ['x','y','vx','vy','angle']) assert.equal(a[field],b[field],field);
    assert.notEqual(a.element.querySelector('.delivery-canopy').style.transform,b.element.querySelector('.delivery-canopy').style.transform);
    for (const d of [a,b]) {
        d.pointer=1;
        await d.release({type:'pointerup',pointerId:1,clientX:600,clientY:650});
        assert.equal(d.disposed,true);
    }
});


test('gusts carry a parachute steadily for one second, with quiet gaps between pushes', () => {
    const {api, manager, frames} = setup({random: () => .5});
    const d = api.dropFile();
    Object.assign(d, {x:400,y:100,vx:0,vy:0,time:0,last:0,enteringViewport:false});
    let previous = d.x;
    for (let t=16;t<=1200;t+=16) {
        frames.delete(d.frame); d.tick(t);
        assert.ok(d.x >= previous, 'one gust keeps carrying in the same direction');
        previous = d.x;
    }
    assert.ok(d.x - 400 > 25 && d.x - 400 < 65, 'wind keeps its weight while traveling half as far');
    assert.equal(manager.windAt(1),0);
    assert.equal(manager.windAt(2),0);
    assert.ok(manager.windAt(.5)>.99);
    assert.equal(manager.windAt(3.5),0);
    assert.equal(manager.windAt(9.9),0);
    assert.ok(manager.windAt(10.5)<-.99);
});

test('soft edge rebounds reverse travel and the active gust instead of pinning a delivery to a wall', () => {
    for (const side of [-1,1]) {
        const {api, frames} = setup();
        const d = api.dropLink();
        Object.assign(d,{x:side<0?-20:1250,y:100,vx:side*60,time:.7,last:0,enteringViewport:false});
        d.render();
        const edge=d.x;
        assert.equal(Math.sign(d.vx),-side);
        assert.ok(Math.abs(d.vx)<=54);
        assert.equal(d.windDirection,-side);
        for (let t=16;t<=600;t+=16) {frames.delete(d.frame);d.tick(t);}
        assert.ok((d.x-edge)*-side>5,'moves away from the edge after contact');
        assert.equal(Math.sign(d.vx),-side);
    }
});

test('spawns range across the upper sky while leaving both outer corners clear', () => {
    const positions=[];
    for (const value of [0,.2,.5,.8,.999]) {
        const {api} = setup({random:()=>value});
        const d=api.dropFile();
        assert.ok(d.x>=120);
        assert.ok(d.x+d.element.offsetWidth<=1080);
        assert.ok(d.y+d.element.offsetHeight<0);
        positions.push(d.x);
    }
    assert.equal(new Set(positions).size,5);
    assert.ok(positions.at(-1)-positions[0]>700);
});
