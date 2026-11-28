
require("dotenv").config();

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const pino = require("pino");

const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason
} = require("@whiskeysockets/baileys");

const owner = String(process.env.BOT_OWNER || "")
  .replace(/[^0-9]/g, "");

const sessionDir =
  process.env.SESSION_DIR ||
  path.join(process.cwd(), "sessions");

const logger = pino({ level: "silent" });

if (!/^[1-9]\d{7,14}$/.test(owner)) {
  console.error(
    "Set BOT_OWNER in your environment using international format."
  );
  process.exit(1);
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

console.log("");
console.log("================================");
console.log("       ICEMAN-HA BOT");
console.log("     PRIVATE PAIRING SYSTEM");
console.log("================================");
console.log("");
console.log("Type exactly: connect admin");

rl.question("> ", async answer => {
  if (answer.trim().toLowerCase() !== "connect admin") {
    console.error("Command not recognized.");
    rl.close();
    process.exit(1);
  }

  rl.close();

  let sock;

  try {
    fs.mkdirSync(sessionDir, { recursive: true });

    const {
      state,
      saveCreds
    } = await useMultiFileAuthState(sessionDir);

    if (state.creds.registered) {
      console.log(
        "Your WhatsApp account is already linked."
      );
      console.log("Run npm start to start the bot.");
      process.exit(0);
    }

    const { version } =
      await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: state,
      logger,
      printQRInTerminal: false,
      browser: ["ICEMAN-HA", "Chrome", "1.0.0"]
    });

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
      if (connection === "open") {
        console.log("");
        console.log("WhatsApp linked successfully!");
        console.log("Your session has been saved.");
        console.log("You can now run npm start.");
      }

      if (connection === "close") {
        const statusCode =
          lastDisconnect?.error?.output?.statusCode;

        if (statusCode === DisconnectReason.loggedOut) {
          console.error("WhatsApp session logged out.");
        }
      }
    });

    await new Promise(resolve => setTimeout(resolve, 2000));

    const code = await sock.requestPairingCode(owner);

    console.log("");
    console.log("================================");
    console.log("  YOUR PAIRING CODE IS READY");
    console.log("================================");
    console.log("");
    console.log(`       ${code}`);
    console.log("");
    console.log("Enter it privately in WhatsApp.");
    console.log("Never share your pairing code.");
    console.log("");
    console.log("Keep this process running until linked.");

  } catch (err) {
    console.error(
      "Pairing failed:",
      err.message
    );

    if (sock) {
      try {
        sock.end(undefined);
      } catch (_) {}
    }

    process.exitCode = 1;
  }
});
