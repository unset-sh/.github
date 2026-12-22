import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PROFILE_END, PROFILE_START, STATUSES, renderMap, renderProfileSection, repoKey, spliceProfile, validate } from "./map.mjs";

const G = [{ id: "g", title: "Group", blurb: "Blurb." }];
const real = JSON.parse(await readFile(new URL("../repos.json", import.meta.url), "utf8"));

function repo(overrides = {}) {
  return {
    name: "brand",
    status: "active",
    description: "d",
    summary: "s.",
    group: "g",
    licence: { spdx: null, current: "None yet", followsRule: false },
    owns: [],
    notHere: [],
    uses: [],
    ...overrides,
  };
}

test("repos.json is valid", () => {
  assert.deepEqual(validate(real), []);
});

test("profile icons are bundled assets and arbitrary paths are refused", async () => {
  for (const name of new Set(real.repos.map((r) => r.icon).filter((name) => name && name !== "unset-mark"))) {
    assert.match(await readFile(new URL(`../profile/icons/${name}.svg`, import.meta.url), "utf8"), /<svg /);
  }
  assert.match(validate({ org: "o", licenceRule: "AGPL", groups: G, repos: [repo({ icon: "../outside" })] }).join(), /bundled profile icon/);
  const section = renderProfileSection({ org: "o", groups: G, repos: [repo({ icon: "palette" })] });
  assert.ok(section.includes('<img src="./icons/palette.svg" width="24" height="24" alt="">'));
});

test("a repository listed twice is refused", () => {
  assert.match(validate({ org: "o", licenceRule: "AGPL", groups: G, repos: [repo(), repo()] }).join(), /listed twice/);
});

test("an unknown status is refused", () => {
  assert.match(validate({ org: "o", licenceRule: "AGPL", groups: G, repos: [repo({ status: "live" })] }).join(), /status must be one of/);
});

test("an outside repository may share a name with an organisation one, and is referred to as owner/name", () => {
  const app = repo({ name: "unset", owner: "someone", description: undefined });
  const mono = repo({ name: "unset", status: "pending", description: undefined });
  const user = repo({ name: "user", uses: [{ repo: "someone/unset", how: "x" }, { repo: "unset", how: "y" }],
    notHere: [{ what: "Old", where: "someone/unset (app)" }] });
  const map = { org: "o", licenceRule: "AGPL", groups: G, repos: [app, mono, user] };
  assert.deepEqual(validate(map), []);
  const text = renderMap(map);
  assert.ok(text.includes('<a name="repo-someone-unset"></a>'));
  assert.ok(text.includes('<a name="repo-unset"></a>'));
  assert.equal(text.split('<a name="unset"></a>').length - 1, 1, "only the organisation repository keeps the bare fragment");
  assert.ok(text.includes("r_someone_unset --> r_user"));
  assert.ok(text.includes("r_unset --> r_user"));
  assert.ok(text.includes("- Old: [`someone/unset`](https://github.com/someone/unset) (app)"));
  assert.match(validate({ ...map, repos: [app, app] }).join(), /"someone\/unset": listed twice/);
  assert.match(validate({ ...map, repos: [repo({ uses: [{ repo: "unset", how: "x" }] }), app] }).join(), /unknown repo "unset"/);
  assert.match(validate({ ...map, repos: [repo({ owner: "o" })] }).join(), /owner must name another account/);
});

test("a use of a repository not in the map is refused", () => {
  assert.match(validate({ org: "o", licenceRule: "AGPL", groups: G, repos: [repo({ uses: [{ repo: "ghost", how: "x" }] })] }).join(), /unknown repo "ghost"/);
});

test("an existing organisation repository needs its GitHub description", () => {
  assert.match(validate({ org: "o", licenceRule: "AGPL", groups: G, repos: [repo({ description: undefined })] }).join(), /needs description/);
  assert.deepEqual(validate({ org: "o", licenceRule: "AGPL", groups: G, repos: [repo({ description: undefined, status: "planned" })] }), []);
  assert.deepEqual(validate({ org: "o", licenceRule: "AGPL", groups: G, repos: [repo({ description: undefined, owner: "someone" })] }), []);
});

test("the map preserves every repository's details behind visible anchors", () => {
  const text = renderMap(real);
  for (const r of real.repos) {
    const id = repoKey(real, r).toLowerCase().replace("/", "-");
    const anchor = `<a name="repo-${id}"></a>\n<details>`;
    assert.ok(text.includes(anchor), r.name);
    assert.ok(text.includes(`href="#repo-${id}"`), r.name);
    const section = text.slice(text.indexOf(anchor), text.indexOf("</details>", text.indexOf(anchor)));
    assert.equal(text.split(r.summary).length - 1, 1, `${r.name} summary appears once`);
    assert.ok(section.includes(r.summary), r.name);
    assert.ok(section.includes(STATUSES[r.status]), r.name);
    assert.ok(section.includes(r.licence.current), r.name);
    for (const item of r.owns) assert.ok(section.includes(item), item);
    for (const item of r.notHere) assert.ok(section.includes(item.what), item.what);
  }
  assert.ok(text.includes('<a name="github"></a>'));
  assert.ok(text.includes('<a name="which-way-dependencies-point"></a>'));
  assert.ok(text.includes(real.licenceRule));
});

test("the dependency view preserves edge direction and conditional explanations", () => {
  const text = renderMap(real);
  for (const r of real.repos) for (const use of r.uses) {
    assert.ok(text.includes(`\`${use.repo}\` → \`${repoKey(real, r)}\`: ${use.how}`));
  }
  assert.ok(text.includes("r_tooling --> r_unset"));
  assert.ok(!text.includes("r_unset --> r_tooling"));
  assert.ok(text.includes("including planned and conditional work"));
  const connected = new Set(real.repos.flatMap((r) => r.uses.flatMap((use) => [repoKey(real, r), use.repo])));
  const standalone = real.repos.filter((r) => !connected.has(repoKey(real, r))).map((r) => `[${repoKey(real, r)}](#repo-${repoKey(real, r).toLowerCase().replace("/", "-")})`);
  if (standalone.length) assert.ok(text.includes(`No dependency edges recorded: ${standalone.join(" · ")}.`));
  else assert.ok(!text.includes("No dependency edges recorded"));
});

test("repositories not created yet are not linked", () => {
  const text = renderMap({ org: "o", groups: G, repos: [repo({ name: "later", status: "planned" })] });
  assert.ok(text.includes("`o/later`"));
  assert.ok(!text.includes("https://github.com/o/later"));
  assert.ok(!text.includes("```mermaid"));
});

test("the profile section leaves out hidden and proposed repositories", () => {
  const section = renderProfileSection({
    org: "o",
    groups: G,
    repos: [repo(), repo({ name: "hidden", hideFromProfile: true }), repo({ name: "idea", status: "proposed" }), repo({ name: "soon", status: "planned" })],
  });
  assert.ok(section.includes('<a href="https://github.com/o/brand"><strong>brand</strong></a>'));
  assert.ok(!section.includes("hidden"));
  assert.ok(!section.includes("idea"));
  assert.match(section, /<strong>soon<\/strong>[\s\S]*Planned, not created/);
  assert.ok(!section.includes("https://github.com/o/soon"));
});

test("profile entries keep their own links in reading order and escape text", () => {
  const section = renderProfileSection({
    org: "o",
    groups: [...G, { id: "empty", title: "Empty", blurb: "None." }],
    repos: [repo({ tagline: "a <b> & c" }), repo({ name: "b2", links: { site: "https://example.com", package: "@o/b2" } }), repo({ name: "c3" })],
  });
  for (const name of ["brand", "b2", "c3"]) {
    assert.ok(section.includes(`<a href="https://github.com/o/${name}"><strong>${name}</strong></a>`));
  }
  assert.doesNotMatch(section, /<table|<td|rowspan=/);
  const entries = section.split("\n").filter((line) => line.startsWith("<p>"));
  assert.equal(entries.length, 3);
  assert.ok(entries[1].includes("<strong>b2</strong>"));
  assert.ok(entries[1].includes("example.com") && entries[1].includes("@o/b2"));
  assert.ok(!entries[0].includes("example.com") && !entries[2].includes("@o/b2"));
  assert.ok(!section.includes(">Code</a>"));
  assert.ok(section.includes("a &lt;b&gt; &amp; c"));
  assert.ok(section.includes('<a href="https://example.com">example.com</a>'));
  assert.ok(section.includes("<code>@o/b2</code>"));
  assert.ok(!section.includes("## Empty"));
});

test("links must be docs, site or package, and URLs https", () => {
  const errors = validate({ org: "o", licenceRule: "AGPL", groups: G, repos: [repo({ links: { docs: "http://x", wiki: "https://x" } })] }).join();
  assert.match(errors, /links\.docs must be an https URL/);
  assert.match(errors, /links\.wiki is not/);
});

test("the profile section replaces only the text between its markers", () => {
  const before = `top\n\n${PROFILE_START}\nold\n${PROFILE_END}\n\nbottom\n`;
  assert.equal(spliceProfile(before, "NEW"), "top\n\nNEW\n\nbottom\n");
  assert.equal(spliceProfile("top\n", "NEW"), "top\n\nNEW\n");
  assert.throws(() => spliceProfile(`${PROFILE_END}\n${PROFILE_START}`, "NEW"), /broken/);
});

test("a dependency cycle is refused", () => {
  const errors = validate({
    org: "o",
    licenceRule: "AGPL",
    groups: G,
    repos: [repo({ name: "a", uses: [{ repo: "b", how: "x" }] }), repo({ name: "b", uses: [{ repo: "a", how: "x" }] })],
  });
  assert.match(errors.join(), /dependency cycle: a → b → a/);
});

test("every repository states its licence against the rule", () => {
  assert.match(validate({ org: "o", licenceRule: "AGPL", groups: G, repos: [repo({ licence: undefined })] }).join(), /licence needs current/);
  assert.match(validate({ org: "o", repos: [repo()] }).join(), /licenceRule must be/);
});

test("the map lists the repositories whose licence does not follow the rule", () => {
  const text = renderMap({
    org: "o",
    groups: G,
    licenceRule: "All AGPL.",
    repos: [repo(), repo({ name: "ok", licence: { spdx: "AGPL-3.0", current: "AGPL-3.0-only", followsRule: true } })],
  });
  const section = text.slice(text.indexOf("## Licences"));
  assert.match(section, /All AGPL\./);
  assert.ok(section.includes("| [brand](#repo-brand) | None yet |"));
  assert.ok(!section.includes("#repo-ok"));
});

test("a single repository needs only its heading and one entry", () => {
  const section = renderProfileSection({ org: "o", groups: G, repos: [repo()] });
  assert.ok(section.includes('## Repositories\n\n<p><a href="https://github.com/o/brand"><strong>brand</strong></a> &nbsp; d</p>'));
  assert.doesNotMatch(section, /<table|<td/);
});

test("the profile selects a local banner for each width and colour scheme", async () => {
  const readme = await readFile(new URL("../profile/README.md", import.meta.url), "utf8");
  const picture = readme.split("<picture>")[1].split("</picture>")[0];
  const sources = [...picture.matchAll(/<source media="([^"]+)" srcset="([^"]+)"/g)];
  const fallback = picture.match(/<img src="([^"]+)"[^>]*alt="unset.sh"/)[1];
  for (const width of [390, 600, 601, 1280]) {
    for (const theme of ["dark", "light"]) {
      const match = sources.find(([, media]) => media.split(" and ").every((condition) =>
        condition === "(max-width: 600px)" ? width <= 600 : condition === "(prefers-color-scheme: " + theme + ")"));
      const file = match?.[2] ?? fallback;
      assert.equal(file, "./readme-banner-" + (width <= 600 ? "phone-" : "") + theme + ".png");
      const data = await readFile(new URL("../profile/" + file, import.meta.url));
      assert.equal(data.toString("ascii", 1, 4), "PNG");
      assert.equal(data.readUInt32BE(16), 3840);
      assert.equal(data.readUInt32BE(20), width <= 600 ? 2133 : 960);
    }
  }
});

test("side projects appear once even after registration and respect profile visibility", () => {
  const project = real.profileHighlights[0];
  const groups = [{ id: "product", title: "Product", blurb: "App" }, ...G];
  const map = { org: "o", groups, repos: [], profileHighlights: [project] };
  const link = 'href="https://github.com/o/' + project.name + '"';
  assert.ok(renderProfileSection(map).includes(link));
  const registered = repo({ name: project.name, visibility: "public" });
  const render = (changes) => renderProfileSection({ ...map, repos: [{ ...registered, ...changes }] });
  assert.equal(render({}).split(link).length - 1, 1);
  for (const changes of [{ hideFromProfile: true }, { visibility: "private" }, { status: "archived" }]) {
    assert.doesNotMatch(render(changes), /## Side projects/);
    assert.ok(!render(changes).includes(link));
  }
});

test("profile highlights reject duplicate names, untrusted icon paths and non-HTTPS actions", () => {
  const project = real.profileHighlights[0];
  for (const items of [[project, project], [{ ...project, icon: "../file" }], [{ ...project, url: "javascript:alert(1)" }]]) {
    assert.match(validate({ ...real, profileHighlights: items }).join(), /profile highlight/);
  }
});

test("illustrated projects keep actions in the same column on a shared bottom row", async () => {
  const section = renderProfileSection(real);
  const rows = section.match(/<tr>[\s\S]*?<\/tr>/g);
  assert.equal(rows.length, 2 * Math.ceil(real.profileHighlights.length / 2));
  for (const [i, project] of real.profileHighlights.entries()) {
    const row = 2 * Math.floor(i / 2);
    const cell = rows[row].split("</td>")[i % 2];
    const action = rows[row + 1].split("</td>")[i % 2];
    assert.ok(cell.includes('<strong>' + project.title + '</strong>'));
    if (project.language) assert.ok(cell.includes("<code>" + project.language + "</code>"));
    assert.ok(!cell.includes(project.url));
    assert.ok(action.includes('align="center" valign="bottom"'));
    assert.ok(action.includes('href="' + project.url + '"'));
    if (!project.illustration) continue;
    const file = "./art/" + project.name + ".svg";
    const art = await readFile(new URL("../profile/" + file, import.meta.url), "utf8");
    assert.match(art, /prefers-color-scheme:\s*dark/);
    assert.ok(cell.includes('src="' + file + '"'));
    assert.ok(cell.includes('alt="" width="100%"'));
  }
  const single = renderProfileSection({ ...real, profileHighlights: real.profileHighlights.slice(0, 1) });
  assert.match(single, /<td width="100%"[^>]*colspan="2"/);
  assert.match(single, /<td align="center" valign="bottom" colspan="2">/);
  const invalid = { ...real.profileHighlights[0], language: " " };
  assert.match(validate({ ...real, profileHighlights: [invalid] }).join(), /language/);
  const bad = { ...real.profileHighlights[0], illustration: "../outside" };
  assert.match(validate({ ...real, profileHighlights: [bad] }).join(), /illustration/);
});

test("unavailable destinations stay in the map without public links", () => {
  for (const flags of [{ publicLink: false }, { visibility: "private" }]) {
    const map = { org: "o", groups: G, repos: [repo(flags), repo({ name: "app", notHere: [{ what: "Art", where: "brand" }] })] };
    const text = renderMap(map);
    assert.ok(text.includes('href="#repo-brand"'));
    assert.ok(text.includes("No public link"));
    assert.ok(!text.includes("https://github.com/o/brand"));
    assert.ok(!renderProfileSection(map).includes("https://github.com/o/brand"));
  }
});

test("profile assets exist and visitor links avoid retired documentation destinations", async () => {
  const read = (file) => readFile(new URL("../" + file, import.meta.url), "utf8");
  for (const file of ["profile/README.md", "MAP.md", "README.md", "SUPPORT.md",
    ".github/ISSUE_TEMPLATE/config.yml", ".github/ISSUE_TEMPLATE/question.yml"]) {
    assert.doesNotMatch(await read(file), /https:\/\/(?:docs\.unset\.sh\b|github\.com\/unset-sh\/docs\b)/i, file);
  }
  for (const [, path] of (await read("profile/README.md")).matchAll(/(?:src|srcset)="\.\/([^"]+)"/g)) {
    assert.ok((await readFile(new URL("../profile/" + path, import.meta.url))).length > 0, path);
  }
});
