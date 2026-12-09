// This file contains AI-generated code.
// MeshClient is loaded through mesh-loader.js; this controller owns peer state and relays.
const IDENTITY = 'parachute:identity:v1';
const DEVICE_ID_KEY = 'parachute:device-id:v1';
const WARMUP_MS = 5000;
const TRANSFER_CHECK = 'parachute:transfer-check:v1';
const DEPARTURE = 'parachute:leaving:v1';
const CHECK_INTERVAL_MS = 2000;
const CHECK_TIMEOUT_MS = 3000;
const NEARBY_GRACE_MS = 30000;
const DELIVERY_GRACE_MS = 30000;

class ParachuteConnection {
    constructor() {
        // Keep a browser identity across reloads without relying on display names.
        this.deviceId = crypto.randomUUID();
        try {
            const saved = window.localStorage.getItem(DEVICE_ID_KEY);
            if (typeof saved === 'string' && /^[a-f0-9-]{36}$/i.test(saved)) this.deviceId = saved;
            else window.localStorage.setItem(DEVICE_ID_KEY, this.deviceId);
        } catch { /* Storage may be blocked; discovery still works for this visit. */ }
        this.devices = new Map();
        this.sessionId = crypto.randomUUID();
        this.superseded = new Set();
        this.signalLost = new Map();
        this.departed = new Set();
        this.handshakes = new Map();
        this.unsubscribers = [];
        this.active = false;
        this.starting = false;
        this.ready = false;
        this.channels = new Map();
        this.generation = 0;
        this.state = document.getElementById('connection-state');
        this.message = document.getElementById('connection-message');
        this.list = document.getElementById('nearby-devices');
        this.empty = document.getElementById('nearby-empty');
        this.send = document.getElementById('send-parachute');
        this.panel = this.state.closest('.connection-panel');
        this.send.addEventListener('click', () => window.parachuteSharing?.open());
        document.getElementById('retry-discovery').addEventListener('click', () => this.stopDiscovery());
        document.addEventListener('click', (event) => {
            if (!this.panel.contains(event.target)) this.panel.open = false;
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.panel.open) {
                this.panel.open = false;
                this.panel.querySelector('summary').focus();
            }
        });
        // Socket recovery preserves capture. Intentionally stopping still reloads
        // because the upstream singleton does not expose microphone cleanup.
        document.getElementById('stop-discovery').addEventListener('click', () => this.stopDiscovery());
        window.addEventListener('pagehide', () => this.destroy());
        window.addEventListener('online', () => { if (this.reconnecting) this.scheduleReconnect(0); });
        window.addEventListener('pageshow', (event) => {
            if (event.persisted) location.reload();
        });
        this.loading = this.initialize();
    }

    listen(event, callback) {
        this.unsubscribers.push(this.mesh.on(event, callback));
    }

    async withTimeout(promise, timeoutMs = 30000) {
        let timer;
        try {
            return await Promise.race([promise, new Promise((_, reject) => {
                timer = setTimeout(() => reject(Error('The discovery service timed out. Reload to retry.')), timeoutMs);
            })]);
        } finally { clearTimeout(timer); }
    }

    async initialize() {
        try {
            const { MeshClient } = await this.withTimeout(window.loadParachuteMesh());
            this.mesh = MeshClient;
            this.listen('initialized', () => { this.initialized = true; });
            this.listen('initError', ({ error }) => { this.initError = error; });
            this.listen('startError', ({ stage, error, result }) => {
                this.startFailure = { stage, error: result?.error || error };
            });
            this.listen('peerAdded', ({ uid }) => {
                if (this.superseded.has(uid)) return;
                this.clearSignalLoss(uid);
                this.departed.delete(uid);
                if (this.active) this.identify(uid);
                this.render();
            });
            this.listen('peerRemoved', ({ uid }) => {
                if (this.superseded.has(uid)) return;
                this.stopHandshake(uid);
                this.loseSignal(uid);
                this.render();
            });
            this.listen('peersUpdated', () => this.render());
            this.listen('relayMessage', (transfer) => this.receiveMessage(transfer));
            this.listen('relay', (transfer) => this.receiveBinary(transfer));
            this.handleServerDisconnect = (details = {}) => {
                const code = Number.isInteger(details.code) ? ` (code ${details.code})` : '';
                const reason = typeof details.reason === 'string' && details.reason.trim()
                    ? `: ${details.reason.trim().slice(0, 160)}` : '';
                const message = `Reconnecting… server connection interrupted${code}${reason}. Your page and received files are safe.`;
                this.lastDisconnect = {
                    at: new Date().toISOString(), code: details.code, reason: details.reason,
                    wasClean: details.wasClean, online: navigator.onLine,
                    visibility: document.visibilityState
                };
                console.warn('Parachute server connection closed', this.lastDisconnect);
                if (this.destroyed) return;
                if (this.reconnecting) return;
                if (!this.active) {
                    this.ready = false;
                    this.generation++;
                    this.closeAll(message);
                    window.dispatchEvent(new CustomEvent('discovery-error', { detail: message }));
                    return;
                }
                this.ready = false;
                this.reconnecting = true;
                for (const uid of this.handshakes.keys()) this.stopHandshake(uid);
                for (const uid of this.devices.keys()) this.loseSignal(uid);
                for (const [uid, channel] of this.channels) this.peerInterrupted(uid, channel, Error('Server connection interrupted.'));
                this.render(message);
                this.scheduleReconnect(1000);
            };
            this.listen('disconnected', this.handleServerDisconnect);
            await this.withTimeout(this.mesh.init());
            if (!this.initialized || !this.mesh.connected)
                throw this.initError || Error('The discovery server could not connect.');
            window.dispatchEvent(new CustomEvent('discovery-initialized'));
            return true;
        } catch (error) {
            this.loadError = error;
            console.error('Parachute scanner initialization failed:', error);
            this.mesh?.disconnect();
            this.render('Nearby discovery could not load. Check your connection and reload.');
            window.dispatchEvent(new CustomEvent('discovery-error', {
                detail: `The nearby scanner could not load: ${error.message || 'Unknown connection error'}. Reload to try again.`
            }));
            return false;
        }
    }

    async begin(displayName, onStatus = () => {}) {
        if (this.starting || this.active) return false;
        this.starting = true;
        const generation = this.generation;
        const current = () => generation === this.generation;
        const media = navigator.mediaDevices;
        const geo = navigator.geolocation;
        const getAudio = media?.getUserMedia;
        const getLocation = geo?.getCurrentPosition;
        const streams = new Set();
        let wrappedAudio, wrappedLocation;
        let finished = false, succeeded = false;
        let audioAccepted = false, locationAccepted = !!this.locationAccepted;
        let permissionsAcceptedAt = null;
        this.startFailure = null;
        const permissionsReady = () => {
            if (finished || !current() || !audioAccepted || !locationAccepted || permissionsAcceptedAt !== null) return;
            permissionsAcceptedAt = Date.now();
            this.permissionsAcceptedAt = permissionsAcceptedAt;
            onStatus('Permissions accepted. Getting five seconds of room sound…');
            window.dispatchEvent(new CustomEvent('discovery-warmup-start', {
                detail: { durationMs: WARMUP_MS, startedAt: permissionsAcceptedAt }
            }));
        };
        try {
            if (!window.isSecureContext || !getAudio || !getLocation)
                throw Error('Microphone and location access need HTTPS or localhost in a supported browser.');
            if (!(await this.loading)) throw this.loadError || Error('The discovery service could not load. Reload to retry.');
            if (!current()) throw Error('Discovery stopped. Reload to reconnect.');
            window.parachuteProfile = { displayName };
            onStatus('Allow microphone and location access to find nearby devices.');
            // Observe MeshClient's own requests instead of making a second set.
            // Keep the native callbacks and constraints; only allow more time
            // for location and accept a recent position on slow desktop providers.
            wrappedAudio = (constraints) => getAudio.call(media, constraints).then((stream) => {
                if (finished) stream.getTracks().forEach((track) => track.stop());
                else {
                    streams.add(stream);
                    audioAccepted = true;
                    permissionsReady();
                }
                return stream;
            });
            wrappedLocation = (success, failure, options) => getLocation.call(geo, (position) => {
                if (!finished && current()) {
                    this.locationAccepted = locationAccepted = true;
                    permissionsReady();
                }
                success(position);
            }, (error) => {
                if (!finished) this.startFailure = { stage: 'location', error };
                failure?.(error);
            }, { ...options, timeout: 30000, maximumAge: 60000 });
            media.getUserMedia = wrappedAudio;
            geo.getCurrentPosition = wrappedLocation;
            const result = await this.withTimeout(this.mesh.begin(), 45000);
            if (!result?.success || !this.mesh.connected) throw Error('The scanner could not start. Reload and try again.');
            // Cached upstream location or a browser with non-writable methods
            // may not call the observers. Successful begin still confirms both.
            audioAccepted = locationAccepted = true;
            permissionsReady();
            window.dispatchEvent(new CustomEvent('discovery-scanner-ready'));
            await new Promise((resolve) => setTimeout(resolve, Math.max(0, WARMUP_MS - (Date.now() - permissionsAcceptedAt))));
            if (!current() || !this.mesh.connected) throw Error('Discovery stopped. Reload to reconnect.');
            this.ready = this.active = true;
            this.monitorServer();
            window.dispatchEvent(new CustomEvent('discovery-warmup-end'));
            for (const uid of this.mesh.peers) this.identify(uid);
            this.render();
            succeeded = true;
            return true;
        } catch (error) {
            const message = this.startErrorMessage(error);
            onStatus(message);
            window.dispatchEvent(new CustomEvent('discovery-warmup-error', { detail: message }));
            return false;
        } finally {
            finished = true;
            if (media && wrappedAudio && media.getUserMedia === wrappedAudio) media.getUserMedia = getAudio;
            if (geo && wrappedLocation && geo.getCurrentPosition === wrappedLocation) geo.getCurrentPosition = getLocation;
            if (!succeeded) for (const stream of streams) stream.getTracks().forEach((track) => track.stop());
            this.starting = false;
        }
    }

    startErrorMessage(error) {
        const failure = this.startFailure;
        if (failure?.stage === 'location') {
            if (failure.error?.code === 1) return 'Location access is blocked. Allow Location for this website and in your device settings, then try again.';
            if (failure.error?.code === 2) return 'Your device could not find its location. Check that Location services are on, then try again.';
            if (failure.error?.code === 3) return 'Finding your location timed out. Check Location services and keep this page open while you try again.';
            return 'Location could not start. Check Location services and this website’s location permission, then try again.';
        }
        if (failure?.stage === 'audio') {
            if (failure.error?.name === 'NotAllowedError') return 'Microphone access is blocked. Allow the microphone for this website and in your device settings, then try again.';
            return `The microphone could not start: ${failure.error?.message || 'check your microphone and try again'}.`;
        }
        return error.message || 'Discovery could not start. Check your permissions and retry.';
    }

    stopHandshake(uid) {
        clearTimeout(this.handshakes.get(uid)?.timer);
        this.handshakes.delete(uid);
    }

    scheduleReconnect(delay) {
        if (this.destroyed || !this.reconnecting || this.reconnectAttempt) return;
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.reconnect(), delay);
    }

    monitorServer() {
        clearTimeout(this.serverMonitor);
        if (this.destroyed || !this.active) return;
        this.serverMonitor = setTimeout(() => {
            if (!this.reconnecting && this.mesh.connectionOpen === false)
                this.handleServerDisconnect({ reason: 'Server socket is no longer open' });
            this.monitorServer();
        }, 1000);
    }

    // Restore only the server socket; the upstream analyzer and local transfers stay in memory.
    async reconnect() {
        if (this.destroyed || !this.reconnecting || this.reconnectAttempt) return;
        if (navigator.onLine === false) {
            this.render('Reconnecting… waiting for your internet connection.');
            this.scheduleReconnect(5000);
            return;
        }
        this.reconnectAttempt = true;
        try {
            await this.mesh.reconnect();
            if (this.destroyed) { this.mesh.disconnect(); return; }
            if (!this.mesh.connected || this.mesh.ready === false) throw Error('Connection is not ready yet.');
            this.ready = true;
            this.reconnecting = false;
            this.reconnectFailures = 0;
            for (const uid of this.mesh.peers) this.identify(uid);
            // Previously identified pages can restore their session immediately,
            // without waiting for another sound comparison from the server.
            for (const uid of this.devices.keys()) void this.sendIdentity(uid, true).catch(() => {});
            this.render();
        } catch (error) {
            this.reconnectFailures = (this.reconnectFailures || 0) + 1;
            if (!this.destroyed) this.render('Reconnecting… retrying automatically. Your received files are still here.');
        } finally {
            this.reconnectAttempt = false;
            if (this.reconnecting) this.scheduleReconnect(Math.min(10000, 1000 * 2 ** Math.min(4, this.reconnectFailures || 0)));
        }
    }

    clearSignalLoss(uid) {
        clearTimeout(this.signalLost.get(uid)?.timer);
        this.signalLost.delete(uid);
    }

    loseSignal(uid) {
        if (this.signalLost.has(uid) || this.departed.has(uid)) return;
        const loss = { until: Date.now() + NEARBY_GRACE_MS };
        this.signalLost.set(uid, loss);
        loss.timer = setTimeout(async () => {
            loss.checking = true;
            try {
                if (!this.ready) throw Error('Server connection interrupted.');
                await this.withTimeout(this.mesh.relayMessage(uid, { type: TRANSFER_CHECK }, { timeout: CHECK_TIMEOUT_MS }), CHECK_TIMEOUT_MS);
                if (this.signalLost.get(uid) !== loss) return;
                this.clearSignalLoss(uid);
                // A quiet room can lose its sound match while both pages remain open.
                this.loseSignal(uid);
            } catch {
                if (this.signalLost.get(uid) !== loss) return;
                this.signalLost.delete(uid);
                if (!window.parachuteSharing?.hasActiveTransfer(uid)) {
                    this.devices.delete(uid);
                    this.closePeer(uid);
                }
            }
            this.render();
        }, NEARBY_GRACE_MS);
    }

    // Keep briefly unmatched but reachable peers eligible, excluding known departures.
    nearbyPeers() {
        if (!this.active) return [];
        return [...new Set([...this.mesh.peers, ...[...this.signalLost]
            .filter(([, loss]) => loss.checking || loss.until >= Date.now()).map(([uid]) => uid)])]
            .filter(uid => !this.departed.has(uid) && !this.superseded.has(uid));
    }

    peerActivity(uid) {
        const channel = this.channels.get(uid);
        if (!channel) return;
        channel.lastActivity = Date.now();
        channel.activityVersion++;
        if (channel.interruptedAt !== undefined) {
            delete channel.interruptedAt;
            window.parachuteSharing?.connectionStatus(uid, false);
            this.render();
        }
    }

    peerInterrupted(uid, channel, error) {
        if (this.channels.get(uid) !== channel) return;
        const wasInterrupted = channel.interruptedAt !== undefined;
        channel.interruptedAt ??= Date.now();
        console.warn('Parachute relay interrupted', { peer: uid, reason: error?.message });
        window.parachuteSharing?.connectionStatus(uid, true);
        if (!wasInterrupted) this.render();
        if (Date.now() - channel.interruptedAt >= DELIVERY_GRACE_MS)
            this.closePeer(uid, 'That device was unreachable for 30 seconds. Its unfinished transfer was removed.');
    }

    sendIdentity(uid, requestIdentity) {
        return this.mesh.relayMessage(uid, {
            type: IDENTITY,
            deviceId: this.deviceId,
            sessionId: this.sessionId,
            name: window.parachuteProfile.displayName,
            requestIdentity
        });
    }

    identify(uid) {
        if (!this.active || !this.ready || this.devices.has(uid) || this.handshakes.has(uid)) return;
        const state = { attempts: 0, timer: null };
        this.handshakes.set(uid, state);
        const attempt = async () => {
            if (this.handshakes.get(uid) !== state || !this.active || !this.mesh.peers.includes(uid)) return;
            state.attempts++;
            try { await this.sendIdentity(uid, true); } catch { /* Retry while the other device finishes starting. */ }
            if (this.handshakes.get(uid) !== state) return;
            if (state.attempts < 3) state.timer = setTimeout(attempt, 2500);
            else this.stopHandshake(uid);
        };
        void attempt();
    }

    receiveMessage({ from, msg }) {
        if (!Number.isInteger(from) || !msg) return;
        if (this.superseded.has(from)) return;
        if (msg.type === DEPARTURE) {
            this.clearSignalLoss(from);
            this.departed.add(from);
            this.devices.delete(from);
            this.closePeer(from, 'That device disconnected. Its unfinished transfers were removed.');
            return;
        }
        if (msg.type === TRANSFER_CHECK) { this.peerActivity(from); return; }
        if (msg.type === IDENTITY) {
            if (typeof msg.name !== 'string' || !msg.name.trim()) return;
            const deviceId = typeof msg.deviceId === 'string' && /^[a-f0-9-]{36}$/i.test(msg.deviceId)
                ? msg.deviceId : null;
            const continuing = deviceId && typeof msg.sessionId === 'string' && [...this.devices.values()]
                .some(device => device.deviceId === deviceId && device.sessionId === msg.sessionId);
            if (!this.nearbyPeers().includes(from) && !continuing) return;
            if (!this.devices.has(from) && this.devices.size >= 100 && !continuing) return;
            if (deviceId) {
                for (const [uid, device] of this.devices) {
                    if (uid === from || device.deviceId !== deviceId) continue;
                    // A reloaded page has lost its transfer buffers. Retire its old
                    // transport rather than routing unfinished packets to the new page.
                    this.superseded.add(uid);
                    this.stopHandshake(uid);
                    this.clearSignalLoss(uid);
                    this.devices.delete(uid);
                    if (typeof msg.sessionId === 'string' && device.sessionId === msg.sessionId)
                        this.remapPeer(uid, from);
                    else this.closePeer(uid, 'That device reloaded. Send any unfinished files again.');
                }
            }
            this.devices.set(from, { name: msg.name.trim().slice(0, 40), deviceId, sessionId: msg.sessionId });
            if (!this.mesh.peers.includes(from)) this.loseSignal(from);
            this.peerActivity(from);
            this.stopHandshake(from);
            if (this.active && msg.requestIdentity === true)
                void this.sendIdentity(from, false).catch(() => {});
            this.render();
            return;
        }
        if (!this.active || msg.version !== 2) return;
        if (!this.devices.has(from)) return; // Identify the session before routing retried packets.
        const sharing = window.parachuteSharing;
        const existing = sharing?.transports.get(from);
        const repeatedOffer = existing?.incoming?.id === msg.id;
        if (msg.type === 'offer' && !repeatedOffer && !this.nearbyPeers().includes(from)) {
            void this.mesh.relayMessage(from, { version: 2, type: 'decline', id: msg.id, reason: 'not-nearby' }).catch(() => {});
            return;
        }
        if (!existing && !this.nearbyPeers().includes(from)) return;
        this.peerActivity(from);
        const transport = existing || sharing?.transportFor(from);
        transport?.receive(msg);
    }

    receiveBinary({ from, payload, meta }) {
        if (!this.active || !this.channels.get(from)?.open
            || meta?.version !== 2 || meta.type !== 'chunk' || !ArrayBuffer.isView(payload)) return;
        this.peerActivity(from);
        window.parachuteSharing?.transports.get(from)?.receive({ ...meta, bytes: payload });
    }

    channelFor(uid) {
        const existing = this.channels.get(uid);
        if (existing?.open) return existing;
        if (!this.active || !this.mesh.connected || !this.nearbyPeers().includes(uid)) return null;
        // Transfer windows bound concurrency; MeshClient handles each relay ID.
        const channel = { open: true, peer: uid, lastActivity: Date.now(), activityVersion: 0 };
        channel.send = packet => {
            if (!channel.open) throw Error('The device disconnected.');
            const peer = channel.peer;
            this.monitorPeer(peer, channel);
            const activityVersion = channel.activityVersion;
            const delivery = (async () => {
                if (!channel.open) return;
                if (!this.ready) throw Error('Reconnecting to the server.');
                if (packet.type === 'chunk') {
                    const { bytes, ...meta } = packet;
                    await this.mesh.relay(peer, bytes, { meta, timeout: CHECK_TIMEOUT_MS });
                } else await this.mesh.relayMessage(peer, packet, { timeout: CHECK_TIMEOUT_MS });
                if (peer === channel.peer) this.peerActivity(peer);
            })().catch(error => {
                if (peer === channel.peer && channel.activityVersion === activityVersion) this.peerInterrupted(peer, channel, error);
            });
            return delivery;
        };
        this.channels.set(uid, channel);
        this.monitorPeer(uid, channel);
        return channel;
    }

    // A returning browser gets a new relay ID but keeps its in-memory transfer channel.
    remapPeer(previous, next) {
        const channel = this.channels.get(previous);
        if (channel) {
            clearTimeout(channel.monitor);
            channel.monitor = null;
            channel.peer = next;
            this.channels.delete(previous);
            this.channels.set(next, channel);
            this.monitorPeer(next, channel);
        }
        window.parachuteSharing?.reconnectPeer(previous, next);
    }

    monitorPeer(uid, channel) {
        if (channel.monitor || !channel.open) return;
        channel.monitor = setTimeout(async () => {
            channel.monitor = null;
            if (this.channels.get(uid) !== channel || !window.parachuteSharing?.hasActiveTransfer(uid)) return;
            await this.checkPeer(uid, channel);
            if (this.channels.get(uid) === channel) this.monitorPeer(uid, channel);
        }, CHECK_INTERVAL_MS);
    }

    async checkPeer(uid, channel) {
        if (channel.checking || !channel.open) return;
        if (channel.interruptedAt === undefined && Date.now() - channel.lastActivity < CHECK_INTERVAL_MS) return;
        channel.checking = true;
        const activityVersion = channel.activityVersion;
        let timer;
        try {
            await Promise.race([
                this.mesh.relayMessage(uid, { type: TRANSFER_CHECK }, { timeout: CHECK_TIMEOUT_MS }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(Error('Device is no longer reachable.')), CHECK_TIMEOUT_MS);
                })
            ]);
            this.peerActivity(uid);
        } catch (error) {
            // A timed-out probe must not override file traffic that just succeeded.
            if (channel.activityVersion === activityVersion && Date.now() - channel.lastActivity >= CHECK_INTERVAL_MS)
                this.peerInterrupted(uid, channel, error);
        } finally {
            clearTimeout(timer);
            channel.checking = false;
        }
    }

    closePeer(uid, message) {
        const channel = this.channels.get(uid);
        if (channel) { channel.open = false; clearTimeout(channel.monitor); }
        this.channels.delete(uid);
        window.parachuteSharing?.closePeer(uid);
        this.render(message);
    }

    closeAll(message) {
        for (const channel of this.channels.values()) {
            channel.open = false;
            clearTimeout(channel.monitor);
        }
        this.channels.clear();
        window.parachuteSharing?.reset();
        this.render(message);
    }

    render(message) {
        const nearby = this.nearbyPeers();
        const ids = [...nearby];
        for (const uid of this.channels.keys())
            if (!ids.includes(uid) && window.parachuteSharing?.hasActiveTransfer(uid)) ids.push(uid);
        this.state.textContent = this.reconnecting ? 'Reconnecting…' : this.active ? `Nearby devices (${nearby.length})` : 'Not connected';
        this.panel.dataset.state = this.reconnecting ? 'reconnecting' : this.active ? 'ready' : 'offline';
        this.message.textContent = message || (this.reconnecting
            ? 'Reconnecting automatically… keeping your page and received files.' : this.active
            ? 'Drop parachute sends an offer to everyone currently nearby. Each person catches their own.'
            : 'Click Connect to start nearby discovery.');
        this.list.replaceChildren();
        this.empty.hidden = ids.length > 0;
        this.empty.textContent = this.active
            ? 'No devices found yet. Open parachutefiles.com on another device and click Connect.'
            : 'Nearby devices will appear after you connect.';
        for (const uid of ids) {
            const item = document.createElement('li');
            const label = document.createElement('span');
            const signalChanged = this.reconnecting || this.channels.get(uid)?.interruptedAt !== undefined || !this.mesh.peers.includes(uid);
            label.textContent = `${this.devices.get(uid)?.name || 'Identifying device…'}${signalChanged
                ? nearby.includes(uid) ? ' · Reconnecting… (Signal interrupted)' : ' · Reconnecting… keeping transfer progress' : ''}`;
            item.append(label);
            this.list.append(item);
        }
        document.getElementById('stop-discovery').hidden = !this.active;
        this.send.disabled = !this.active || !nearby.length;
        window.parachuteSharing?.sync();
    }

    destroy() {
        if (this.destroyed) return this.shutdown;
        this.destroyed = true;
        clearTimeout(this.reconnectTimer);
        clearTimeout(this.serverMonitor);
        this.reconnecting = false;
        const mesh = this.mesh;
        // Best effort on a normal exit. Abrupt tab/network loss is covered by
        // bounded reachability checks while any offer or transfer is active.
        const notices = mesh?.connected && this.active ? [...new Set([...this.nearbyPeers(), ...this.channels.keys()])].map(uid =>
            mesh.relayMessage(uid, { type: DEPARTURE }, { timeout: 150 }).catch(() => {})
        ) : [];
        for (const uid of this.signalLost.keys()) this.clearSignalLoss(uid);
        this.generation++;
        this.active = this.ready = false;
        for (const uid of this.handshakes.keys()) this.stopHandshake(uid);
        this.closeAll();
        if (notices.length) {
            this.shutdown = new Promise(resolve => {
                let ended = false;
                const disconnect = () => { if (!ended) { ended = true; mesh.disconnect(); resolve(); } };
                const timer = setTimeout(disconnect, 150);
                void Promise.allSettled(notices).then(() => { clearTimeout(timer); disconnect(); });
            });
        } else mesh?.disconnect();
        for (const unsubscribe of this.unsubscribers) unsubscribe();
        this.unsubscribers = [];
        return this.shutdown;
    }

    stopDiscovery() {
        const closing = this.destroy();
        if (closing) void closing.then(() => location.reload());
        else location.reload();
    }

}
window.parachuteConnection = new ParachuteConnection();
