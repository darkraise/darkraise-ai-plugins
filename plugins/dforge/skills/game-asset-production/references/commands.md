# Providers, inspect, normalize, package

`WORKSPACE` is the folder SKILL.md describes. Take paths and ids from the JSON a
command returns. `--jsonl` in place of `--json` reports progress on long work.

## What is there

```text
game-dev doctor --output-dir WORKSPACE --json
game-dev credentials status --output-dir WORKSPACE --json
game-dev catalog list --query TEXT --output-dir WORKSPACE --json
```

`credentials status` says configured or missing, never the value. A credential
is set by its owner, outside the conversation.

## Paid jobs (level 3)

```text
game-dev provider tripo generate --request request.json --approve-spend --spend-limit-cents N --output-dir WORKSPACE --jsonl
game-dev provider leonardo image-generate --request request.json --approve-spend --spend-limit-cents N --output-dir WORKSPACE --jsonl
```

- Tripo: `generate`, `retexture`, `rig`, `retarget`, `retopologize`. Leonardo:
  `image-generate`, `sound-generate`.
- The same work has nine `tool call` names, and each bills: `create_3d_asset`,
  `texture_existing_asset`, `rig_asset`, `animate_asset`, `retopologize_asset`,
  `generate_asset_reference`, `generate_reference_variations`,
  `create_game_prop`, `generate_sound_effect`.
- `N` is the ceiling the owner named for this call, in US cents. A word for one
  call covers neither the next nor a retry. An approved line has the whole command,
  `N` with it, and says what the request file asks for.
- Without the two spend flags the command stops before the provider, but it
  still records a job. To show a prompt first, use `tool call
  preview_asset_prompt` with `{"spec": {"name": "…", "description": "…"}}`,
  which sends nothing.

```text
game-dev job list --output-dir WORKSPACE --json
game-dev job show JOB_ID --detail --output-dir WORKSPACE --json
game-dev job follow JOB_ID --max-seconds 600 --output-dir WORKSPACE --jsonl
game-dev job resume JOB_ID --confirm --approve-spend --spend-limit-cents N --output-dir WORKSPACE --jsonl
game-dev job cancel JOB_ID --confirm --output-dir WORKSPACE --json
```

- `job resume` can bill again and `job cancel` changes the records: both are
  level 3. A job cancelled here does not prove that the provider stopped.
- When it is not certain that a request was sent, read the job and the
  provider's record; never send it again to find out.
- A finished job: `tool call download_asset`, at once, since the provider's
  links expire. It writes a new folder in the workspace.
- What was spent: `get_spend_report` and `get_provider_history` read it.
  `record_provider_outcome` and `rate_provider_result` write the owner's
  finding and rating: level 3.

## Inspect and validate

```text
game-dev asset inspect model.glb --output-dir WORKSPACE --json
game-dev asset validate model.glb --request policy.json --output-dir WORKSPACE --json
game-dev tool call render_asset_contact_sheet --request sheet.json --output-dir WORKSPACE --json
```

- `policy.json` holds the game's limits: `maxTriangles`, `maxMaterials`,
  `minTextureSize`, `maxDimensionMeters`, `minDimensionMeters`, `requireUVs`,
  `requireNormals`, `requireTangentsWithNormalMap`, `requireBaseColorTexture`,
  `requirePowerOfTwoTextures`. Without it the CLI's defaults judge, which may not
  be the game's: say which you used.
- The contact sheet (`{"modelPath": "<absolute path>"}`) draws the UV layout
  and the textures: mirrored or stretched islands, a layout outside the square.

## Normalize

```text
game-dev asset normalize model.glb --output WORKSPACE/normalized/model.glb --request options.json --output-dir WORKSPACE --json
game-dev asset preview-usdz model.glb --output WORKSPACE/normalized/model.usdz --output-dir WORKSPACE --json
```

- Make the output's folder first: the CLI does not. Its error then offers the
  source's folder instead; never leave `--output` out.
- Both start Blender. A run leaves `.cache/compat.dat` in the current folder:
  remove it, unless it was there before.
- Normalize makes UVs where there are none, joins vertices that coincide, removes
  degenerate triangles, names materials and, with `targetTriangles`, reduces the
  mesh.
- It also makes every material opaque. For glass, leaves or hair set
  `"normalizeMaterials": false`, and compare the materials afterwards.
- Read the receipt's counts before and after, then inspect and validate the
  output. `preview-usdz` works on a Mac alone: it calls Apple's `usdzip`. A USDZ
  is a preview; the GLB stays the asset.
- Many models: `tool call batch_prepare_meshes` with `modelPaths` and an
  `outputDir` in the workspace. Images out of a material: `tool call
  extract_pbr_trio`.

## Package

```text
game-dev package build model.glb --name NAME --version 1.0.0 --license SPDX --request metadata.json --dry-run --output-dir WORKSPACE --json
game-dev package build model.glb --name NAME --version 1.0.0 --license SPDX --request metadata.json --output-dir WORKSPACE --json
game-dev package verify PACKAGE --output-dir WORKSPACE --json
```

- Leave `--license` out when nobody has given one: the package then says
  `unknown`, and vendoring stops at it by itself.
- `metadata.json` can hold `description`, `category`, `previewPath`, `provenance`
  and the `policy` to validate against. A category is `environment_prop`,
  `architecture`, `weapon`, `vehicle`, `character`, `creature`, `foliage`,
  `decal` or `other`. Put into the provenance where the model comes from, the
  hash of the source, provider and job, prompts and what was changed.
- A package that failed validation is still built: read `validation` in the
  answer. The same name and version with other bytes is refused, not replaced.

`game-dev tool call NAME --request request.json` reaches the operations that have
no command of their own. Use the command where there is one: its receipt is
clearer.
