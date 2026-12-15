import { equippedIn, PROFILE_SCOPE, type Cosmetic, type CosmeticScope, type CosmeticType } from "@aso/shared";
import { useCosmeticsStore, useMatchStore } from "../../lib/store";

/**
 * The cosmetic the player has equipped in a slot (felt / card back / board…
 * or a PROFILE slot), or undefined. Reads the equipped-id list published into
 * the store after sign-in and on each equip.
 */
export function useEquippedCosmetic(
  game: CosmeticScope | null | undefined,
  type: CosmeticType,
): Cosmetic | undefined {
  const equipped = useCosmeticsStore((s) => s.equipped);
  if (!game) return undefined;
  return equippedIn(equipped, game, type);
}

/** Своята рамка на аватара (id), ако е сложена. */
export function useOwnFrame(): string | undefined {
  return useEquippedCosmetic(PROFILE_SCOPE, "FRAME")?.id;
}

/**
 * Рамката на играч на масата: своята — от сложеното; на другите — от
 * `players` на мача (сървърът я праща при сядане). По име, защото местата
 * на масата се рисуват по име; при две еднакви имена рамка не се показва.
 */
export function useSeatFrame(name: string, self: boolean): string | undefined {
  const own = useOwnFrame();
  const players = useMatchStore((s) => s.players);
  if (self) return own;
  const same = players.filter((p) => p.displayName === name);
  return same.length === 1 ? same[0]!.frame : undefined;
}
