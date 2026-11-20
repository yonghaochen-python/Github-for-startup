/**
 * What Ask Virm can see of the page right now: the closet pieces worn in Studio (Studio tells it as the outfit
 * changes), and a way back to Studio to wear a piece it suggests.
 */
let outfit: string[] = [];
export const WEAR_EVENT = "virm:wear-piece";

export const setAskOutfit = (ids: string[]) => {
  outfit = ids.filter((id) => !id.startsWith("shop-"));
};
export const askOutfit = () => outfit;
