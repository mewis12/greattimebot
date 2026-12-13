'use strict';

const { SlashCommandBuilder } = require('discord.js');
const db = require('../../../shared/db');
const achievements = require('../../services/achievements');

module.exports = {
  cooldownSec: 5,
  data: new SlashCommandBuilder()
    .setName('achievements')
    .setDescription('Показать достижения и прогресс значков')
    .addUserOption((o) => o.setName('user').setDescription('Чьи достижения показать')),

  async execute(interaction) {
    const user = interaction.options.getUser('user') || interaction.user;
    const settings = await db.getSettings(interaction.guild.id);
    db.setXpFormula(settings.xp.levelBaseXp, settings.xp.levelExponent);
    const row = await db.getXpRank(interaction.guild.id, user.id);
    const profile = await achievements.getProfile(interaction.guild.id, user.id, {
      settings,
      xp: row.xp,
      level: db.xpToLevel(Number(row.xp || 0))
    });
    await interaction.reply({ embeds: [achievements.buildAchievementsEmbed(user, profile)], allowedMentions: { parse: [] } });
  }
};

