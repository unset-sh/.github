// Renders the organisation map from repos.json into MAP.md and the profile page's
// repository list, and checks that both are current. No dependencies.
//
//   bun scripts/map.mjs --write   rewrite MAP.md and the profile section
//   bun scripts/map.mjs --check   fail if either is out of date or repos.json is invalid

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const STATUSES = {
  active: "Active",
  pending: "Approved, waiting for setup",
  planned: "Planned, not created",
  proposed: "Proposed, not approved",
  archived: "Archived",
};
const NOT_CREATED = new Set(["pending", "planned", "proposed"]);
// Tabler drawings copied from @unset-sh/brand 0.1.1 into profile/icons/, plus the brand mark.
const PROFILE_ICONS = new Set([
  "unset-mark", "users", "robot", "terminal-2", "book", "palette", "photo",
  "file-code", "layout", "server", "stack-2", "world", "cloud-upload",
]);
export const PROFILE_START = "<!-- org-map:start (generated from repos.json; edit that, then run npm run map) -->";
export const PROFILE_END = "<!-- org-map:end -->";

const root = fileURLToPath(new URL("..", import.meta.url));
const paths = {
  map: `${root}repos.json`,
  out: `${root}MAP.md`,
  profile: `${root}profile/README.md`,
};

// How the map refers to a repository: its bare name inside the organisation, owner/name outside it, so an
// organisation repository and an outside one can share a name. uses[].repo and the first word of a notHere
// "where" use this key.
export function repoKey(map, repo) {
  const owner = repo.owner ?? map.org;
  return owner === map.org ? repo.name : `${owner}/${repo.name}`;
}

export function validate(map) {
  const errors = [];
  if (typeof map.org !== "string" || map.org === "") errors.push("org must be a non-empty string");
  const groups = new Set((map.groups ?? []).map((g) => g.id));
  if (!Array.isArray(map.groups) || map.groups.some((g) => !g.id || !g.title || !g.blurb)) {
    errors.push("groups must be a list of { id, title, blurb }");
  }
  if (typeof map.licenceRule !== "string" || map.licenceRule === "") errors.push("licenceRule must be a non-empty string");
  if (!Array.isArray(map.repos)) return [...errors, "repos must be an array"];
  const featured = new Set();
  if (!Array.isArray(map.profileHighlights ?? [])) return [...errors, "profileHighlights must be an array"];
  for (const item of map.profileHighlights ?? []) {
    if (!item || typeof item.name !== "string" || !/^[a-z0-9_.-]+$/.test(item.name) || featured.has(item.name)) {
      errors.push("profile highlights need a unique repository name");
      continue;
    }
    featured.add(item.name);
    if (item.language !== undefined && (typeof item.language !== "string" || !item.language.trim())) {
      errors.push("profile highlight language must be a non-empty string");
    }
    if (item.illustration !== undefined && item.illustration !== item.name) {
      errors.push("profile highlight illustration must use its repository name");
    }
    if (!PROFILE_ICONS.has(item.icon) || ![item.title, item.tagline, item.action].every((s) => typeof s === "string" && s.trim()) ||
        !URL.canParse(item.url) || new URL(item.url).protocol !== "https:") {
      errors.push(`profile highlight ${item.name} needs a bundled icon, title, tagline, action and HTTPS URL`);
    }
  }
  const names = new Set();
  for (const repo of map.repos) {
    const at = `repo ${JSON.stringify(repoKey(map, repo))}`;
    if (typeof repo.name !== "string" || repo.name === "") errors.push(`${at}: name must be a non-empty string`);
    if (repo.owner !== undefined && (typeof repo.owner !== "string" || repo.owner === "" || repo.owner === map.org)) {
      errors.push(`${at}: owner must name another account, or be left out for the organisation`);
    }
    const key = repoKey(map, repo);
    if (names.has(key.toLowerCase())) errors.push(`${at}: listed twice`);
    names.add(key.toLowerCase());
    if (!(repo.status in STATUSES)) errors.push(`${at}: status must be one of ${Object.keys(STATUSES).join(", ")}`);
    const inOrg = (repo.owner ?? map.org) === map.org;
    if (inOrg && !NOT_CREATED.has(repo.status) && typeof repo.description !== "string") {
      errors.push(`${at}: an existing organisation repository needs description, exactly as GitHub shows it ("" for none)`);
    }
    if (typeof repo.summary !== "string" || repo.summary === "") errors.push(`${at}: summary must be a non-empty string`);
    if (!groups.has(repo.group)) errors.push(`${at}: group must be one of the ids in groups`);
    if (repo.icon !== undefined && !PROFILE_ICONS.has(repo.icon)) errors.push(`${at}: icon must name a bundled profile icon`);
    for (const [key, value] of Object.entries(repo.links ?? {})) {
      if (!["docs", "site", "package"].includes(key)) errors.push(`${at}: links.${key} is not docs, site or package`);
      else if (key !== "package" && !/^https:\/\//.test(value)) errors.push(`${at}: links.${key} must be an https URL`);
    }
    if (repo.publicLink !== undefined && typeof repo.publicLink !== "boolean") errors.push(`${at}: publicLink must be true or false`);
    if (repo.hideFromProfile !== undefined && typeof repo.hideFromProfile !== "boolean") errors.push(`${at}: hideFromProfile must be true or false`);
    const licence = repo.licence;
    if (typeof licence?.current !== "string" || licence.current === "" || typeof licence.followsRule !== "boolean") {
      errors.push(`${at}: licence needs current (text) and followsRule (true or false)`);
    } else if (licence.spdx !== null && typeof licence.spdx !== "string") {
      errors.push(`${at}: licence.spdx must be the identifier GitHub detects, or null`);
    }
    for (const key of ["owns", "notHere", "uses"]) {
      if (!Array.isArray(repo[key])) errors.push(`${at}: ${key} must be an array`);
    }
    for (const item of repo.notHere ?? []) {
      if (typeof item?.what !== "string" || typeof item?.where !== "string") errors.push(`${at}: notHere items need what and where`);
    }
  }
  const keys = new Set(map.repos.map((r) => repoKey(map, r)));
  for (const repo of map.repos) {
    const at = `repo ${JSON.stringify(repoKey(map, repo))}`;
    for (const use of repo.uses ?? []) {
      if (!keys.has(use?.repo)) errors.push(`${at}: uses unknown repo ${JSON.stringify(use?.repo)}`);
      if (typeof use?.how !== "string" || use.how === "") errors.push(`${at}: each use needs how`);
    }
  }
  if (errors.length === 0) errors.push(...cycles(map));
  return errors;
}

// The map's promise is that dependencies point one way; a cycle breaks it.
function cycles(map) {
  const uses = new Map(map.repos.map((r) => [repoKey(map, r), r.uses.map((u) => u.repo)]));
  const state = new Map();
  const visit = (name, path) => {
    if (state.get(name) === "done") return [];
    if (state.get(name) === "open") return [`dependency cycle: ${[...path.slice(path.indexOf(name)), name].join(" → ")}`];
    state.set(name, "open");
    const found = uses.get(name).flatMap((next) => visit(next, [...path, name]));
    state.set(name, "done");
    return found;
  };
  return map.repos.flatMap((r) => visit(repoKey(map, r), []));
}

function fullName(map, repo) {
  return `${repo.owner ?? map.org}/${repo.name}`;
}

function publicDestination(repo) {
  return repo.publicLink !== false && (repo.visibility === undefined || repo.visibility === "public");
}

function link(map, repo) {
  const name = fullName(map, repo);
  return NOT_CREATED.has(repo.status) || !publicDestination(repo) ? `\`${name}\`` : `[\`${name}\`](https://github.com/${name})`;
}

// A "where" that names a repository in the map becomes a link; anything else is kept as written.
function where(map, text) {
  const [first, ...rest] = text.split(" ");
  const repo = map.repos.find((r) => repoKey(map, r) === first);
  return repo ? [link(map, repo), ...rest].join(" ") : text;
}

function mermaidId(name) {
  return `r_${name.replace(/[^a-z0-9]/gi, "_")}`;
}

function mapAnchor(map, repo) {
  return `repo-${repoKey(map, repo).toLowerCase().replace("/", "-")}`;
}

function mapGroups(map) {
  return map.groups.map((group) => ({ ...group, repos: map.repos.filter((repo) => repo.group === group.id) }))
    .filter((group) => group.repos.length > 0);
}

function mapDirectory(map, groups) {
  const lines = ["<table>"];
  for (let i = 0; i < groups.length; i += 2) {
    lines.push("<tbody>", "<tr>");
    for (const group of groups.slice(i, i + 2)) {
      lines.push('<td width="440" valign="top">', `<h3>${escapeHtml(group.title)}</h3>`, "<p>");
      lines.push(group.repos.map((repo) => {
        const status = !publicDestination(repo) ? "No public link" : repo.status === "pending" ? "Awaiting setup" : STATUSES[repo.status].split(",")[0];
        return `<a href="#${escapeHtml(mapAnchor(map, repo))}"><strong>${escapeHtml(repoKey(map, repo))}</strong></a> &nbsp;<sub>${escapeHtml(status)}</sub>`;
      }).join("<br>\n"));
      lines.push("</p>", "</td>");
    }
    if (i + 1 === groups.length) lines.push('<td width="440"></td>');
    lines.push("</tr>", "</tbody>");
  }
  lines.push("</table>");
  return lines;
}

function mapRepository(map, repo) {
  // Keep old heading fragments (.github -> #github) outside the closed disclosure. An outside repository gets
  // none, so it cannot take the fragment of an organisation repository with the same name.
  const key = repoKey(map, repo);
  const legacy = key === repo.name ? [`<a name="${escapeHtml(repo.name.toLowerCase().replace(/[^\w-]/g, ""))}"></a>`] : [];
  const lines = [
    ...legacy,
    `<a name="${escapeHtml(mapAnchor(map, repo))}"></a>`,
    "<details>",
    `<summary><strong>${escapeHtml(key)}</strong> &nbsp;<code>${escapeHtml(STATUSES[repo.status])}</code></summary>`,
    "",
    publicDestination(repo) ? link(map, repo) : link(map, repo) + " · No public link",
    "",
    repo.summary,
  ];
  if (repo.owns.length > 0) lines.push("", "**Owns**", "", ...repo.owns.map((item) => `- ${item}`));
  if (repo.notHere.length > 0) {
    lines.push("", "**Belongs elsewhere**", "", ...repo.notHere.map((item) => `- ${item.what}: ${where(map, item.where)}`));
  }
  lines.push("", `**Current licence:** ${repo.licence.current}`, "", "</details>", "");
  return lines;
}

export function renderMap(map) {
  const groups = mapGroups(map);
  const counts = Object.keys(STATUSES).map((status) => {
    const count = map.repos.filter((repo) => repo.status === status).length;
    return count ? `${count} ${status === "pending" ? "awaiting setup" : status}` : null;
  }).filter(Boolean);
  const lines = [
    '<a name="unset-sh-organisation-map"></a>',
    "",
    "# unset.sh / Organisation map",
    "",
    "<!-- Generated from repos.json by scripts/map.mjs. Edit repos.json, then run npm run map. -->",
    "",
    "Find the right repository, trace its dependencies, and check what belongs there.",
    "",
    "[Repositories](#repositories) &nbsp;·&nbsp; [Dependencies](#dependencies) &nbsp;·&nbsp; [Ownership](#repository-boundaries) &nbsp;·&nbsp; [Licences](#licences)",
    "",
    `**${map.repos.length} repositories** &nbsp;·&nbsp; ${counts.join(" &nbsp;·&nbsp; ")}`,
    "",
    "<sub>Statuses reflect the ownership records. Entries without a public link are kept for reference.</sub>",
    "",
    "## Repositories",
    "",
    "Choose a repository to jump to its ownership details.",
    "",
    ...mapDirectory(map, groups),
  ];
  lines.push("", '<a name="which-way-dependencies-point"></a>', "", "## Dependencies", "",
    "Arrows show recorded dependencies, including planned and conditional work. **A → B** means A supplies something B pins, copies or receives. The check refuses circular dependencies.",
    "");
  const connected = new Set(map.repos.flatMap((repo) => repo.uses.flatMap((use) => [repoKey(map, repo), use.repo])));
  if (connected.size > 0) {
    lines.push("```mermaid", "flowchart TB");
    for (const repo of map.repos.filter((repo) => connected.has(repoKey(map, repo)))) {
      const key = repoKey(map, repo);
      const label = NOT_CREATED.has(repo.status) ? `${key} (${repo.status})` : key;
      lines.push(`  ${mermaidId(key)}["${label}"]`);
    }
    for (const repo of map.repos) {
      for (const use of repo.uses) lines.push(`  ${mermaidId(use.repo)} --> ${mermaidId(repoKey(map, repo))}`);
    }
    lines.push("  classDef default fill:transparent,stroke:#888,stroke-width:1px", "  classDef uncreated fill:transparent,stroke:#888,stroke-width:1px,stroke-dasharray:5 4");
    const uncreated = map.repos.filter((repo) => connected.has(repoKey(map, repo)) && NOT_CREATED.has(repo.status));
    if (uncreated.length) lines.push(`  class ${uncreated.map((repo) => mermaidId(repoKey(map, repo))).join(",")} uncreated`);
    if (connected.has("unset")) lines.push("  style r_unset stroke-width:2px");
    lines.push("```", "");
    if (uncreated.length) lines.push("Dashed outlines mark repositories that have not been created.", "");
  }
  const standalone = map.repos.filter((repo) => !connected.has(repoKey(map, repo)));
  if (standalone.length) {
    lines.push(`No dependency edges recorded: ${standalone.map((repo) => `[${repoKey(map, repo)}](#${mapAnchor(map, repo)})`).join(" · ")}.`, "");
  }
  if (connected.size > 0) {
    lines.push("<details>", '<summary><strong>Dependency details</strong> — pins, copies and handoffs</summary>', "");
    for (const repo of map.repos) {
      for (const use of repo.uses) lines.push(`- \`${use.repo}\` → \`${repoKey(map, repo)}\`: ${use.how}`);
    }
    lines.push("", "</details>", "");
  }
  lines.push("## Repository boundaries", "",
    "Expand a repository for its full scope, ownership, current licence and where other work belongs.", "");
  for (const group of groups) {
    lines.push(`### ${group.title}`, "");
    for (const repo of group.repos) lines.push(...mapRepository(map, repo));
  }
  const offRule = map.repos.filter((r) => !r.licence.followsRule);
  lines.push("## Licences", "", map.licenceRule);
  if (offRule.length > 0) {
    lines.push("", `**${offRule.length} repositories do not match the rule yet.** Changing a published licence needs the owner's decision.`, "");
    lines.push("| Repository | Licence today |", "| --- | --- |");
    for (const repo of offRule) lines.push(`| [${repoKey(map, repo)}](#${mapAnchor(map, repo)}) | ${repo.licence.current} |`);
  }
  lines.push("", "---", "", "<details>", "<summary>Maintaining this map</summary>", "",
    "Read this map before starting work in any unset.sh repository. Update [`repos.json`](repos.json) in the same change that creates, renames, archives or changes the scope of a repository, then run `npm run map`.", "",
    "A daily check compares this map with GitHub and opens an issue when they differ.", "", "</details>", "");
  return lines.join("\n");
}

const ORG_URL = "https://github.com/unset-sh";
const MAP_URL = `${ORG_URL}/.github/blob/main/MAP.md`;
const BRAND_ASSETS = "https://raw.githubusercontent.com/unset-sh/brand/8c998a2990ae477daf5ac1636028f6cbf379577b/logo";

function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function profileIcon(name) {
  if (name === "unset-mark") {
    return `<picture><source media="(prefers-color-scheme: dark)" srcset="${BRAND_ASSETS}/unset-mark-platinum.svg"><img src="${BRAND_ASSETS}/unset-mark-onyx.svg" width="60" alt=""></picture>`;
  }
  return PROFILE_ICONS.has(name)
    ? `<picture><img src="./icons/${name}.svg" width="24" height="24" alt=""></picture>`
    : "";
}

function profileEntry(map, repo) {
  const name = fullName(map, repo);
  const created = !NOT_CREATED.has(repo.status);
  const label = created
    ? `<a href="https://github.com/${name}"><strong>${escapeHtml(repoKey(map, repo))}</strong></a>`
    : `<strong>${escapeHtml(repoKey(map, repo))}</strong>`;
  const links = [];
  if (repo.links?.docs) {
    const label = repo.links.docs === MAP_URL ? "Organisation map" : "Documentation";
    links.push(`<a href="${escapeHtml(repo.links.docs)}">${label}</a>`);
  }
  if (repo.links?.site) links.push(`<a href="${escapeHtml(repo.links.site)}">${escapeHtml(new URL(repo.links.site).host)}</a>`);
  if (repo.links?.package) links.push(`<code>${escapeHtml(repo.links.package)}</code>`);
  const icon = profileIcon(repo.icon);
  const status = created ? "" : ` <sub>(${escapeHtml(STATUSES[repo.status])})</sub>`;
  const text = escapeHtml(repo.tagline ?? repo.description ?? repo.summary);
  const resources = links.length ? ` &nbsp; ${links.join(" · ")}` : "";
  return `<p>${icon ? icon + " &nbsp;" : ""}${label}${status} &nbsp; ${text}${resources}</p>`;
}

// Repositories the profile page shows: existing ones not hidden, and approved ones not created yet.
export function profileRepos(map) {
  return map.repos.filter((r) => publicDestination(r) && r.status !== "archived" && r.status !== "proposed" && !r.hideFromProfile);
}

function projectCell(map, project, single) {
  const language = project.language ? `<br><code>${escapeHtml(project.language)}</code>` : "";
  const art = project.illustration
    ? `<img src="./art/${project.illustration}.svg" alt="" width="100%">`
    : profileIcon(project.icon);
  return [
    `<td width="${single ? 100 : 50}%" align="center" valign="top"${single ? ' colspan="2"' : ""}>`,
    `<p><a href="https://github.com/${fullName(map, project)}">${art}<br><strong>${escapeHtml(project.title)}</strong></a>${language}</p>`,
    `<p>${escapeHtml(project.tagline)}</p>`,
    "</td>",
  ];
}

export function renderProfileSection(map) {
  // Highlights can predate map registration. Respect the record once it exists.
  const highlights = map.profileHighlights ?? [];
  const featured = new Set(highlights.map((item) => item.name));
  const shown = profileRepos(map).filter((r) => !featured.has(repoKey(map, r)));
  const projects = highlights.filter((item) => {
    const record = map.repos.find((r) => repoKey(map, r) === item.name);
    return !record || (record.status === "active" && !record.hideFromProfile && publicDestination(record));
  });
  const lines = [PROFILE_START, ""];
  if (projects.length) {
    lines.push("## Side projects", "", "<table>");
    for (let i = 0; i < projects.length; i += 2) {
      const pair = projects.slice(i, i + 2);
      lines.push("<tr>");
      for (const project of pair) lines.push(...projectCell(map, project, pair.length === 1));
      // One shared row keeps both actions aligned when either description wraps.
      lines.push("</tr>", "<tr>");
      for (const project of pair) {
        const span = pair.length === 1 ? ' colspan="2"' : "";
        lines.push(
          `<td align="center" valign="bottom"${span}>`,
          `<a href="${escapeHtml(project.url)}">${escapeHtml(project.action)}&nbsp;↗</a>`,
          "</td>",
        );
      }
      lines.push("</tr>");
    }
    lines.push("</table>", "");
  }
  if (shown.length) {
    lines.push("## Repositories", "");
    for (const group of map.groups) {
      for (const repo of shown.filter((r) => r.group === group.id)) lines.push(profileEntry(map, repo), "");
    }
  }
  lines.push(
    "---",
    "",
    '<p align="center"><sub>',
    `  <a href="${ORG_URL}/.github/blob/main/CONTRIBUTING.md">Contributing</a> &nbsp;·&nbsp;`,
    `  <a href="${ORG_URL}/.github/blob/main/SUPPORT.md">Support</a> &nbsp;·&nbsp;`,
    `  <a href="${ORG_URL}/.github/blob/main/SECURITY.md">Security</a> &nbsp;·&nbsp;`,
    `  <a href="${ORG_URL}/.github/blob/main/ACCESSIBILITY.md">Accessibility</a>`,
    "</sub></p>",
    "",
    PROFILE_END,
  );
  return lines.join("\n");
}

export function spliceProfile(readme, section) {
  const start = readme.indexOf(PROFILE_START);
  const end = readme.indexOf(PROFILE_END);
  if (start === -1 && end === -1) return `${readme.trimEnd()}\n\n${section}\n`;
  if (start === -1 || end === -1 || end < start) throw new Error("profile/README.md has a broken org-map marker pair");
  return readme.slice(0, start) + section + readme.slice(end + PROFILE_END.length);
}

async function main(mode) {
  const map = JSON.parse(await readFile(paths.map, "utf8"));
  const errors = validate(map);
  if (errors.length > 0) {
    console.error(`repos.json is invalid:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
    process.exit(1);
  }
  const wanted = {
    [paths.out]: renderMap(map),
    [paths.profile]: spliceProfile(await readFile(paths.profile, "utf8"), renderProfileSection(map)),
  };
  const stale = [];
  for (const [path, content] of Object.entries(wanted)) {
    const current = await readFile(path, "utf8").catch(() => "");
    if (current === content) continue;
    if (mode === "--write") await writeFile(path, content);
    else stale.push(path.slice(root.length));
  }
  if (stale.length > 0) {
    console.error(`Out of date with repos.json: ${stale.join(", ")}. Run bun run map and commit the result.`);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode !== "--write" && mode !== "--check") {
    console.error("usage: bun scripts/map.mjs --write | --check");
    process.exit(2);
  }
  await main(mode);
}
