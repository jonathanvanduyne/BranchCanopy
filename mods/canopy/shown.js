// Which skills the list shows. What you hide is told apart by what runs it, so it is hidden in every repository. Without imports, so that Node can test it.

/** Splits skills into {shown, hidden}. `skills`: the `say` of single hidden ones, `groups`: the `origin` of whole hidden groups. A new skill shows, unless its
 * group is hidden. */
export function sorted(all, skills = [], groups = []) {
  const off = s => groups.includes(s.origin) || skills.includes(s.say);
  return { shown: all.filter(s => !off(s)), hidden: all.filter(off) };
}

/** A list with something put in, or taken out when it is there. */
export const flip = (list, id) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
