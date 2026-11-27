
require("dotenv").config();

const express = require("express");
const {
  Client, GatewayIntentBits, Partials, REST, Routes,
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, ChannelType, PermissionsBitField
} = require("discord.js");

const required = ["BOT_TOKEN", "CLIENT_ID", "GUILD_ID"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Missing required environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const envConfig = {
  brand_name: process.env.BRAND_NAME || "7evnStore",
  tagline: process.env.BRAND_TAGLINE || "ELEVATE YOUR EXPERIENCE",
  brand_color: process.env.BRAND_COLOR || "0xBFC3C9",
  welcome_channel_id: process.env.WELCOME_CHANNEL_ID || "",
  rules_channel_id: process.env.RULES_CHANNEL_ID || "",
  store_channel_id: process.env.STORE_CHANNEL_ID || "",
  support_panel_channel_id: process.env.SUPPORT_PANEL_CHANNEL_ID || "",
  partnership_panel_channel_id: process.env.PARTNERSHIP_PANEL_CHANNEL_ID || "",
  log_channel_id: process.env.LOG_CHANNEL_ID || "",
  member_role_id: process.env.MEMBER_ROLE_ID || "",
  support_role_id: process.env.SUPPORT_ROLE_ID || "",
  admin_role_id: process.env.ADMIN_ROLE_ID || "",
  ticket_category_id: process.env.TICKET_CATEGORY_ID || "",
  welcome_title: "Welcome to 7evnStore",
  welcome_message: "We're glad you're here. Please read the community guidelines and take a look around.",
  rules_title: "Community Guidelines",
  rules_message: "",
  store_title: "7evnStore · Information",
  store_message: "",
  support_title: "Help & Purchases",
  support_message: "Need help with the 7evnStore community or server? Open a private support ticket below.",
  partnership_title: "Partnership Enquiries",
  partnership_message: "Interested in a community collaboration with 7evnStore? Open a private enquiry and tell us about your community and proposal."
};

const app = express();
app.get("/", (_req, res) => res.status(200).send(`${envConfig.brand_name} bot is online.`));
app.get("/health", (_req, res) => res.status(200).json({ status: "ok", bot: envConfig.brand_name }));
app.listen(Number(process.env.PORT || 10000), "0.0.0.0", () => console.log("Health server listening"));

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  partials: [Partials.GuildMember]
});

const CONFIG_KEYS = [
  "brand_name", "tagline", "brand_color",
  "welcome_title", "welcome_message",
  "rules_title", "rules_message",
  "store_title", "store_message",
  "support_title", "support_message",
  "partnership_title", "partnership_message",
  "welcome_channel_id", "rules_channel_id", "store_channel_id",
  "support_panel_channel_id", "partnership_panel_channel_id", "log_channel_id",
  "member_role_id", "support_role_id", "admin_role_id", "ticket_category_id"
];

const configChoices = CONFIG_KEYS.map(key => ({ name: key, value: key }));
const commands = [
  new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Create the private bot database and publish configured panels.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder()
    .setName("config")
    .setDescription("View or change persistent bot settings.")
    .addSubcommand(sub => sub.setName("show").setDescription("Show the current bot configuration."))
    .addSubcommand(sub => sub.setName("set")
      .setDescription("Change a setting (saved in the private database channel).")
      .addStringOption(option => option.setName("key").setDescription("Setting to change").setRequired(true).addChoices(...configChoices))
      .addStringOption(option => option.setName("value").setDescription("New value").setRequired(true).setMaxLength(1800)))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder()
    .setName("panel")
    .setDescription("Publish or refresh a branded panel.")
    .addSubcommand(sub => sub.setName("send").setDescription("Send a panel to a channel.")
      .addStringOption(option => option.setName("type").setDescription("Panel to send").setRequired(true).addChoices(
        { name: "Guidelines", value: "rules" },
        { name: "Store information", value: "store" },
        { name: "Support tickets", value: "support" },
        { name: "Partnership enquiries", value: "partnership" }
      ))
      .addChannelOption(option => option.setName("channel").setDescription("Destination channel").setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder()
    .setName("announce")
    .setDescription("Publish a branded announcement.")
    .addStringOption(option => option.setName("message").setDescription("Announcement text").setRequired(true).setMaxLength(1800))
    .addChannelOption(option => option.setName("channel").setDescription("Destination channel").addChannelTypes(ChannelType.GuildText))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("serverinfo").setDescription("Show information about this community.")
].map(command => command.toJSON());

let db = null;
let liveConfig = { ...envConfig };

class DiscordChannelStore {
  constructor(channel) {
    this.channel = channel;
    this.messages = new Map();
    this.values = new Map();
    this.chunks = new Map();
  }

  async load() {
    let before;
    while (true) {
      const batch = await this.channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
      if (!batch.size) break;
      for (const message of batch.values()) {
        const chunkMatch = message.content.match(/^7EVN_DB_CHUNK_V1:([a-zA-Z0-9:_-]+):(\d+):([A-Za-z0-9+/=]+)$/);
        if (chunkMatch) {
          const [, key, index] = chunkMatch;
          if (!this.chunks.has(key)) this.chunks.set(key, new Map());
          this.chunks.get(key).set(Number(index), message);
          continue;
        }
        const match = message.content.match(/^7EVN_DB_V1:([a-zA-Z0-9:_-]+):([A-Za-z0-9+/=]+)$/);
        if (!match) continue;
        try {
          const value = JSON.parse(Buffer.from(match[2], "base64").toString("utf8"));
          this.messages.set(match[1], message);
          this.values.set(match[1], value);
        } catch (error) {
          console.warn("Skipping unreadable database record:", match[1]);
        }
      }
      before = batch.last().id;
      if (batch.size < 100) break;
    }
  }

  get(key) {
    const stored = this.values.get(key);
    if (stored && typeof stored === "object" && Number.isInteger(stored.__chunked)) {
      const parts = [];
      const map = this.chunks.get(key) || new Map();
      for (let i = 0; i < stored.__chunked; i++) {
        const chunkMessage = map.get(i);
        if (!chunkMessage) throw new Error(`Missing database chunk ${i} for ${key}.`);
        const match = chunkMessage.content.match(/^7EVN_DB_CHUNK_V1:[^:]+:\d+:([A-Za-z0-9+/=]+)$/);
        if (!match) throw new Error(`Invalid database chunk ${i} for ${key}.`);
        parts.push(match[1]);
      }
      return JSON.parse(Buffer.from(parts.join(""), "base64").toString("utf8"));
    }
    return stored;
  }

  async set(key, value) {
    const encoded = Buffer.from(JSON.stringify(value), "utf8").toString("base64");
    const normalContent = `7EVN_DB_V1:${key}:${encoded}`;
    if (normalContent.length > 1900) {
      const chunks = encoded.match(/.{1,1500}/g) || [];
      const oldMap = this.chunks.get(key) || new Map();
      const newMap = new Map();
      for (let i = 0; i < chunks.length; i++) {
        const chunkContent = `7EVN_DB_CHUNK_V1:${key}:${i}:${chunks[i]}`;
        const oldMessage = oldMap.get(i);
        const message = oldMessage
          ? await oldMessage.edit({ content: chunkContent })
          : await this.channel.send({ content: chunkContent });
        newMap.set(i, message);
      }
      this.chunks.set(key, newMap);
      const manifestContent = `7EVN_DB_V1:${key}:${Buffer.from(JSON.stringify({ __chunked: chunks.length })).toString("base64")}`;
      const existing = this.messages.get(key);
      const manifest = existing
        ? await existing.edit({ content: manifestContent })
        : await this.channel.send({ content: manifestContent });
      this.messages.set(key, manifest);
      this.values.set(key, { __chunked: chunks.length });
      return;
    }

    const existing = this.messages.get(key);
    const message = existing
      ? await existing.edit({ content: normalContent })
      : await this.channel.send({ content: normalContent });
    this.messages.set(key, message);
    this.values.set(key, value);
  }
}

function brandName() { return liveConfig.brand_name || "7evnStore"; }
function baseEmbed(title, description) {
  return new EmbedBuilder()
    .setAuthor({ name: brandName(), iconURL: client.user?.displayAvatarURL() })
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: liveConfig.tagline || "ELEVATE YOUR EXPERIENCE" });
}
function defaultRulesText() {
  return [
    "Welcome to **7evnStore**. Please keep this community respectful, safe and useful for everyone.",
    "",
    "**01 · Respect** — Treat members and staff respectfully. Harassment, hate speech and threats are not allowed.",
    "**02 · Keep it appropriate** — No NSFW content, scams, malicious links, impersonation or deceptive activity.",
    "**03 · No spam** — Avoid flooding chat, unsolicited advertising, mass mentions and repeated messages.",
    "**04 · Protect your privacy** — Never post passwords, login details, personal information or private conversations.",
    "**05 · Platform rules apply** — Follow Discord's Terms and Community Guidelines and Roblox's Terms. Never share passwords, login details or other sensitive information.",
    "**06 · Listen to staff** — Follow reasonable moderator instructions. Use the support panel if you need help.",
    "",
    "By staying in the server, you agree to follow these guidelines. Staff may remove content or take moderation action when needed."
  ].join("\n");
}
function defaultStoreText() {
  return [
    `Welcome to **${brandName()}**. Find Bloxburg cash pricing below, or open a Purchase ticket for questions and alt-account enquiries.`,
    "",
    "Alt-account pricing and availability are confirmed in a Purchase ticket. Never share passwords or login credentials."
  ].join("\n");
}
function rulesEmbed() {
  return baseEmbed(liveConfig.rules_title || "Community Guidelines", liveConfig.rules_message || defaultRulesText());
}
function storeEmbed() {
  return baseEmbed(liveConfig.store_title || `${brandName()} · Store`,
    liveConfig.store_message || defaultStoreText())
    .addFields(
      {
        name: "Bloxburg Cash",
        value: "**Minimum order: 1M — $5**\n2M — $10 · 5M — $25 · 10M — $50\n**Rate: $5 per 1M**"
      },
      {
        name: "Alt Accounts",
        value: "Pricing and availability are **confirmed in a Purchase ticket**. Never share passwords or login credentials."
      }
    );
}
function welcomeEmbed(member) {
  return baseEmbed(
    liveConfig.welcome_title || `Welcome to ${brandName()}`,
    `Welcome ${member}!\n\n${liveConfig.welcome_message || "We're glad you're here. Please read the community guidelines and take a look around."}\n\n**Members:** ${member.guild.memberCount}`
  ).setThumbnail(member.user.displayAvatarURL({ size: 256 }));
}
function supportPanelEmbed() {
  return baseEmbed(liveConfig.support_title || "Help & Purchases",
    `${liveConfig.support_message || "Choose Help for community or server questions, or Purchase for Bloxburg cash and alt-account enquiries."}\n\nBloxburg cash starts at **1M for $5** ($5 per 1M). Alt-account pricing and availability are confirmed in a Purchase ticket.\n\nPlease do not share passwords, login credentials or sensitive personal information.`);
}
function partnershipPanelEmbed() {
  return baseEmbed(liveConfig.partnership_title || "Partnership Enquiries",
    `${liveConfig.partnership_message || "Interested in a community collaboration? Open a private enquiry and tell us about your community and proposal."}\n\nUse the option below for community partnership enquiries. Please include a short introduction and your proposal.`);
}
function welcomeButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("guidelines_ack").setLabel("I've read the guidelines").setStyle(ButtonStyle.Secondary).setEmoji("📜")
  );
}
function ticketPanelRow(types) {
  const options = {
    help: { label: "Help", description: "Get help with the server or community.", emoji: "🎫" },
    purchase: { label: "Purchase", description: "Ask about Bloxburg cash or alt accounts.", emoji: "🛍️" },
    partnership: { label: "Partnership", description: "Discuss a community collaboration.", emoji: "🤝" }
  };
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId("ticket_create").setPlaceholder("Choose a ticket type").addOptions(
      ...types.map(type => ({ ...options[type], value: type }))
    )
  );
}
function closeTicketRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket_close").setLabel("Close ticket").setStyle(ButtonStyle.Danger).setEmoji("🔒")
  );
}
function panelPayload(type) {
  if (type === "rules") return { embeds: [rulesEmbed()], components: [welcomeButtons()] };
  if (type === "store") return { embeds: [storeEmbed()], components: [ticketPanelRow(["purchase"])] };
  if (type === "support") return { embeds: [supportPanelEmbed()], components: [ticketPanelRow(["help", "purchase"])] };
  if (type === "partnership") return { embeds: [partnershipPanelEmbed()], components: [ticketPanelRow(["partnership"])] };
  throw new Error("Unknown panel type.");
}
async function ensureDatabaseChannel(guild) {
  let channel = process.env.DATABASE_CHANNEL_ID
    ? await guild.channels.fetch(process.env.DATABASE_CHANNEL_ID).catch(() => null)
    : null;
  if (!channel) {
    await guild.channels.fetch().catch(() => null);
    channel = guild.channels.cache.find(ch => ch.type === ChannelType.GuildText && ch.name === "bot-database");
  }
  if (!channel) {
    channel = await guild.channels.create({
      name: "bot-database",
      type: ChannelType.GuildText,
      topic: "Private storage for 7evnStore bot configuration and operational records. Do not post sensitive information.",
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
        { id: client.user.id, allow: [
          PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages,
          PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.ManageMessages
        ] }
      ]
    });
  }
  if (!channel?.isTextBased()) throw new Error("DATABASE_CHANNEL_ID is not a text channel.");
  // Enforce privacy even if an existing channel was supplied by ID or found by name.
  await channel.permissionOverwrites.edit(guild.roles.everyone, {
    ViewChannel: false
  });
  await channel.permissionOverwrites.edit(client.user.id, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
    ManageMessages: true
  });
  const store = new DiscordChannelStore(channel);
  await store.load();
  db = store;
  const saved = db.get("config");
  liveConfig = { ...envConfig, ...(saved && typeof saved === "object" ? saved : {}) };
  if (!saved) await db.set("config", liveConfig);
  return channel;
}
async function saveConfig() {
  if (!db) throw new Error("Database is not ready. Run /setup first.");
  await db.set("config", liveConfig);
}
async function sendLog(guild, embed) {
  const id = liveConfig.log_channel_id;
  if (!id) return;
  const channel = await guild.channels.fetch(id).catch(() => null);
  if (channel?.isTextBased()) await channel.send({ embeds: [embed] }).catch(() => {});
}
async function createTicket(interaction, type) {
  const guild = interaction.guild;
  const ticketType = type === "support" ? "help" : type;
  const ticketDetails = {
    help: {
      channelPrefix: "help",
      title: "Help Ticket",
      description: "Please describe your server or community question."
    },
    purchase: {
      channelPrefix: "purchase",
      title: "Purchase Ticket",
      description: "Tell us whether you're asking about Bloxburg cash or an alt account. Bloxburg cash starts at 1M for $5 ($5 per 1M); alt-account pricing and availability are confirmed here."
    },
    partnership: {
      channelPrefix: "partner",
      title: "Partnership Enquiry",
      description: "Please tell us about your community and the collaboration you have in mind."
    }
  }[ticketType];
  const ownerKey = `ticket_owner_${interaction.user.id}`;
  const previousId = db?.get(ownerKey);
  if (previousId) {
    const previous = await guild.channels.fetch(previousId).catch(() => null);
    if (previous) return interaction.reply({ content: `You already have an open ticket: ${previous}`, ephemeral: true });
  }

  const channelName = `${ticketDetails.channelPrefix}-${interaction.user.username}`
    .toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 90);
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
    { id: interaction.user.id, allow: [
      PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages,
      PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.AttachFiles,
      PermissionsBitField.Flags.EmbedLinks
    ] },
    { id: client.user.id, allow: [
      PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages,
      PermissionsBitField.Flags.ReadMessageHistory, PermissionsBitField.Flags.ManageChannels
    ] }
  ];
  if (liveConfig.support_role_id) overwrites.push({
    id: liveConfig.support_role_id,
    allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory]
  });
  if (liveConfig.admin_role_id && liveConfig.admin_role_id !== liveConfig.support_role_id) overwrites.push({
    id: liveConfig.admin_role_id,
    allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory]
  });

  const options = {
    name: channelName || `${ticketDetails.channelPrefix}-ticket`,
    type: ChannelType.GuildText,
    topic: `ticket-owner:${interaction.user.id};type:${ticketType};status:open`,
    permissionOverwrites: overwrites
  };
  if (liveConfig.ticket_category_id) options.parent = liveConfig.ticket_category_id;
  const ticket = await guild.channels.create(options);
  await ticket.send({
    content: `${interaction.user}${liveConfig.support_role_id ? ` <@&${liveConfig.support_role_id}>` : ""}`,
    embeds: [baseEmbed(ticketDetails.title,
      `Hello ${interaction.user}, thanks for contacting **${brandName()}**.\n\n${ticketDetails.description}\n\nNever share passwords, login credentials or sensitive personal information.`)],
    components: [closeTicketRow()]
  });
  if (db) await db.set(ownerKey, ticket.id);
  await interaction.reply({ content: `Your private ticket has been created: ${ticket}`, ephemeral: true });
  await sendLog(guild, baseEmbed("Ticket Created", `${interaction.user} opened ${ticket} (**${ticketType}**).`));
}
function isAdmin(interaction) {
  return interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
}

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);
  const guild = await client.guilds.fetch(process.env.GUILD_ID).catch(() => null);
  if (guild) {
    try {
      const database = await ensureDatabaseChannel(guild);
      console.log(`Discord database ready: #${database.name} (${database.id})`);
    } catch (error) {
      console.error("Database not ready. Run /setup in the server:", error.message);
    }
  }
});

client.on("guildMemberAdd", async member => {
  if (liveConfig.member_role_id) {
    const role = await member.guild.roles.fetch(liveConfig.member_role_id).catch(() => null);
    if (role) await member.roles.add(role).catch(error => console.error("Auto-role failed:", error));
  }
  if (liveConfig.welcome_channel_id) {
    const channel = await member.guild.channels.fetch(liveConfig.welcome_channel_id).catch(() => null);
    if (channel?.isTextBased()) await channel.send({ embeds: [welcomeEmbed(member)] }).catch(() => {});
  }
});

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "setup") {
        await interaction.deferReply({ ephemeral: true });
        const database = await ensureDatabaseChannel(interaction.guild);
        await saveConfig();
        const results = [];
        const panelTargets = [
          ["rules", liveConfig.rules_channel_id],
          ["store", liveConfig.store_channel_id],
          ["support", liveConfig.support_panel_channel_id],
          ["partnership", liveConfig.partnership_panel_channel_id]
        ];
        for (const [type, channelId] of panelTargets) {
          if (!channelId) { results.push(`${type}: skipped (no channel configured)`); continue; }
          const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
          if (!channel?.isTextBased()) { results.push(`${type}: skipped (channel not found)`); continue; }
          await channel.send(panelPayload(type));
          results.push(`${type}: posted in #${channel.name}`);
        }
        return interaction.editReply(`Setup complete. Private database: ${database}.\n${results.join("\n")}\n\nUse /config set to change settings and /panel send to publish individual panels.`);
      }

      if (interaction.commandName === "config") {
        const sub = interaction.options.getSubcommand();
        if (sub === "show") {
          if (!db) await ensureDatabaseChannel(interaction.guild);
          const embed = baseEmbed(`${brandName()} · Configuration`, "Current saved settings. Use `/config set` to edit any value.")
            .addFields(CONFIG_KEYS.map(key => ({
              name: key,
              value: String(liveConfig[key] ?? "(blank)").slice(0, 180) || "(blank)",
              inline: true
            })));
          return interaction.reply({ embeds: [embed], ephemeral: true });
        }
        if (sub === "set") {
          if (!db) await ensureDatabaseChannel(interaction.guild);
          const key = interaction.options.getString("key", true);
          const rawValue = interaction.options.getString("value", true).trim();
          const value = rawValue.toLowerCase() === "none" ? "" : rawValue;
          if (!CONFIG_KEYS.includes(key)) return interaction.reply({ content: "Unknown setting.", ephemeral: true });
          if (key === "brand_color" && !/^#?[0-9a-fA-F]{6}$|^0x[0-9a-fA-F]{6}$/.test(value)) {
            return interaction.reply({ content: "Use a six-digit hex colour, for example `#BFC3C9`.", ephemeral: true });
          }
          liveConfig[key] = value;
          await saveConfig();
          return interaction.reply({ content: `Saved \`${key}\`. The change is stored in the private Discord database.`, ephemeral: true });
        }
      }

      if (interaction.commandName === "panel") {
        const type = interaction.options.getString("type", true);
        const channel = interaction.options.getChannel("channel", true);
        await channel.send(panelPayload(type));
        return interaction.reply({ content: `Published the **${type}** panel in ${channel}.`, ephemeral: true });
      }

      if (interaction.commandName === "announce") {
        const message = interaction.options.getString("message", true);
        const channel = interaction.options.getChannel("channel") || interaction.channel;
        await channel.send({ embeds: [baseEmbed("Announcement", message)] });
        return interaction.reply({ content: `Announcement posted in ${channel}.`, ephemeral: true });
      }

      if (interaction.commandName === "serverinfo") {
        const guild = interaction.guild;
        const embed = baseEmbed(guild.name,
          `**Members:** ${guild.memberCount}\n**Created:** <t:${Math.floor(guild.createdTimestamp / 1000)}:D>\n**Owner:** <@${guild.ownerId}>`)
          .setThumbnail(guild.iconURL({ size: 256 }));
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId === "guidelines_ack") {
        return interaction.reply({ content: "Thanks for confirming you've read the community guidelines. Welcome.", ephemeral: true });
      }
      if (interaction.customId === "ticket_close") {
        const channel = interaction.channel;
        const topic = channel?.topic || "";
        const ownerId = topic.match(/ticket-owner:(\d+)/)?.[1];
        const staff = interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) ||
          (liveConfig.support_role_id && interaction.member.roles?.cache?.has(liveConfig.support_role_id)) ||
          (liveConfig.admin_role_id && interaction.member.roles?.cache?.has(liveConfig.admin_role_id));
        if (ownerId !== interaction.user.id && !staff) {
          return interaction.reply({ content: "Only the ticket creator or staff can close this ticket.", ephemeral: true });
        }
        if (topic.includes("status:closed")) return interaction.reply({ content: "This ticket is already closed.", ephemeral: true });
        if (ownerId) {
          await channel.permissionOverwrites.edit(ownerId, { SendMessages: false }).catch(() => {});
          if (db) await db.set(`ticket_owner_${ownerId}`, null);
        }
        await channel.setTopic(topic.replace("status:open", "status:closed")).catch(() => {});
        await channel.setName(`closed-${channel.name}`.slice(0, 100)).catch(() => {});
        await interaction.reply({ embeds: [baseEmbed("Ticket Closed", `This ticket was closed by ${interaction.user}. Staff can delete it when no longer needed.`)] });
        await sendLog(interaction.guild, baseEmbed("Ticket Closed", `${interaction.user} closed ${channel}.`));
      }
    }

    if (interaction.isStringSelectMenu() && interaction.customId === "ticket_create") {
      const selected = interaction.values[0];
      if (!["help", "purchase", "partnership", "support"].includes(selected)) {
        return interaction.reply({ content: "That ticket type is not available.", ephemeral: true });
      }
      return createTicket(interaction, selected);
    }
  } catch (error) {
    console.error("Interaction error:", error);
    const response = { content: "Something went wrong. Please try again or contact a moderator.", ephemeral: true };
    if (interaction.deferred || interaction.replied) await interaction.followUp(response).catch(() => {});
    else await interaction.reply(response).catch(() => {});
  }
});

client.on("error", error => console.error("Discord client error:", error));
process.on("unhandledRejection", error => console.error("Unhandled rejection:", error));

async function start() {
  // Replace the guild command set on every process start. Guild commands update
  // immediately and this keeps the deployed commands in sync with this source.
  const rest = new REST({ version: "10" }).setToken(process.env.BOT_TOKEN);
  const route = Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID);
  console.log("Registering Discord slash commands...");
  await rest.put(route, { body: commands });
  console.log(`Successfully registered ${commands.length} guild slash commands.`);
  await client.login(process.env.BOT_TOKEN);
}

start().catch(error => {
  console.error("Bot startup failed:", error);
  process.exit(1);
});
