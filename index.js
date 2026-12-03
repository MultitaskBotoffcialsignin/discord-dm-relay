require("dotenv").config();

// Render Web Service health-check server
const http = require("node:http");
const webServer = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("Discord DM Relay is running.\\n");
});
webServer.listen(process.env.PORT || 3000, "0.0.0.0", () => {
  console.log(`WEB SERVER LISTENING ON PORT ${process.env.PORT || 3000}`);
});

const {
  Client,
  GatewayIntentBits,
  Partials,
  Events
} = require("discord.js");

const token = process.env.DISCORD_TOKEN;
const ownerId = process.env.OWNER_ID;

if (!token || !ownerId) {
  console.error("Missing DISCORD_TOKEN or OWNER_ID in environment variables.");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel, Partials.Message]
});

// Fallback recipient for plain-text replies. Replying directly to a
// forwarded message is more reliable when several people are chatting.
let mostRecentUserId = null;

function getUserIdFromRelayMessage(content = "") {
  const match = content.match(/DISCORD - (\d{17,20})/);
  return match ? match[1] : null;
}

client.once(Events.ClientReady, (readyClient) => {
  console.log(`ONLINE: ${readyClient.user.tag}`);
  console.log("DM RELAY READY");
});

client.on(Events.MessageCreate, async (message) => {
  try {
    if (message.author.id === client.user.id || message.author.bot) return;
    if (!message.channel.isDMBased()) return;

    // Messages YOU send to the bot are replies to the last sender,
    // or to the user ID shown in the message you directly replied to.
    if (message.author.id === ownerId) {
      let recipientId = null;

      if (message.reference?.messageId) {
        try {
          const original = await message.channel.messages.fetch(
            message.reference.messageId
          );
          recipientId = getUserIdFromRelayMessage(original.content);
        } catch {
          // If the referenced message is unavailable, use the latest sender.
        }
      }

      recipientId = recipientId || mostRecentUserId;

      if (!recipientId) {
        await message.reply(
          "No conversation is active yet. Someone must DM this bot first."
        );
        return;
      }

      if (recipientId === ownerId || recipientId === client.user.id) {
        await message.reply("That recipient is not valid.");
        return;
      }

      const replyText = message.content.trim();
      if (!replyText) {
        await message.reply("Please send a text message to relay.");
        return;
      }

      const recipient = await client.users.fetch(recipientId);
      await recipient.send({
        content: replyText,
        allowedMentions: { parse: [] }
      });

      await message.react("✅");
      console.log(`REPLY DELIVERED: ${recipientId}`);
      return;
    }

    // Incoming DM from another Discord user.
    mostRecentUserId = message.author.id;

    const owner = await client.users.fetch(ownerId);
    const attachmentLines = [...message.attachments.values()]
      .map((file) => file.url)
      .join("\n");

    const forwardedContent = [
      "📩 NEW DM RECEIVED",
      `From: ${message.author.tag}`,
      `DISCORD - ${message.author.id}`,
      "",
      message.content || "(No text message)",
      attachmentLines ? `\nAttachments:\n${attachmentLines}` : ""
    ].filter(Boolean).join("\n");

    // Keep the relay under Discord's 2,000-character message limit.
    await owner.send({
      content: forwardedContent.slice(0, 1990),
      allowedMentions: { parse: [] }
    });

    console.log(`NEW DM: ${message.author.tag} (${message.author.id})`);
  } catch (error) {
    console.error("RELAY ERROR:", error);

    if (message.author.id === ownerId) {
      try {
        await message.reply(
          "❌ I couldn't deliver that message. The user may have DMs disabled."
        );
      } catch {}
    }
  }
});

client.login(token);
