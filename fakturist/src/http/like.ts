/**
 * Търсеният текст буквално: Prisma не екранира знаците на LIKE и „_“ би намерило всичко, а „100%“ — всяко
 * „100…“. Екраниращият знак по подразбиране в PostgreSQL е обратната наклонена черта.
 */
export function likeText(query: string): string {
  return query.replace(/[\\%_]/g, '\\$&');
}
