// This file contains AI-generated code.
// Local-only animation playground: no detector, permissions, or sharing service.
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createParachuteServer } = require('../server.cjs');
const server = createParachuteServer();
const serve = server.listeners('request')[0];
server.removeAllListeners('request');
server.on('request', (req, res) => {
    if (new URL(req.url, 'http://localhost').pathname !== '/') return serve(req, res);
    const html = readFileSync(path.join(__dirname, '../index.html'), 'utf8')
        .replace(/<script\b[^>]*src="([^"]+)"[^>]*><\/script>/g, (tag, src) => /^(parachute|tower)\.js/.test(src) ? tag : '')
        .replace('<title>Parachute</title>', '<title>Rocket claw · local preview</title>')
        .replace('</head>', '<style>@media(max-width:600px){#claw-preview-controls{top:88px!important;width:calc(100vw - 36px)!important;box-sizing:border-box}}</style></head>')
        .replace('</body>', `<script>
            document.body.classList.add('has-entered');
            document.querySelector('.welcome').hidden = true;
            document.querySelector('.header-tools').style.display = 'none';
            const bar = document.createElement('div');
            bar.id = 'claw-preview-controls';
            bar.style.cssText = 'position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:50;background:#fffaf0;border:2px solid #293d52;border-radius:16px;padding:12px 18px;box-shadow:0 5px 0 #293d5218;text-align:center;color:#293d52;font:14px system-ui;max-width:90vw';
            bar.innerHTML = '<strong>Rocket claw · local preview</strong><div style="font-size:12px;margin:5px 0 9px">Launch → claw arrives at 3 seconds → place → release → retreat</div><button type="button" id="replay-claw">Launch again</button>';
            document.body.append(bar);
            const replay = document.getElementById('replay-claw');
            const drop = document.getElementById('send-parachute');
            drop.disabled = false;
            async function launch() {
                if (window.ParachuteAnimation.launching) return;
                replay.disabled = drop.disabled = true;
                try { await window.animation.launchRocket(); }
                finally { replay.disabled = drop.disabled = false; }
            }
            replay.addEventListener('click', launch);
            drop.addEventListener('click', launch);
        </script></body>`);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
});
server.listen(3010, '127.0.0.1', () => console.log('Rocket claw preview: http://localhost:3010'));
