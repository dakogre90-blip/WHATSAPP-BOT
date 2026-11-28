

const commands = require("../commands/registry");

function getText(message) {
  const m = message.message || {};

  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    ""
  );
}

async function reply(sock, jid, message, text) {
  await sock.sendMessage(jid, { text }, { quoted: message });
}

async function handleMessage(sock, message, config) {
  if (!message.message || message.key.fromMe) return;

  const prefix = config.prefix || ".";
  const text = getText(message).trim();

  if (!text.startsWith(prefix)) return;

  const body = text.slice(prefix.length).trim();
  const [rawCommand, ...args] = body.split(/\s+/);
  const command = (rawCommand || "").toLowerCase();

  if (!command || !commands[command]) return;

  const jid = message.key.remoteJid;
  const sender = message.key.participant || jid;

  const senderNumber = String(sender)
    .split("@")[0]
    .replace(/[^0-9]/g, "");

  const ownerNumber = String(config.owner || "")
    .replace(/[^0-9]/g, "");

  const input = args.join(" ");

  switch (command) {
    case "owner":
      return reply(
        sock,
        jid,
        message,
        `Bot owner: ${config.owner || "Not configured"}`
      );

    case "ping":
      return reply(sock, jid, message, "Pong! ICEMAN-HA is online.");

    case "menu":
    case "help": {
      const lines = Object.entries(commands).map(
        ([name, description]) =>
          `${prefix}${name} — ${description}`
      );

      return reply(
        sock,
        jid,
        message,
        `*ICEMAN- HACKER BOT — REGISTERED COMMANDS*\n\n${lines.join("\n")}\n\nSome commands are registered but not yet implemented.`
      );
    }

    case "about":
      return reply(
        sock,
        jid,
        message,
        "ICEMAN- HACKER BOT\nWhatsApp linked-device bot with a web dashboard."
      );

    case "date":
      return reply(
        sock,
        jid,
        message,
        `Server date: ${new Date().toLocaleDateString()}`
      );

    case "time":
      return reply(
        sock,
        jid,
        message,
        `Server time: ${new Date().toLocaleTimeString()}`
      );

    case "runtime": {
      const seconds = Math.floor(process.uptime());

      return reply(
        sock,
        jid,
        message,
        `Bot runtime: ${Math.floor(seconds / 3600)}h ${Math.floor(
          (seconds % 3600) / 60
        )}m ${seconds % 60}s`
      );
    }

    case "speed":
      return reply(
        sock,
        jid,
        message,
        "Bot is responding. Use .ping to test message delivery."
      );

    case "uppercase":
      if (!input) {
        return reply(sock, jid, message, `Usage: ${prefix}uppercase your text`);
      }
      return reply(sock, jid, message, input.toUpperCase());

    case "lowercase":
      if (!input) {
        return reply(sock, jid, message, `Usage: ${prefix}lowercase YOUR TEXT`);
      }
      return reply(sock, jid, message, input.toLowerCase());

    case "reverse":
      if (!input) {
        return reply(sock, jid, message, `Usage: ${prefix}reverse your text`);
      }
      return reply(sock, jid, message, [...input].reverse().join(""));

    case "wordcount":
      if (!input) {
        return reply(sock, jid, message, `Usage: ${prefix}wordcount your text`);
      }
      return reply(
        sock,
        jid,
        message,
        `Word count: ${input.trim().split(/\s+/).length}`
      );

    case "charcount":
      if (!input) {
        return reply(sock, jid, message, `Usage: ${prefix}charcount your text`);
      }
      return reply(
        sock,
        jid,
        message,
        `Character count: ${[...input].length}`
      );

    case "public":
    case "private":
    case "adminonly":
    case "mode":
    case "addadmin":
    case "deladmin":
    case "listadmin": {
      if (!ownerNumber || senderNumber !== ownerNumber) {
        return reply(
          sock,
          jid,
          message,
          "Only the configured owner can use this command."
        );
      }

      return reply(
        sock,
        jid,
        message,
        "This owner command is registered but its persistent server-side feature has not been implemented yet."
      );
    }

    default:
      return reply(
        sock,
        jid,
        message,
        `${prefix}${command} is registered, but its feature handler has not been implemented yet.`
      );
  }
}

module.exports = { handleMessage };
