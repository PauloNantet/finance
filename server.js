const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');
const crypto = require('crypto');
const { makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const QRCode = require('qrcode');

// Carrega .env simples (CHAVE=VALOR) sem dependência externa (uso local)
try {
    for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (m) process.env[m[1]] = process.env[m[1]] || m[2].trim().replace(/^["']|["']$/g, '');
    }
} catch (e) { /* .env é opcional */ }

const app = express();
const PORT = 3005; // MUDAMOS A PORTA PARA 3005
const DB_FILE = path.join(__dirname, 'db.json');
const WA_SESSION_DIR = path.join(__dirname, '.wa-session');

// Login: FIN_USER/FIN_PASS no .env (local) e nas variáveis do Railway (online)
const FIN_USER = process.env.FIN_USER;
const FIN_PASS = process.env.FIN_PASS;
const FIN_SECRET = process.env.FIN_SECRET || crypto.randomBytes(16).toString('hex');

app.use(cors());

// Configuração robusta de limites usando o Express nativo
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

// Sem cache: o navegador sempre baixa HTML/JS/CSS novos (fim dos problemas de tela desatualizada)
app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});
app.use('/.wa-session', (req, res) => res.status(404).end());
app.use(express.static(__dirname, { maxAge: 0 }));

// --- LOGIN ---
// Token sem estado: base64url(user).timestamp.HMAC(SECRET) — dura 30 dias
function makeToken(user) {
    const ts = Date.now();
    const mac = crypto.createHmac('sha256', FIN_SECRET).update(`${user}:${ts}`).digest('hex');
    return `${Buffer.from(user).toString('base64url')}.${ts}.${mac}`;
}

function verifyToken(token) {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    let user = '';
    try { user = Buffer.from(parts[0], 'base64url').toString(); } catch (e) { return null; }
    const mac = crypto.createHmac('sha256', FIN_SECRET).update(`${user}:${parts[1]}`).digest('hex');
    if (mac !== parts[2]) return null;
    if (!parts[1] || Date.now() - parseInt(parts[1], 10) > 30 * 24 * 3600 * 1000) return null;
    return user;
}

function requireAuth(req, res, next) {
    const token = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '');
    if (verifyToken(token)) return next();
    res.status(401).json({ error: 'Não autenticado' });
}

app.post('/api/login', (req, res) => {
    if (!FIN_USER || !FIN_PASS) {
        res.status(500).json({ error: 'Credenciais não configuradas no servidor' });
        return;
    }
    const user = String((req.body && req.body.user) || '').trim();
    const pass = String((req.body && req.body.pass) || '');
    if (user === FIN_USER && pass === FIN_PASS) {
        console.log(`[${new Date().toLocaleTimeString()}] Login OK: ${user}`);
        res.json({ ok: true, token: makeToken(user) });
        return;
    }
    console.log(`[${new Date().toLocaleTimeString()}] Login falhou: ${user}`);
    res.status(401).json({ error: 'Usuário ou senha inválidos' });
});

app.get('/api/data', requireAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
        const data = fs.readFileSync(DB_FILE, 'utf8');
        res.json(JSON.parse(data));
    } catch (err) {
        res.status(500).json({ error: 'Erro ao ler db.json' });
    }
});

app.post('/api/data', requireAuth, (req, res) => {
    try {
        console.log(`[${new Date().toLocaleTimeString()}] Recebido POST de ${JSON.stringify(req.body).length} bytes`);
        fs.writeFileSync(DB_FILE, JSON.stringify(req.body, null, 2), 'utf8');
        console.log('✔ db.json salvo com sucesso na porta 3005!');
        res.json({ message: 'OK' });
    } catch (err) {
        console.error('Erro ao salvar:', err);
        res.status(500).json({ error: err.message });
    }
});

let waSocket = null;
let waQr = null;
let waStatus = 'disconnected';
let waStopped = false;
let waStarting = false;
let waReconnectTimer = null;
let waConnectionHandler = null;
let waRetryCount = 0;
let waError = '';
const waLogger = {
    level: 'silent',
    info() {}, warn() {}, error() {}, debug() {}, trace() {}, fatal() {},
    child() { return this; }
};

async function startWhatsApp() {
    if (waSocket || waStarting) return;
    waStarting = true;
    waStopped = false;
    waError = '';
    if (waReconnectTimer) { clearTimeout(waReconnectTimer); waReconnectTimer = null; }
    try {
        const { state, saveCreds } = await useMultiFileAuthState(WA_SESSION_DIR);
        waStatus = 'connecting';
        const sock = makeWASocket({
            auth: state,
            browser: ['Finance', 'Chrome', '1.0.0'],
            printQRInTerminal: false,
            logger: waLogger
        });
        waSocket = sock;
        sock.ev.on('creds.update', saveCreds);
        waConnectionHandler = async (update) => {
            const { connection, lastDisconnect, qr } = update;
            if (qr) {
                waQr = await QRCode.toDataURL(qr);
                waStatus = 'qr';
                waError = '';
            }
            if (connection === 'close') {
                waSocket = null;
                waStarting = false;
                waQr = null;
                waStatus = 'disconnected';
                const code = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
                if (code === DisconnectReason.loggedOut) {
                    waError = 'Sessão encerrada no celular. Use "Trocar número" para gerar um novo QR.';
                    waRetryCount = 0;
                } else if (waStopped) {
                    waError = 'Conexão cancelada.';
                } else if (waRetryCount < 3) {
                    waRetryCount++;
                    waReconnectTimer = setTimeout(startWhatsApp, 3000);
                } else {
                    waError = 'Não foi possível conectar. Tente novamente.';
                    waRetryCount = 0;
                }
            } else if (connection === 'open') {
                waStatus = 'connected';
                waQr = null;
                waError = '';
                waRetryCount = 0;
                console.log('WhatsApp conectado');
            } else if (connection === 'connecting') {
                waStatus = 'connecting';
            }
        };
        sock.ev.on('connection.update', waConnectionHandler);
    } catch (err) {
        waStarting = false;
        waStatus = 'disconnected';
        waError = err.message;
        throw err;
    }
}

function stopWhatsApp() {
    waStopped = true;
    if (waReconnectTimer) { clearTimeout(waReconnectTimer); waReconnectTimer = null; }
    const sock = waSocket;
    waSocket = null;
    waStarting = false;
    waQr = null;
    waStatus = 'disconnected';
    waError = 'Conexão cancelada.';
    if (sock) {
        try { if (waConnectionHandler) sock.ev.off('connection.update', waConnectionHandler); } catch (err) {}
        try { sock.end(new Error('Conexão cancelada pelo usuário')); } catch (err) {}
    }
    waConnectionHandler = null;
}

function resetWhatsApp() {
    stopWhatsApp();
    try { fs.rmSync(WA_SESSION_DIR, { recursive: true, force: true }); } catch (err) {}
    waStopped = false;
    waRetryCount = 0;
    waError = 'Sessão apagada. Clique em Conectar para gerar um novo QR.';
}

app.get('/api/wa/status', requireAuth, (req, res) => res.json({ status: waStatus, qr: waQr, error: waError }));
app.post('/api/wa/connect', requireAuth, async (req, res) => {
    try {
        waStopped = false;
        waError = '';
        await startWhatsApp();
        res.json({ ok: true, status: waStatus });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});
app.post('/api/wa/cancel', requireAuth, (req, res) => {
    stopWhatsApp();
    res.json({ ok: true, status: waStatus });
});
app.post('/api/wa/reset', requireAuth, (req, res) => {
    resetWhatsApp();
    res.json({ ok: true, status: waStatus });
});
app.post('/api/wa/send', requireAuth, async (req, res) => {
    if (waStatus !== 'connected' || !waSocket) {
        return res.status(400).json({ error: waError || 'WhatsApp não conectado. Escaneie o QR Code.' });
    }
    let phone = String((req.body && req.body.phone) || '').replace(/\D/g, '');
    if (!phone) return res.status(400).json({ error: 'Telefone não informado' });
    if (phone.length <= 11 && !phone.startsWith('55')) phone = '55' + phone;
    const message = String((req.body && req.body.message) || '').trim();
    if (!message) return res.status(400).json({ error: 'Mensagem vazia' });
    try {
        const sent = await waSocket.sendMessage(`${phone}@s.whatsapp.net`, { text: message });
        res.json({ ok: true, id: sent && sent.key && sent.key.id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.listen(PORT, () => {
    console.log(`\n=========================================`);
    console.log(`🚀 NOVO SERVIDOR RODANDO NA PORTA: 3005`);
    console.log(`Acesse agora: http://localhost:3005`);
    if (!FIN_USER || !FIN_PASS) console.log(`⚠️  FIN_USER/FIN_PASS não configurados (crie o .env ou variáveis do servidor)`);
    console.log(`=========================================\n`);
    startWhatsApp().catch(err => console.error('Erro ao iniciar WhatsApp:', err.message));
});
