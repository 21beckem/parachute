// This file contains AI-generated code.
// Adapt connection lifecycle only; audio, matching, protocol and server remain upstream.
// Patch checked upstream anchors so an unexpected module change fails visibly.
window.adaptParachuteMeshSource = function (source, baseUrl) {
    const edits = [
        ['const link = new ProtocolClient(WebSocketServerUri);', 'let link = new ProtocolClient(WebSocketServerUri);'],
        [/^const isHostedLocally = .+;$/m, 'const isHostedLocally = false;'],
        ['#bindLinkEvents() {', '#bindLinkEvents() {\n        const boundLink = link;'],
        ["link.on('socket:close', (details) => {", "link.on('socket:close', (details) => {\n            if (boundLink !== link) return;"],
        ['    async init() {', `    get connectionOpen() { return link.ws.readyState === 1; }

    async reconnect() {
        const previous = link;
        const next = new ProtocolClient(WebSocketServerUri);
        link = next;
        this.#bindLinkEvents();
        previous.close();
        let timer;
        try {
            await Promise.race([next.ready, new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('Reconnect timed out.')), 10000);
            })]);
            if (link !== next) throw new Error('Reconnect superseded.');
            if (!analyzer.getLocalPacket()) throw new Error('The microphone pipeline is unavailable.');
            const { lat, lng } = await Geo.getLocation(); // Already cached by the successful initial begin.
            await next.request('ready', { lat, lng }, { timeout: 10000 });
            if (link !== next) throw new Error('Reconnect superseded.');
            this.#connected = this.#audioReady = this.#locationReady = this.#ready = true;
            keepAlive.enable();
            this.emit('connected', { uid: next.uid });
            this.emit('ready');
            return { success: true };
        } catch (error) {
            next.close();
            throw error;
        } finally { clearTimeout(timer); }
    }

    async init() {`]
    ];
    for (const [anchor, replacement] of edits) {
        if (typeof anchor === 'string' ? !source.includes(anchor) : !anchor.test(source))
            throw Error('The hosted MeshClient connection API changed. Update the reconnect integration.');
        source = source.replace(anchor, replacement);
    }
    // Blob modules need absolute imports, resolved against the final redirect URL.
    return source.replace(/(from\s+)(['"])(\.[^'"]+)\2/g,
        (_, prefix, quote, path) => `${prefix}${quote}${new URL(path, baseUrl).href}${quote}`);
};

// Load the live MeshClient. Its GitHub URL can redirect to a custom host.
window.loadParachuteMesh = async function () {
    const hostedClient = 'https://21beckem.github.io/same-room-detector/durable-object-server/mesh/mesh-client.js';
    const hosted = location.hostname.endsWith('github.io') || location.origin === new URL(hostedClient).origin;
    const entryUrl = hosted ? hostedClient
        : new URL('./mesh-runtime/durable-object-server/mesh/mesh-client.js', document.baseURI).href;
    const response = await fetch(entryUrl, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw Error(`MeshClient returned ${response.status}.`);
    const source = window.adaptParachuteMeshSource(await response.text(), response.url || entryUrl);
    const clientUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const NativeWorker = window.Worker;
    class MeshWorker extends NativeWorker {
        constructor(url, options) {
            const target = new URL(url, document.baseURI);
            if (options?.type !== 'module' || target.origin === location.origin) {
                super(url, options);
                return;
            }
            // The worker entry must belong to this page's origin. This tiny
            // bootstrap imports the actual hosted worker, preserving all its
            // relative imports, model URLs, and WASM URLs on the detector host.
            const bootstrap = URL.createObjectURL(new Blob([
                `import ${JSON.stringify(target.href)};`
            ], { type: 'text/javascript' }));
            try { super(bootstrap, options); }
            catch (error) { URL.revokeObjectURL(bootstrap); throw error; }
            const release = () => URL.revokeObjectURL(bootstrap);
            this.addEventListener('message', release, { once: true });
            this.addEventListener('error', release, { once: true });
        }
    }
    // MeshClient constructs its worker during module evaluation. Restore the
    // native browser API after that evaluation succeeds or fails.
    window.Worker = MeshWorker;
    try { return await import(clientUrl); }
    finally { window.Worker = NativeWorker; URL.revokeObjectURL(clientUrl); }
};
