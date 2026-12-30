// Words that change with a number. Without imports, so that Node can test it.

/** "1 file", "2 files". `more`: how it is written for more than one, when that isn't with an s: `many(2, "branch", "branches")`. */
export const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
