# 7evnStore Discord Bot
## Automatic slash-command deployment

Every time the service starts, it replaces the configured **guild** slash-command set with the commands in `src/index.js` before logging the bot in. Guild commands normally become available immediately. If Discord rejects registration (for example, because an environment variable is wrong or a command definition is invalid), startup exits with an error so the deployment logs show the problem instead of silently running with stale commands.


A branded Discord community, onboarding, moderation and support bot built with Node.js, discord.js v14 and Express for Render Web Services.

## Features

- Clean, neutral embeds with no color accents
- Welcome message and automatic member role
- Guidelines panel with acknowledgement button
- Store information panel with Bloxburg cash pricing and alt-account enquiry guidance
- Help and purchase panels plus partnership enquiries with dropdown ticket creation
- Private help, purchase and partnership ticket channels
- Ticket close button and staff event logging
- Persistent configuration and ticket-owner records stored in a private Discord channel
- `/setup`, `/config show`, `/config set`, `/panel send`, `/announce` and `/serverinfo`
- Express health endpoint at `/health`

## Scope and safety

The bot publishes store information and opens private tickets; it does not collect payments or automate delivery. Never share passwords, account credentials, payment details or other sensitive information in Discord messages. Follow Discord and Roblox rules.

Bloxburg cash is listed at **$5 per 1M**, with a **1M minimum** (1M: $5, 2M: $10, 5M: $25, 10M: $50). Alt-account pricing and availability are confirmed in a Purchase ticket.

## 1. Create the Discord application

1. Open https://discord.com/developers/applications
2. Create an application named `7evnStore`.
3. Open **Bot** and create/reset the bot token. Keep it private.
4. Enable **Server Members Intent** under Privileged Gateway Intents.
5. Copy the bot token.
6. Copy the **Application ID** from General Information. This is `CLIENT_ID`.

Invite the bot using OAuth2 URL Generator:
- Scopes: `bot`, `applications.commands`
- Permissions: `View Channels`, `Send Messages`, `Embed Links`, `Read Message History`, `Manage Channels`, `Manage Roles`, `Manage Messages`
- Put the bot role above the Member role it needs to assign.
- Do not grant Administrator unless you have a specific reason.

## 2. Prepare the Discord server

Enable **User Settings → Advanced → Developer Mode** to copy IDs.

Create these channels:
- `welcome`
- `guidelines`
- `store-information`
- `support` (panel channel)
- `partnerships` (panel channel)
- `staff-logs` (optional)

Create these roles:
- `Member`
- `Support Team` (optional)
- `Administrator` (optional)

Create a private ticket category (optional). Give the bot permission to manage channels and view/send messages.

### Private Discord database

The bot uses a private text channel named `#bot-database` as a simple persistent key/value store. It saves bot configuration and operational metadata such as the user-to-open-ticket mapping. It does not need MongoDB, Supabase or another database provider.

- On first `/setup`, the bot creates `#bot-database` if it cannot find it.
- The bot denies `View Channel` to `@everyone` and grants access to itself.
- Server administrators can still access it because Discord Administrator permission bypasses channel overwrites.
- Do not give ordinary members or non-admin staff access to this channel.
- Do not rename or delete the channel after setup.
- The database is ordinary Discord message storage, not an encrypted or high-availability database. Keep records small and never put secrets or sensitive personal information in it.
- If you already created a private database channel, set `DATABASE_CHANNEL_ID` in Render and the bot will use it.

## 3. Deploy to Render

1. Upload the ZIP contents to a GitHub repository.
2. In Render, choose **New → Web Service** and connect the repository.
3. Runtime: **Node**.
4. Build command: `npm install`
5. Start command: `npm start`
6. Choose an always-on instance. A Discord bot needs a continuously running process.
7. Add the environment variables below in Render's **Environment** tab.
8. Deploy and check logs for `Logged in as ...` and `Guild slash commands registered.`

Render health check path: `/health`.

## 4. Environment variables

Required:

| Variable | Value |
|---|---|
| `BOT_TOKEN` | Bot token from the Developer Portal |
| `CLIENT_ID` | Discord application ID |
| `GUILD_ID` | Your Discord server ID |

Optional bootstrap settings:

| Variable | Value |
|---|---|
| `PORT` | Render supplies this automatically; otherwise `10000` |
| `DATABASE_CHANNEL_ID` | Existing private database channel ID. Leave blank to let `/setup` create/find `#bot-database`. |
| `WELCOME_CHANNEL_ID` | Welcome channel ID |
| `RULES_CHANNEL_ID` | Guidelines channel ID |
| `STORE_CHANNEL_ID` | Store information channel ID |
| `SUPPORT_PANEL_CHANNEL_ID` | Support panel channel ID |
| `PARTNERSHIP_PANEL_CHANNEL_ID` | Partnership panel channel ID |
| `LOG_CHANNEL_ID` | Private staff logs channel ID |
| `MEMBER_ROLE_ID` | Member role assigned on join |
| `SUPPORT_ROLE_ID` | Support Team role ID |
| `ADMIN_ROLE_ID` | Administrator role ID |
| `TICKET_CATEGORY_ID` | Private ticket category ID |
| `BRAND_NAME` | `7evnStore` |
| `BRAND_TAGLINE` | `ELEVATE YOUR EXPERIENCE` |
| `BRAND_COLOR` | `0xBFC3C9` (legacy setting; embeds no longer use color accents) |

The environment variables are initial/default values. After the first database setup, `/config set` saves changes in Discord and those saved settings take precedence on later restarts.

## 5. First-time setup

1. Deploy the service and wait for it to come online.
2. Run `/setup` in your Discord server as an Administrator.
3. The bot creates or secures `#bot-database`, stores its initial configuration, and posts panels for any channels configured through environment variables.
4. Use `/config set` to configure or change channel IDs, role IDs, embed text, brand name, tagline and colour.
5. Use `/panel send` to publish or refresh an individual panel.

Running `/setup` again will post duplicate panels in the configured channels, so use `/panel send` when you only need to refresh one panel.

## 6. Configuration commands

### `/config show`

Displays the current persistent settings privately to the administrator.

### `/config set`

Choose a key and provide a value. Available keys:

**Brand**
- `brand_name`
- `tagline`
- `brand_color` — legacy setting retained for saved configurations; embeds omit color accents

**Welcome**
- `welcome_title`
- `welcome_message`
- `welcome_channel_id`

**Guidelines**
- `rules_title`
- `rules_message`
- `rules_channel_id`

**Store information**
- `store_title`
- `store_message`
- `store_channel_id`

**Support**
- `support_title`
- `support_message`
- `support_panel_channel_id`

**Partnerships**
- `partnership_title`
- `partnership_message`
- `partnership_panel_channel_id`

**Roles, tickets and logs**
- `member_role_id`
- `support_role_id`
- `admin_role_id`
- `ticket_category_id`
- `log_channel_id`

For channel and role settings, paste the corresponding Discord ID as the value. To clear an optional setting, set its value to `none`.

### `/panel send`

Choose a panel and destination channel:
- Guidelines
- Store information
- Help and Purchase tickets
- Partnership enquiries

The support panel offers Help and Purchase ticket choices. The partnership panel offers the Partnership choice.

### `/announce`

Publishes a branded announcement to the selected channel (or the current channel if none is selected).

### `/serverinfo`

Displays basic server information.

## 7. Troubleshooting

- **Bot is offline:** check `BOT_TOKEN` and Render logs.
- **Commands missing:** check `CLIENT_ID`, `GUILD_ID`, and that the bot was invited with `applications.commands`.
- **Database channel not created:** make sure the bot has `Manage Channels`, `View Channels`, `Send Messages` and `Read Message History`, then run `/setup`.
- **Database cannot be read:** do not delete or rename `#bot-database`; verify the bot can read its message history.
- **Auto-role fails:** enable Server Members Intent, give the bot Manage Roles, and move its role above the Member role.
- **Tickets fail:** give the bot Manage Channels, View Channels and Send Messages. Confirm the ticket category ID and support/admin role IDs are correct.
- **Panel not posted:** confirm the target channel ID and bot permissions, then use `/panel send`.

## Security

Never share your bot token or commit `.env` to GitHub. If exposed, reset the token in the Developer Portal immediately. Keep the database channel private. Do not store credentials, payment information, passwords or sensitive personal data in it.

