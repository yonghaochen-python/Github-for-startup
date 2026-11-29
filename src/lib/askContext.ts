/**
 * What Ask Virm can see of the page right now: the closet pieces worn in Studio (Studio tells it as the outfit
 * changes), and a way back to Studio to wear a piece it suggests.
 */
let outfit: string[] = [];
export const WEAR_EVENT = "virm:wear-piece";
/** A whole look (closet piece ids) put on the mirror, without trying it on (free). */
export const WEAR_LOOK_EVENT = "virm:wear-look";

export const setAskOutfit = (ids: string[]) => {
  outfit = ids.filter((id) => !id.startsWith("shop-"));
};
export const askOutfit = () => outfit;

/** What's in the mirror now: a try-on picture of a saved look (by its outfit), or just their own photo. */
export type AskMirror = { outfitId: string } | { photo: true } | null;
let mirror: AskMirror = null;
export const setAskMirror = (m: AskMirror) => {
  mirror = m;
};
export const askMirror = () => mirror;
