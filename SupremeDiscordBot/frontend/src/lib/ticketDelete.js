// frontend/src/lib/ticketDelete.js
// RB3 (финално ревю на 3.17.0): след триене на затворен тикет бекендът казва дали ботът е
// изтрил и канала в Discord. `false` — опитал е и не е успял (липсващо право); `null` —
// тикетът няма канал. Предупреждение само при изричното `false`.
export function channelLeftWarning(data) {
  return data?.channelDeleted === false ? "tickets.delete.channelLeft" : null;
}
