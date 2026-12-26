// bot/src/utils/refusePrivately.js
import { MessageFlags } from "discord.js";

/**
 * Отказ след публичен deferReply(): публичният отговор се маха и причината е само за човека.
 * Докато той чака, първият followUp го редактира и причината става видима за всички. Затова не стане ли
 * изтриването, там остава ❌, а не стане ли и това — причината не се праща.
 */
export async function refusePrivately(interaction, payload) {
  const cleared = await interaction.deleteReply().catch(() => interaction.editReply({ content: "❌" })).then(() => true, () => false);
  if (cleared) await interaction.followUp({ ...payload, flags: MessageFlags.Ephemeral });
}
