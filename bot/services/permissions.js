'use strict';

const { PermissionFlagsBits } = require('discord.js');

function isOwner(member) {
  return !!(member && member.guild && member.id === member.guild.ownerId);
}

function has(member, permission) {
  return !!(member && member.permissions && member.permissions.has(permission));
}

/** Не позволяет модератору управлять равной/вышестоящей ролью или участником. */
function canManageRole(actor, role, botMember) {
  if (!actor || !role || role.managed || role.id === actor.guild?.id) return false;
  if (!has(actor, PermissionFlagsBits.ManageRoles) && !isOwner(actor)) return false;
  if (!isOwner(actor) && role.position >= actor.roles.highest.position) return false;
  if (botMember && role.position >= botMember.roles.highest.position) return false;
  return true;
}

function canManageMember(actor, target) {
  if (!actor || !target) return false;
  if (target.id === actor.id) return true;
  if (target.id === actor.guild?.ownerId) return false;
  if (isOwner(actor)) return true;
  return actor.roles.highest.position > target.roles.highest.position;
}

function canModerateTarget(actor, target) {
  return canManageMember(actor, target) && target.id !== actor.guild?.ownerId;
}

module.exports = { isOwner, has, canManageRole, canManageMember, canModerateTarget };
