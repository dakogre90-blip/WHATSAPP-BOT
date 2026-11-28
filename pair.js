require("dotenv").config();

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const pino = require("pino");
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");

const owner = String(process.env.BOT_OWNER || "").replace(/[^0-9]/g, "");
const sessionDir = process.env.SESSION_DIR || path.join(process.cwd(), "sessions");

if (!/^[1-9]\d{7,14}$/.test(owner)) {
  console.error("Set BOT_OWNER in your server environment using international format, e.g. +233XXXXXXXXX.");
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log("ICEMAN-HA private WhatsApp pairing");
console.log("Type exactly: connect admin");
rl.question("> ", async answer => {
  if (answer.trim().toLowerCase() !== "connect admin") {
    console.error("Command not recognized. No pairing request was made.");
    rl.close();
    process.exit(1);
  }
  rl.close();

  try {
    fs.mkdirSync(sessionDir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    if (state.creds.registered) {
      console.log("This owner account already has a linked session. Start the bot with npm start.");
      process.exit(0);
    }
    const { version } = await fetchLatestBaileysVersion();
    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: "silent" }),
      printQRInTerminal: false,
      browser: ["ICEMAN-HA", "Chrome", "1.0.0"]
    });
    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", ({ connection }) => {
      if (connection === "open") {
        console.log("WhatsApp linked successfully. Session saved. You can now run npm start.");
      }
    });
    // Allow the socket to initialize before requesting the WhatsApp-generated code.
    await new Promise(resolve => setTimeout(resolve, 1800));
    const code = await sock.requestPairingCode(owner);
    console.log("\nYOUR WHATSAPP PAIRING CODE:");
    console.log(`\n    ${code}\n`);
    console.log("On your phone: WhatsApp > Linked devices > Link a device > Link with phone number instead.");
    console.log("Enter this code privately. Do not share it or post a screenshot.");
    console.log("Keep this terminal running until the connection succeeds.");
  } catch (err) {
    console.error("Could not request pairing code:", err.message);
    process.exitCode = 1;
  }
});
