// =====================================================
// POINTS WAR - Discord Game Bot (Single File)
// Buttons + Select Menus + DM Gameplay
// =====================================================

const {
  Client,
  GatewayIntentBits,
  Partials,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder,
  REST,
  Routes,
  SlashCommandBuilder
} = require("discord.js");

// ================= CONFIG =================
const TOKEN = "process.env.TOKEN";
const CLIENT_ID = "1458782931815501878";

const ROUND_DURATION_MIN = 30;
const TEAM_POINTS = 10000;
const TURN_INTERVAL_MS = 60 * 1000;

// ================= STATE =================
let gameActive = false;
let players = {}; // userId -> { team, points, alive }
let teams = { red: [], blue: [] };
let currentChosen = null;
let roundStart = null;
let turnTimer = null;

// ================= CLIENT =================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.DirectMessages
  ],
  partials: [Partials.Channel]
});

// ================= COMMAND =================
const commands = [
  new SlashCommandBuilder().setName("start").setDescription("Start Points War game"),
  new SlashCommandBuilder().setName("join").setDescription("Join the game")
].map(c => c.toJSON());

const rest = new REST({ version: "10" }).setToken(TOKEN);
(async () => {
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
})();

// ================= READY =================
client.once("ready", () => {
  console.log(`🤖 Ready as ${client.user.tag}`);
});

// ================= GAME LOGIC =================
function pickRandomPlayer() {
  const alive = Object.entries(players).filter(p => p[1].alive);
  if (!alive.length) return null;
  return alive[Math.floor(Math.random() * alive.length)][0];
}

function teamTotal(team) {
  return teams[team].reduce((s, id) => s + (players[id]?.points || 0), 0);
}

function remainingMinutes() {
  const passed = Math.floor((Date.now() - roundStart) / 60000);
  return Math.max(0, ROUND_DURATION_MIN - passed);
}

// ================= INTERACTIONS =================
client.on("interactionCreate", async interaction => {

  // ---------- SLASH ----------
  if (interaction.isChatInputCommand()) {

    if (interaction.commandName === "start") {
      if (gameActive) return interaction.reply({ content: "❌ Game already running", ephemeral: true });

      gameActive = true;
      players = {};
      teams = { red: [], blue: [] };
      roundStart = Date.now();

      interaction.reply("🎮 **POINTS WAR STARTED**\nUse `/join`");

      turnTimer = setInterval(async () => {
        if (!gameActive) return;

        currentChosen = pickRandomPlayer();
        if (!currentChosen) return;

        const user = await client.users.fetch(currentChosen);

        interaction.channel.send(
          `🎯 **تم اختيار اللاعب: ${user.username}**\n` +
          `⏱️ الوقت المتبقي: **${remainingMinutes()} دقيقة**\n` +
          `🔵 الأزرق: **${teamTotal("blue")}**\n` +
          `🔴 الأحمر: **${teamTotal("red")}**`
        );

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId("attack").setLabel("⚔️ هجوم").setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId("give").setLabel("🔁 نقل نقاط").setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId("skip").setLabel("⏭️ تخطي").setStyle(ButtonStyle.Secondary)
        );

        user.send({
          embeds: [new EmbedBuilder()
            .setTitle("🎯 تم اختيارك")
            .setDescription("لديك **60 ثانية** لاتخاذ قرارك")
          ],
          components: [row]
        });

        setTimeout(() => {
          if (currentChosen === user.id) currentChosen = null;
        }, TURN_INTERVAL_MS);

      }, TURN_INTERVAL_MS);

      return;
    }

    if (interaction.commandName === "join") {
      if (!gameActive) return interaction.reply({ content: "❌ No game running", ephemeral: true });
      if (players[interaction.user.id]) return interaction.reply({ content: "⚠️ Already joined", ephemeral: true });

      const team = teams.red.length <= teams.blue.length ? "red" : "blue";
      teams[team].push(interaction.user.id);

      players[interaction.user.id] = {
        team,
        alive: true,
        points: Math.floor(TEAM_POINTS / teams[team].length)
      };

      interaction.reply(`✅ Joined **${team.toUpperCase()}** team`);
    }
  }

  // ---------- BUTTONS ----------
  if (interaction.isButton()) {
    if (interaction.user.id !== currentChosen)
      return interaction.reply({ content: "❌ ليس دورك", ephemeral: true });

    if (interaction.customId === "skip") {
      currentChosen = null;
      return interaction.reply({ content: "⏭️ تم التخطي", ephemeral: true });
    }

    if (interaction.customId === "attack") {
      const enemies = Object.entries(players)
        .filter(p => p[1].team !== players[interaction.user.id].team && p[1].alive)
        .map(([id]) => ({
          label: client.users.cache.get(id)?.username || "Player",
          value: id
        }));

      const menu = new StringSelectMenuBuilder()
        .setCustomId("attack_target")
        .setPlaceholder("اختر لاعبًا للهجوم")
        .addOptions(enemies);

      return interaction.reply({
        components: [new ActionRowBuilder().addComponents(menu)],
        ephemeral: true
      });
    }

    if (interaction.customId === "give") {
      const mates = Object.entries(players)
        .filter(p => p[1].team === players[interaction.user.id].team && p[0] !== interaction.user.id)
        .map(([id, p]) => ({
          label: `${client.users.cache.get(id)?.username} — ${p.points} نقطة`,
          value: id
        }));

      const menu = new StringSelectMenuBuilder()
        .setCustomId("give_target")
        .setPlaceholder("اختر لاعبًا من فريقك")
        .addOptions(mates);

      return interaction.reply({
        components: [new ActionRowBuilder().addComponents(menu)],
        ephemeral: true
      });
    }
  }

  // ---------- SELECT ----------
  if (interaction.isStringSelectMenu()) {

    if (interaction.customId === "attack_target") {
      const targetId = interaction.values[0];
      const attacker = players[interaction.user.id];
      const defender = players[targetId];

      let winner;
      if (attacker.points > defender.points) {
        attacker.points += 500;
        defender.points -= 500;
        winner = interaction.user.username;
      } else if (attacker.points < defender.points) {
        attacker.points -= 500;
        defender.points += 500;
        winner = (await client.users.fetch(targetId)).username;
      } else {
        winner = "تعادل";
      }

      interaction.channel.send(
        `⚔️ **${interaction.user.username}** هاجم **${(await client.users.fetch(targetId)).username}**\n` +
        `🏆 الفائز: **${winner}**`
      );

      interaction.reply({ content: "✅ تم تنفيذ الهجوم", ephemeral: true });
      currentChosen = null;
    }
  }
});

// ================= LOGIN =================
client.login(TOKEN);
