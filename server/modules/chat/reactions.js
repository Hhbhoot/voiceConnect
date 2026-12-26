// How reactions are stored with a message, by the id of the user:
//
// { emoji, at }          null as emoji: taken back
// hidden: true           the other person had blocked the user, and does not see it
// shown: { emoji, at }   what the other person sees instead, if anything
//
// `at` lets the app tell which news is the latest, as it can arrive late.

const toShown = ({ emoji, at, hidden, shown }) =>
  hidden ? shown : { emoji, at };

// The new value to store, or undefined if nothing changes
export const changeReaction = (previous, emoji, isHidden) => {
  const becomesVisible = previous?.hidden && !isHidden;
  if ((previous?.emoji ?? null) === emoji && !becomesVisible) return undefined;

  const at = Math.max(Date.now(), (previous?.at ?? 0) + 1);
  if (!isHidden) return { emoji, at };
  const shown = previous && toShown(previous);
  return { emoji, at, hidden: true, ...(shown && { shown }) };
};

// As this user may see them. Includes those that were taken back.
export const visibleReactions = ({ reactions, isDeleted }, userId) => {
  if (!reactions || isDeleted) return undefined;
  return Object.entries(reactions).flatMap(([id, reaction]) => {
    const { emoji, at } = (id === userId ? reaction : toShown(reaction)) ?? {};
    return at ? [{ userId: id, emoji, at }] : [];
  });
};
