// Ponte WhatsApp (Baileys) <-> motor Python (motor/bot.py).
// Recebe mensagens, envia para o motor em 127.0.0.1 e manda as respostas de volta.
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
} from "baileys";
import qrcode from "qrcode-terminal";
import pino from "pino";

const BOT_URL = process.env.BOT_URL || "http://127.0.0.1:8787/message";
const AUTH_DIR = process.env.BRIDGE_AUTH_DIR || "./auth";
const PAIR_ONLY = process.argv.includes("--parear");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function textoDa(msg) {
  const m = msg.message || {};
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ""
  );
}

async function responder(sock, msg) {
  const jid = msg.key.remoteJid;
  // número real do contato (no WhatsApp novo o jid pode vir como @lid)
  const alt = msg.key.remoteJidAlt || msg.key.senderPn || jid;
  const phone = alt.split("@")[0].split(":")[0];
  const res = await fetch(BOT_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: msg.key.id, jid, phone, text: textoDa(msg) }),
  });
  const { replies = [] } = await res.json();
  if (replies.length) await sock.readMessages([msg.key]).catch(() => {});
  for (const r of replies) {
    // pausa de "digitando..." proporcional ao texto: parece humano e reduz risco de bloqueio
    await sock.sendPresenceUpdate("composing", r.to).catch(() => {});
    await sleep(Math.min(1200 + r.text.length * 20, 6000));
    await sock.sendPresenceUpdate("paused", r.to).catch(() => {});
    await sock.sendMessage(r.to, { text: r.text });
  }
}

async function iniciar() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({}));
  const sock = makeWASocket({
    auth: state,
    version,
    logger: pino({ level: process.env.BAILEYS_LOG_LEVEL || "warn" }),
    browser: Browsers.ubuntu("Atendimento"),
    markOnlineOnConnect: false,
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log("Leia o QR no celular do número do bot: WhatsApp > Aparelhos conectados > Conectar aparelho");
      qrcode.generate(qr, { small: true });
    }
    if (connection === "open") {
      console.log("Conectado ao WhatsApp.");
      if (PAIR_ONLY) setTimeout(() => process.exit(0), 3000);
    }
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.error("Sessão encerrada no celular. Apague a pasta auth e pareie de novo.");
        process.exit(1);
      }
      setTimeout(iniciar, 5000); // reconecta
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify" || PAIR_ONLY) return;
    for (const msg of messages) {
      const jid = msg.key.remoteJid || "";
      // só conversas individuais iniciadas pelo cliente: nada de grupos, status ou canais
      if (msg.key.fromMe || !jid || jid.endsWith("@g.us") || jid === "status@broadcast" || jid.endsWith("@newsletter"))
        continue;
      try {
        await responder(sock, msg);
      } catch (e) {
        console.error("Erro ao responder:", e.message);
      }
    }
  });
}

iniciar();
