# Releasing Day on Paper

One version of Day on Paper's server goes out in three places, all from one tag:

| Where | What | Who installs it |
|---|---|---|
| npm, package [`day-on-paper`](https://www.npmjs.com/package/day-on-paper) | the bundled server and command line, no dependencies | `npx -y day-on-paper@x.y.z mcp`, the `plugin/` Claude Code plugin, any MCP client |
| GitHub Release `vX.Y.Z` | `day-on-paper.mcpb`, the Claude Desktop extension, and `server.json` | Claude Desktop users |
| MCP Registry, `io.github.rahul-sahu/day-on-paper` | `server.json`: points at the npm package and the release's `.mcpb` | MCP clients that browse the registry |

The version lives in `ts/package.json` only. `scripts/stamp-version.mjs` (run by `npm run build`
and by `npm version`) copies it into `src/version.ts`, `mcpb/manifest.json`,
`plugin/.claude-plugin/plugin.json`, `plugin/.mcp.json`, the `day-on-paper@x.y.z` commands in
`plugin/**/*.md`, `ts/README.md`, `README.md`, `docs/SKILL.md` and `docs/index.html`, and
`server.json`. `test/package.test.ts` fails if any of them disagrees.

The plugin and the docs always name the exact version (`day-on-paper@0.9.0`), never a dist-tag or a
range: Anthropic's plugin directory refuses `@next`, `@latest` and ranges. So the plugin moves only
when a release changes `plugin/.claude-plugin/plugin.json`'s version, which `claude plugin update`
looks at. Merge a release's stamp only once that version is on npm, or the plugin's `npx` fails.

Dist-tags: every `0.x` version and every prerelease (`1.0.0-rc.1`) is published under **`next`**;
from `1.0.0` on, under **`latest`**. The workflow picks the tag from the version
(`node scripts/stamp-version.mjs --print-tag`).

The workflow is [`.github/workflows/release.yml`](../.github/workflows/release.yml). It never runs
on its own: only when a tag `v*` is pushed, or by hand.

---

## One-time setup (the owner, once)

### 1. npm account

1. Create an account at <https://www.npmjs.com/signup> and verify its email.
2. Turn on two-factor authentication: profile picture > **Account** > **Two-Factor
   Authentication** > **Enable 2FA**, pick a method (a security key such as Touch ID or a YubiKey
   works), and keep the recovery codes somewhere other than that device. For publishing, 2FA must
   cover writes, not only sign-in (`npm profile enable-2fa auth-and-writes` from the command line).
   Docs: <https://docs.npmjs.com/configuring-two-factor-authentication>.

### 2. The first publish (0.9.0): pick ONE of A or B

npm trusted publishing (publishing from GitHub Actions with no secret) can only be set up on a
package that already exists ("The package you're configuring must already exist on the npm
registry", <https://docs.npmjs.com/cli/v11/commands/npm-trust>). So the very first version has to
go out another way.

**A. Publish 0.9.0 by hand (recommended).** No secret is ever stored.

```sh
# on main, after the TypeScript work is merged
cd ts
npm ci
npm login                                  # opens the browser; 2FA
npm publish --access public --tag next     # prepublishOnly builds, typechecks and tests first; asks for a 2FA code
npm view day-on-paper dist-tags            # see what the tags point at
```

Then do step 3 (trusted publisher), and push the tag `v0.9.0` (see *Cut a release*). The workflow
sees 0.9.0 already on npm, skips the npm step and makes the GitHub Release, the `.mcpb` and
`server.json`.

**B. Let the workflow do the first publish with a token.**

1. npmjs.com > profile picture > **Access Tokens** > **Generate New Token** (a granular access
   token; classic tokens can no longer be created:
   <https://github.blog/changelog/2025-11-05-npm-security-update-classic-token-creation-disabled-and-granular-token-changes/>).
   - Name: `day-on-paper release`; Expiration: the shortest that covers the first release (e.g. 7 days).
   - Tick **Bypass two-factor authentication**: CI cannot type a 2FA code, so without it the publish
     is refused.
   - **Packages and scopes** > Permissions **Read and write (publish and stage)**, **All Packages**
     (the package does not exist yet, so it cannot be picked by name).
   - Docs: <https://docs.npmjs.com/creating-and-viewing-access-tokens>.
2. GitHub > the repo > **Settings** > **Secrets and variables** > **Actions** > **New repository
   secret**: name `NPM_TOKEN`, value the token.
3. Push the tag `v0.9.0`. The workflow publishes with the token (and with provenance).
4. Do step 3 below, then **delete the `NPM_TOKEN` secret and revoke the token** on npmjs.com.

Heads-up for B: npm has announced that 2FA-bypass tokens lose the ability to publish directly
"around January 2027", keeping only staged publishing that a maintainer approves with 2FA
(<https://github.blog/changelog/2026-07-08-npm-install-time-security-and-gat-bypass2fa-deprecation>,
<https://github.blog/changelog/2026-07-31-restricting-npm-bypass-2fa-granular-access-tokens>).
If the first release slips past that date, use A.

### 3. Trusted publisher (after the first publish)

On npmjs.com: **Packages** > `day-on-paper` > **Settings** > **Trusted Publisher** > **GitHub
Actions**, and fill in:

| Field | Value |
|---|---|
| Organization or user | `rahul-sahu` |
| Repository | `day-on-paper` |
| Workflow filename | `release.yml` (the file name only) |
| Environment name | leave empty |
| Allowed actions | allow **`npm publish`** (staged publish is always allowed; the workflow publishes directly) |

(Or from a terminal with npm 11.15.0 or newer:
`npm trust github day-on-paper --file release.yml --repo rahul-sahu/day-on-paper --allow-publish`.)

A new trusted publisher has to complete a publish within 2 days or it expires
(<https://github.blog/changelog/2026-10-02-unvalidated-npm-trusted-publishing-configurations-now-expire>,
and "must complete its first successful publish within 2 days" on
<https://docs.npmjs.com/trusted-publishers>). So set it up right before the next release, not
weeks ahead, and if it expires, add it again.

Then, on the same Settings page, **Publishing access** > **Require two-factor authentication and
disallow tokens** > **Update Package Settings**. Trusted publishing keeps working ("they use OIDC
tokens", <https://docs.npmjs.com/trusted-publishers>), and a leaked token can no longer publish.

What the workflow relies on, from <https://docs.npmjs.com/trusted-publishers>: npm CLI 11.5.1 or
newer and Node 22.14.0 or newer (the workflow uses Node 24 and upgrades npm if it is older), the
`id-token: write` permission, a GitHub-hosted runner (self-hosted runners are not supported), and
`repository.url` in `package.json` matching this repository. Provenance is added automatically with
trusted publishing for a public repository; the workflow also passes `--provenance`, which the
token path (B) needs.

### 4. MCP Registry (optional, any time)

Nothing to create: the workflow logs in with GitHub OIDC (`mcp-publisher login github-oidc`), which
grants the namespace `io.github.rahul-sahu/*` to workflows in this user's repositories
(<https://modelcontextprotocol.io/registry/authentication>,
<https://modelcontextprotocol.io/registry/github-actions>). The registry checks that the npm
package's `mcpName` (`io.github.rahul-sahu/day-on-paper`, in `ts/package.json`) equals the name in
`server.json` (<https://modelcontextprotocol.io/registry/package-types>), so the npm package must be
published first; the workflow does that.

To switch it on: GitHub > the repo > **Settings** > **Secrets and variables** > **Actions** >
**Variables** > **New repository variable**: `MCP_REGISTRY_PUBLISH` = `true`. Without it the
workflow writes and validates `server.json` and attaches it to the release, but does not publish it.

The registry is in preview ("Breaking changes or data resets may occur before general
availability"), so its entry may need publishing again later. To publish the entry of an existing
release by hand: download that release's `server.json` (it has the `.mcpb`'s real `fileSha256`),
then `mcp-publisher login github` and `mcp-publisher publish` in its folder
(<https://modelcontextprotocol.io/registry/quickstart>). Check it with
`curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.rahul-sahu/day-on-paper"`.

---

## Cut a release

1. On an up-to-date `main` (CI green), bump the version. In `ts/`:

   ```sh
   npm version 0.9.1 --no-git-tag-version     # or 1.0.0, 1.0.0-rc.1; also re-stamps every copy
   npm test                                   # package.test.ts checks every copy agrees
   ```

   `npm version` runs `scripts/stamp-version.mjs`, which updates `src/version.ts`,
   `mcpb/manifest.json`, `plugin/`, the install lines in the READMEs and docs, and `server.json`. (`--no-git-tag-version`
   because the package is in a subfolder: commit and tag by hand.)

2. Commit everything it changed and merge it to `main` (through a PR as usual):

   ```sh
   git add -A ts plugin server.json README.md docs
   git commit -m "Release 0.9.1"
   ```

3. Tag that commit on `main` and push the tag:

   ```sh
   git tag v0.9.1
   git push origin v0.9.1
   ```

4. Watch **Actions** > **Release**. It checks the tag equals `ts/package.json`'s version, runs
   typecheck and tests, packs and tries the npm tarball on its own, builds the `.mcpb`, publishes
   to npm, creates the GitHub Release with `day-on-paper.mcpb` (marked prerelease for `next`),
   writes the `.mcpb`'s SHA-256 into `server.json` and attaches it, and publishes to the MCP
   Registry if `MCP_REGISTRY_PUBLISH` is `true`.

A failed run can simply be re-run: a version already on npm is not published again, and a
release that already has its `.mcpb` keeps it (so the hash in `server.json` stays right).

**Dry run first (recommended before the first real release):** **Actions** > **Release** > **Run
workflow**, branch `main`, keep **dry_run** ticked. It does everything except publish:
`npm publish --dry-run`, no GitHub Release, no registry. The tarball, `.mcpb` and `server.json` are
in the run's artifacts.

## Promote `next` to `latest`

Releases under `next` don't change what a plain `npx day-on-paper` or `npm install day-on-paper`
gets. Two ways to move `latest`:

- Release `1.0.0` (or any version from 1.0.0 on): the workflow publishes it under `latest`. The
  plugin and the docs name exact versions either way, so they don't change with the tag.
- Or point `latest` at a version already published, from a terminal logged in to npm:

  ```sh
  npm dist-tag add day-on-paper@1.0.0 latest
  npm dist-tag ls day-on-paper
  ```

  (<https://docs.npmjs.com/cli/v11/commands/npm-dist-tag>. With "Require two-factor authentication
  and disallow tokens" on, this asks for a 2FA code.)

Note: npm's docs say `--tag` keeps `latest` from moving, but do not say what `latest` points to
after a package's very first publish under another tag (unverified). Check with
`npm dist-tag ls day-on-paper` after 0.9.0; if `latest` points at 0.9.0, that is harmless (it is
the only version) and the first `latest` release moves it.

## The Claude Code plugin

`plugin/` is the plugin the marketplace (`.claude-plugin/marketplace.json`) installs. Its
`.mcp.json` runs `npx -y day-on-paper@x.y.z mcp`, stamped from `ts/package.json`. Until 0.9.0 it
ran the Python version with `uvx`; that version is kept at commit `702f0ba` (the last commit with the Python package).

## What was checked, and what was not

Checked against these pages (December 2026): npm trusted publishing and its requirements
(<https://docs.npmjs.com/trusted-publishers>, <https://docs.npmjs.com/cli/v11/commands/npm-trust>),
granular tokens (<https://docs.npmjs.com/creating-and-viewing-access-tokens>), `npm publish` and
`npm dist-tag` (<https://docs.npmjs.com/cli/v11/commands/npm-publish>,
<https://docs.npmjs.com/cli/v11/commands/npm-dist-tag>), the 2026 token changes (linked above), and
the MCP Registry's package types, authentication, GitHub Actions and quickstart pages (linked
above). `server.json` validates against
<https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json>, the schema those
pages use.

Not verified (nothing has been published yet):

- The trusted-publishing path end to end, including publishing a packed tarball
  (`npm publish ./dist/day-on-paper-X.Y.Z.tgz`) with OIDC and provenance. npm's docs describe
  publishing the folder; the workflow publishes the tarball it smoke-tested.
- What `latest` points to after the first publish under `next` (see above).
- `mcp-publisher login github-oidc` and `publish` from this workflow; the workflow downloads the
  latest `mcp-publisher` release, as the registry's docs do, rather than a pinned version.
- Whether the registry accepts the `.mcpb` entry with this repository's release URL (the docs
  require the URL to contain "mcp", which `day-on-paper.mcpb` does).
- That a granular token with **All Packages** may publish a brand-new package name: the token
  docs only say it "lets the token publish new package versions". Another reason to prefer A.
- Where exactly npmjs.com shows the Trusted Publisher and Publishing access settings: the steps
  follow the docs' wording; the site's layout may differ.
