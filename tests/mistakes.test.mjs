// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { errorPrompt, errorText, gist, trouble, withError } from "../mod/mistakes.js";

test("the newest error comes first, and the same one again only counts up", () => {
  let list = withError([], { title: "Couldn't push", text: "rejected", path: "/a", branch: "a" }, 1);
  list = withError(list, { title: "Couldn't merge", text: new Error("x").message }, 2);
  list = withError(list, { title: "Couldn't push", text: "rejected", path: "/a", branch: "a" }, 3);
  assert.deepEqual(
    list.map(e => [e.id, e.title, e.times, e.at]),
    [
      [1, "Couldn't push", 2, 3],
      [2, "Couldn't merge", 1, 2],
    ],
  );
  assert.equal(withError(list, { title: "Couldn't push", text: "rejected", path: "/b" }, 4).length, 3); // another worktree's
});
test("the list stays short, and every error in it has its own id", () => {
  let list = [];
  for (let i = 0; i < 70; i++) list = withError(list, { title: `e${i}`, text: "x".repeat(9000) }, i);
  assert.equal(list.length, 50);
  assert.equal(new Set(list.map(e => e.id)).size, 50);
  assert.equal(list[0].title, "e69");
  assert.equal(list[0].text.length, 4000);
});
test("a password in an address is left out", () => {
  const [e] = withError([], { title: "Couldn't push", text: "fatal: unable to access 'https://me:s3cret@example.com/x.git'" }, 1);
  assert.equal(e.text, "fatal: unable to access 'https://example.com/x.git'");
});
test("an error as text and as a message, its output quoted line by line", () => {
  const e = { title: "Couldn't push", text: "one\ntwo", branch: "fix" };
  assert.equal(errorText(e), "Couldn't push (fix)\none\ntwo");
  assert.ok(errorPrompt(e).endsWith("Couldn't push:\n\n> one\n> two"));
  assert.ok(errorPrompt({ title: "x", text: "" }).endsWith("> (it gave no reason)"));
});
test("the line that says why is picked out of a program's output", () => {
  assert.equal(gist("To https://example.com/x.git\n ! [rejected]   a -> a (fetch first)\nerror: failed to push some refs"), "[rejected] a -> a (fetch first)");
  assert.equal(gist("hint: x\nfatal: not a git repository"), "not a git repository");
  assert.equal(gist("\nThe folder is in use\nmore"), "The folder is in use");
  assert.equal(gist(""), "");
});
test("errors that you can do something about are said in plain words, with what helps", () => {
  const kind = text => trouble(text)?.fix;
  assert.equal(kind("ssh: connect to host github.com port 22: Network is unreachable\nfatal: Could not read from remote repository."), "again");
  assert.equal(kind("error connecting to api.github.com\ncheck your internet connection"), "again");
  assert.equal(kind("To get started with GitHub CLI, please run:  gh auth login"), "sign-in");
  assert.equal(kind("fatal: could not read Username for 'https://github.com': terminal prompts disabled"), "sign-in");
  assert.equal(kind("remote: Permission to moon/zoo.git denied to someone."), null);
  assert.match(trouble("git@github.com: Permission denied (publickey).").words, /SSH key/);
  assert.equal(trouble("Commit or stash your changes first (2 files)"), null);
  assert.equal(trouble(null), null);
});
test("what your own hooks and apps say isn't taken for the code host's trouble", () => {
  for (const text of [
    'psql: error: connection to server at "127.0.0.1", port 5432 failed: Connection refused',
    "dial tcp 127.0.0.1:2375: connect: connection refused",
    "Error: connect ECONNREFUSED 127.0.0.1:6379\nhusky - pre-commit hook exited with code 1",
    "open /etc/x: permission denied",
  ]) {
    assert.equal(trouble(text), null, text);
    assert.doesNotMatch(gist(text), /online|account/);
  }
});
test("each sign-in goes to the place it is about, and a limit is no lack of rights", () => {
  const said = text => trouble(text);
  assert.match(said("gh: API rate limit exceeded for user ID 1. (HTTP 403)").words, /too often/);
  assert.equal(said("gh: Resource protected by organization SAML enforcement. (HTTP 403)").fix, "sign-in");
  assert.match(said("gh: Must have admin rights (HTTP 403)").words, /isn't allowed/);
  assert.equal(said("fatal: Authentication failed for 'https://github.com/moon/zoo.git/'").fix, "sign-in");
  for (const url of ["https://dev.azure.com/acme/shop/_git/shop/", "https://acme@dev.azure.com/acme/shop"]) {
    const azure = said(`fatal: Authentication failed for '${url}'`);
    assert.doesNotMatch(azure.words, /GitHub/);
    assert.equal(azure.fix, null);
  }
});
