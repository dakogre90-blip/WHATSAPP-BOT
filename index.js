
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

const PORT = Number(process.env.PORT || 3000);
const SESSION_DIR =
  process.env.SESSION_DIR || path.join(process.cwd(), "sessions");

const DATA_DIR =
  process.env.DATA_DIR || path.join(process.cwd(), "data");

const PUBLIC_DIR = path.join(__dirname, "public");

const OWNER = process.env.BOT_OWNER || "";
const PREFIX = process.env.BOT_PREFIX || ".";

const logger = pino({
  level: process.env.LOG_LEVEL || "info"
});

fs.mkdirSync(DATA_DIR, { recursive: true });

const statsFile = path.join(DATA_DIR, "visitor-stats.json");

let stats = {
  uniqueVisitors: []
};

try {
  if (fs.existsSync(statsFile)) {
    const saved = JSON.parse(
      fs.readFileSync(statsFile, "utf8")
    );

    stats.uniqueVisitors = Array.isArray(saved.uniqueVisitors)
      ? saved.uniqueVisitors
      : [];
  }
} catch (err) {
  logger.error({ err }, "Could not load visitor statistics.");
}

function persistStats() {
  const temp = `${statsFile}.tmp`;

  fs.writeFileSync(
    temp,
    JSON.stringify(stats),
    { mode: 0o600 }
  );

  fs.renameSync(temp, statsFile);
}

const activeVisitors = new Map();

let sock = null;
let whatsappConnected = false;
let reconnecting = false;
let botStartedAt = Date.now();

// Website
app.use(express.static(PUBLIC_DIR));

// Health
app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "iceman-hacker-bot"
  });
});

// Live status
app.get("/api/status", (_req, res) => {
  res.set("Cache-Control", "no-store");

  res.json({
    online: true,
    whatsappConnected,
    mode: process.env.BOT_MODE || "public",
    updatedAt: new Date().toISOString(),
    uptime: Math.floor(
      (Date.now() - botStartedAt) / 1000
    )
  });
});

// Website statistics
app.get("/api/stats", (_req, res) => {
  const cutoff = Date.now() - 75000;

  for (const [id, lastSeen] of activeVisitors) {
    if (lastSeen < cutoff) {
      activeVisitors.delete(id);
    }
  }

  res.set("Cache-Control", "no-store");

  res.json({
    visitors: stats.uniqueVisitors.length,
    connectedSessions: whatsappConnected ? 1 : 0,
    activeVisitors: activeVisitors.size
  });
});

// Visitor tracking
app.post("/api/visit", (req, res) => {
  const visitorId = req.body?.visitorId;

  if (
    typeof visitorId !== "string" ||
    !/^[a-f0-9-]{20,80}$/i.test(visitorId)
  ) {
    return res.status(400).json({
      error: "Invalid visitor identifier"
    });
  }

  const id = crypto
    .createHash("sha256")
    .update(visitorId)
    .digest("hex");

  if (!stats.uniqueVisitors.includes(id)) {
    stats.uniqueVisitors.push(id);
    persistStats();
  }

  activeVisitors.set(id, Date.now());

  res.json({ ok: true });
});

// Pairing-code endpoint
// Intentionally requires an authenticated admin route
// before exposing WhatsApp pairing functionality.
app.post("/api/pair", (_req, res) => {
  return res.status(501).json({
    error: "Pairing endpoint is not configured yet. Connect the pairing module first."
  });
});

// WhatsApp startup
async function startWhatsApp() {
  fs.mkdirSync(SESSION_DIR, { recursive: true });

  const { state, saveCreds } =
    await useMultiFileAuthState(SESSION_DIR);

  const { version } =
    await fetchLatestBaileysVersion();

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
      reconnecting = false;

      logger.info("WhatsApp connected successfully.");
    }

    if (connection === "close") {
      whatsappConnected = false;

      const statusCode =
        lastDisconnect?.error?.output?.statusCode;

      const shouldReconnect =
        statusCode !== DisconnectReason.loggedOut;

      logger.warn(
        { statusCode, shouldReconnect },
        "WhatsApp connection closed."
      );

      if (shouldReconnect && !reconnecting) {
        reconnecting = true;

        setTimeout(() => {
          reconnecting = false;

          startWhatsApp().catch(err => {
            logger.error(
              { err },
              "WhatsApp reconnection failed."
            );
          });
        }, 3000);
      } else if (!shouldReconnect) {
        logger.error(
          "WhatsApp logged out. Pair the account again."
        );
      }
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const message of messages) {
      try {
        await handleMessage(sock, message, {
          owner: OWNER,
          prefix: PREFIX
        });
      } catch (err) {
        logger.error(
          { err },
          "Message handler failed."
        );
      }
    }
  });
}

app.listen(PORT, "0.0.0.0", () => {
  logger.info(
    `ICEMAN-HACKER BOT listening on port ${PORT}`
  );

  startWhatsApp().catch(err => {
    logger.error(
      { err },
      "WhatsApp startup failed."
    );
  });
});
