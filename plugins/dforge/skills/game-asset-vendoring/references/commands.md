# Vendoring commands

`WORKSPACE` is the folder SKILL.md describes; `PACKAGE` is a package id in it or
a path.

## Find and verify

```text
game-dev catalog list --query TEXT --category CATEGORY --output-dir WORKSPACE --json
game-dev catalog show PACKAGE_ID --output-dir WORKSPACE --json
game-dev package show PACKAGE --output-dir WORKSPACE --json
game-dev package verify PACKAGE --output-dir WORKSPACE --json
```

`--valid` and `--invalid` filter the list. Run `package verify` right before an
admission, also when it passed earlier.

## Into the project

```text
game-dev vendor admit PACKAGE --project PROJECT --destination RELATIVE --output-dir WORKSPACE --json
game-dev vendor admit PACKAGE --project PROJECT --destination RELATIVE --output-dir WORKSPACE --confirm --json
```

- The first form writes nothing. With a blocker it answers `"ok": false`, and
  the `blockers` are the result, not a failure of the tool.
- Without `--destination` the package goes to `Assets/Vendored/<asset>/<version>`,
  in every engine. That suits Unity; elsewhere name the folder the project uses.
- An admission also writes `.game-dev/vendor-lock.json` in the project.
- `--allow-unknown-license` and `--allow-invalid` (level 3) each waive the one
  blocker they name.
- When the owner gives the licence, build the package again with it
  (dforge:game-asset-production) under a new version, and admit that one.

## Old workspaces and the catalog

```text
game-dev migrate legacy --from OLD_WORKSPACE --output-dir WORKSPACE --json
game-dev catalog admit PACKAGE_PATH --output-dir WORKSPACE --json
game-dev catalog rebuild --confirm --output-dir WORKSPACE --json
```

- `migrate legacy` turns downloads of an earlier version of the tool into
  packages. It plans until `--confirm` is added and leaves the sources alone.
  `--license` there claims one licence for all of them: only when that is true.
- `catalog admit` lists a package that came from elsewhere. `catalog rebuild`
  makes the whole list anew and keeps a backup. The packages and their
  receipts count; the catalog is only drawn from them.
