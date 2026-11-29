/**
 * What someone typed to Virm: a question (answered by Ask Virm, counted as a question) or a theme ("date night",
 * "quiet luxury": the outfit search, counted as a Style it search). The same rule wherever they type it (Studio's
 * Ask Virm line or the ✦ chat), so a request never costs differently depending on where it was asked.
 * Questions end in "?", start like one, talk about their own things, or follow up on what was shown.
 */
export function isQuestion(text: string): boolean {
  const t = text.trim();
  return (
    /\?\s*$/.test(t) ||
    /^(what|how|is|are|does|do|can|could|should|would|which|why|when|where|will|help|tell|any|i |i'm|im |please)/i.test(t) ||
    /\b(my|me|i|mine)\b/i.test(t) ||
    /goes with|go with|wear with|match/i.test(t) ||
    // Follow-ups on looks already shown ("make it warmer", "the second one but dressier").
    /\b(it|this|that|these|those|first|second|third|instead|else|another|again|swap|change|make|warmer|cooler|dressier|more|less)\b/i.test(t)
  );
}
