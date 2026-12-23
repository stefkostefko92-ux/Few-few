// bot/src/utils/liveComponents.js
// Компоненти, които чака КОЛЕКТОР, а не веригата в interactionCreate (3.19.0, Д3).
//
// Общият обработчик на interactionCreate е закачен преди колекторите и не разпознава техните
// customId-та. Резервният му клон отговаряше „бутонът вече не работи“ — и понеже Discord приема
// само един първи отговор, печелеше който стигне пръв: изборът в менюто на формата се губеше.
//
// Затова: който пуска колектор, обявява customId-тата си ПРЕДИ да прати съобщението и ги отписва,
// щом колекторът свърши. `claim` пази и случая, в който колекторът вече е взел взаимодействието и
// се е отписал, преди резервният клон да стигне до проверката.
const live = new Map(); // customId → брой живи колектори
const claimed = new WeakSet();

/** @returns {() => void} отписване; повторно извикване не прави нищо */
export function trackComponents(customIds) {
  for (const id of customIds) live.set(id, (live.get(id) || 0) + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const id of customIds) {
      const left = live.get(id) - 1;
      if (left > 0) live.set(id, left);
      else live.delete(id);
    }
  };
}

export const claim = (interaction) => { claimed.add(interaction); };

/** true = колектор е взел взаимодействието или го чака → общият обработчик мълчи. */
export const handledByCollector = (interaction) => claimed.has(interaction) || live.has(interaction.customId);

/** Компонент, който само колектор обслужва: без жив колектор менюто е изтекло, не „панелът е махнат“. */
export const isCollectorComponent = (customId) => /^(form_select|privacy):/.test(String(customId || ""));
