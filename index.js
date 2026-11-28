require("dotenv").config();

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const pino = require("pino");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");
const { handleMessage } = require("./handlers/message");

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

const PORT = Number(process.env.PORT || 3000);
const SESSION_DIR = process.env.SESSION_DIR || path.join(process.cwd(), "sessions");
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
const OWNER = process.env.BOT_OWNER || "";
const PREFIX = process.env.BOT_PREFIX || ".";
const logger = pino({ level: process.env.LOG_LEVEL || "info" });

fs.mkdirSync(DATA_DIR, { recursive: true });
const statsFile = path.join(DATA_DIR, "visitor-stats.json");
let stats = { uniqueVisitors: [], activeVisitors: {} };
try {
  if (fs.existsSync(statsFile)) {
    const saved = JSON.parse(fs.readFileSync(statsFile, "utf8"));
    stats = {
      uniqueVisitors: Array.isArray(saved.uniqueVisitors) ? saved.uniqueVisitors : [],
      activeVisitors: saved.activeVisitors && typeof saved.activeVisitors === "object" ? saved.activeVisitors : {}
    };
  }
} catch (err) {
  logger.error({ err }, "Could not read visitor statistics; starting fresh.");
}
const persistStats = () => {
  const temp = `${statsFile}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(stats), { mode: 0o600 });
  fs.renameSync(temp, statsFile);
};
const activeVisitors = new Map();
let whatsappConnected = false;

app.get("/health", (_req, res) => res.json({ ok: true, service: "iceman-hacker-bot" }));
app.get("/api/stats", (_req, res) => {
  const cutoff = Date.now() - 75000;
  for (const [id, lastSeen] of activeVisitors) if (lastSeen < cutoff) activeVisitors.delete(id);
  res.set("Cache-Control", "no-store");
  res.json({ uniqueVisitors: stats.uniqueVisitors.length, activeVisitors: activeVisitors.size, whatsappConnected });
});
app.post("/api/visit", (req, res) => {
  const visitorId = req.body && req.body.visitorId;
  if (typeof visitorId !== "string" || !/^[a-f0-9-]{20,80}$/i.test(visitorId)) {
    return res.status(400).json({ error: "Invalid visitor identifier" });
  }
  // Store only a one-way hash; no IP address or contact details are collected.
  const id = crypto.createHash("sha256").update(visitorId).digest("hex");
  if (!stats.uniqueVisitors.includes(id)) {
    stats.uniqueVisitors.push(id);
    persistStats();
  }
  activeVisitors.set(id, Date.now());
  res.set("Cache-Control", "no-store");
  res.json({ ok: true });
});

let sock;
let reconnecting = false;
async function startWhatsApp() {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
  const { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: ["ICEMAN-HA", "Chrome", "1.0.0"]
  });
  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
    if (connection === "open") {
      whatsappConnected = true;
      logger.info("WhatsApp connection established.");
      reconnecting = false;
    }
    if (connection === "close") {
      whatsappConnected = false;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
      logger.warn({ statusCode, shouldReconnect }, "WhatsApp connection closed.");
      if (shouldReconnect && !reconnecting) {
        reconnecting = true;
        setTimeout(() => startWhatsApp().catch(err => logger.error(err)), 3000);
      } else if (!shouldReconnect) {
        logger.error("WhatsApp session logged out. Run npm run pair to link again.");
      }
    }
  });
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const message of messages) {
      try {
        await handleMessage(sock, message, { owner: OWNER, prefix: PREFIX });
      } catch (err) {
        logger.error({ err }, "Message handler failed.");
      }
    }
  });
}

app.listen(PORT, () => {
  logger.info(`ICEMAN-HA dashboard listening on port ${PORT}`);
  startWhatsApp().catch(err => logger.error({ err }, "WhatsApp startup failed."));
});
