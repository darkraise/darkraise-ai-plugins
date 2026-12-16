# Prepare, review, and repeat

Everything here works on one file outside any engine. `WORKSPACE` is the folder
SKILL.md describes. `game-dev capabilities --output-dir WORKSPACE --json` gives
the `arguments` of each request; what stands inside a recipe, a family or a
platform request is in the
[production guide](https://github.com/theisegoria/game-development-studio/blob/main/docs/PRODUCTION_RECIPES.md).
Model paths are absolute. An operation that writes wants `--confirm`.

## Textures and collision, on the CPU

```text
game-dev tool call diagnose_texture_compression --output-dir WORKSPACE --json
game-dev tool call diagnose_collision_decomposition --output-dir WORKSPACE --json
game-dev tool call prepare_texture_variant --request resize.json --confirm --output-dir WORKSPACE --json
game-dev tool call compress_texture_variant --request compression.json --confirm --output-dir WORKSPACE --json
game-dev tool call decompose_collision_mesh --request collision.json --confirm --output-dir WORKSPACE --json
game-dev tool call prepare_collision_box --request box.json --confirm --output-dir WORKSPACE --json
```

- `prepare_texture_variant` resizes the PNG and JPEG textures in a GLB
  (`modelPath`, `maxTextureSize`). It and the collision box need no other tool.
- `compress_texture_variant` makes KTX2 textures (`colorCodec` `etc1s` or
  `uastc`, `quality`) in a new GLB, from 8-bit PNG or JPEG whose use as color,
  data or normal is clear. It needs a Basis Universal program.
- `decompose_collision_mesh` makes separate convex parts of a closed, static
  mesh, with a manifest. It needs CoACD in a Python of its own. Keep the parts
  apart; the error it measures comes from samples and is no safety bound.
- Run the diagnosis first. Where the tool is missing, only that step is
  blocked: say so and link the setup of
  [Basis](https://github.com/theisegoria/game-development-studio/blob/main/docs/TEXTURE_COMPRESSION.md)
  or [CoACD](https://github.com/theisegoria/game-development-studio/blob/main/docs/coacd.md).
  Install nothing.
- Keep the source, and the receipts with the package. Neither operation shows
  that an engine imports the result or that it looks right.

## The user's tools

```text
game-dev tool list --output-dir WORKSPACE --json
game-dev tool configure blender --executable ABSOLUTE_PATH --confirm --output-dir WORKSPACE --json
game-dev doctor --workflow asset-package --output-dir WORKSPACE --json
game-dev support report --output NEW_FILE --confirm --output-dir WORKSPACE --json
```

`tool configure` (`blender`, `basisu`, `coacd-python`) and `tool clear` change the
user's settings for every project: level 3. Choosing a path installs nothing.
The support report is sent nowhere; the owner reads it before sharing it.

## Reviews

`create_asset_review` takes `candidates` (each a `name` and a `modelPath`) and
`settings`, and renders an HTML page on the CPU: turntable, wireframe, UVs,
materials and, with `"mode": "appearance"`, lit textures. Open it, describe
what it shows, and let the owner decide.

- `decide_asset_review` records the owner's decision, with their name and reason:
  level 3. `package_reviewed_asset` then packages exactly the bytes they saw; it
  wants a `license`, `unknown` where none is known.
- A changed source, setting, decoder or clip time needs a new review.
- To compare before and after, use the same settings and the same explicit
  `framing` (`center`, `extent`); equal settings alone do not give an equal
  camera.
- KTX2 textures are drawn only with `"mode": "appearance"` and
  `"decodeBasisTextures": true`, with Basis configured.
- `inspect_review_animation` lists a model's clips and draws nothing. A
  `timeline` in the settings takes 2 to 16 still samples of a clip, from PNG or
  JPEG textures only.
- What it cannot draw it reports. It is not the game's engine, and its picture is
  no approval.

## Variants for a platform

`plan_platform_preparation` lists variants, levels of detail, collision and
budgets, with the tools they need; it does not check that the tools are there.
`save_platform_preparation` saves the plan as a recipe. Levels of detail start
Blender. `validate_platform_asset` measures a file against `maxTriangles`,
`maxMaterials` and `maxTextureSize`.

## Guided workflows

The usual way to make several steps repeatable: `inspect-validate-package`,
`review-select-package` and `platform-variants`.

```text
game-dev workflow templates --output-dir WORKSPACE --json
game-dev workflow create inspect-validate-package model.glb --name NAME --license SPDX --recipe-id RECIPE --output-dir WORKSPACE --json
game-dev workflow plan RECIPE --output-dir WORKSPACE --json
game-dev workflow step RECIPE STEP --fingerprint STEP_FINGERPRINT --confirm --output-dir WORKSPACE --json
game-dev workflow review RECIPE CANDIDATE --fingerprint REVIEWED_FINGERPRINT --reviewer NAME --reason REASON --confirm --output-dir WORKSPACE --json
```

- `workflow create` plans until `--confirm` is added. It wants a licence: where
  none is known, `--license unknown`.
- Read `workflow plan` before each step: it gives the next step, its arguments
  and its `fingerprint`. One step runs at a time.
- `workflow review` is the owner's choice of a candidate (level 3) and takes the
  `reviewedFingerprint` of the finished review.
- A changed input or tool makes earlier steps invalid. A saved recipe is no
  permission for a paid step: that needs the owner's word each time.

## Recipes and families

- A recipe of your own: `save_production_recipe`, then `plan_production_recipe`
  and `run_production_step`, by the same rules.
- A step whose outcome is uncertain is not run again: read its job first.
  `reconcile_production_step` records that nothing was sent, on the owner's
  word and with evidence. `game-dev workflow recover RECIPE` frees a lock
  whose process died: level 3.
- A family, assets of one style: `create_asset_family` makes the recipe of one
  sample. Finish it, read `plan_family_approval`, show the sample, let the owner
  decide (`approve_family_sample`, level 3), then `expand_asset_family` makes the
  other recipes. Each of their paid steps needs its own word.
