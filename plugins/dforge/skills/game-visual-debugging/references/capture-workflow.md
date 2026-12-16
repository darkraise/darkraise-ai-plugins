# Capture and comparison

`WORKSPACE` is the folder SKILL.md describes; `RUN` is a run id in it or a
path. Take paths from the JSON a command returns, never from memory.

## First capture, with no game

The CLI's sample needs Node alone: no compiler, Blender, credential or GPU.
Without `--confirm` the first command only plans; the folder must be new.

```text
game-dev doctor --output-dir WORKSPACE --json
game-dev adapter sample --project NEW_FOLDER --output-dir WORKSPACE --confirm --json
game-dev scenario run capture --project NEW_FOLDER --output-dir WORKSPACE --confirm --json
```

Capture twice before comparing. Its pictures and timings are synthetic: they
prove that the tool works, nothing about a renderer.

## Adapter and scenarios

```text
game-dev adapter inspect --project PROJECT --output-dir WORKSPACE --json
game-dev adapter templates --output-dir WORKSPACE --json
game-dev adapter install TEMPLATE_ID --project PROJECT --output-dir WORKSPACE --json
game-dev scenario list --project PROJECT --output-dir WORKSPACE --json
game-dev scenario plan SCENARIO --project PROJECT --request params.json --output-dir WORKSPACE --json
game-dev scenario run SCENARIO --project PROJECT --request params.json --output-dir WORKSPACE --confirm --json
```

`adapter install` plans until `--confirm` is added, writes
`.game-dev/adapter.json` alone and runs nothing. Add `--allow-gpu` or
`--allow-performance` only for a plan that requires it; a missing flag stops
the run before the project's code starts.

### A game without an adapter

The templates are the sample and one for a single game; there is none for Unity
or Godot. The game gets its own, usually as the first phase of its plan:

- a small Node script in the project, declared as the scenario's command with
  `"runtime": "node"` (Windows needs that; a shell script does not start);
- it reads `GAME_DEV_RUN_DIR`, `GAME_DEV_RUN_ID`, `GAME_DEV_ADAPTER_ID` and
  `GAME_DEV_SCENARIO_ID` from its environment;
- it copies the pictures and timings the engine made into that folder and
  writes `capture.json` beside them, last. It fails when one is missing.

It need not start the engine, but then the engine has to render again before
each run: sealing an old picture says nothing about today's code. Give scene,
camera, seed and resolution fixed values. The contract is `docs/adapters.md` in
the CLI's own package, `@theisegoria/game-development-studio` in the
`node_modules` beside the `game-dev` launcher; `adapters/generic-sample/` there
is a working one, with the `runtime` field that the document leaves out.

An engine in C, C++, Rust or Swift can compile in the probe instead, which
writes valid captures, diagnostics and spans. It plans until `--confirm`:

```text
game-dev probe install --project PROJECT --output-dir WORKSPACE --json
```

## Verify and look

```text
game-dev capture list --output-dir WORKSPACE --json
game-dev capture verify RUN --output-dir WORKSPACE --json
game-dev capture diagnostics RUN --baseline GOOD_RUN --output-dir WORKSPACE --json
game-dev visual analyze RUN --output-dir WORKSPACE --json
game-dev visual sequence RUN --output NEW_FOLDER --output-dir WORKSPACE --json
```

- `capture diagnostics` groups validation errors by message and shows what is
  new since the baseline: often the shortest way to the line at fault. An empty
  list means only that nothing was recorded.
- `visual sequence` finds flicker, popping and uneven frame pacing inside one
  run. Flicker needs three frames or more.

What each kind of picture tells:

- `color`: the final picture, luminance and edges.
- `depth`: visibility, clipping, camera, draw order.
- `normal`: transforms, tangent space, lighting input.
- `object_id`: which object, and whether it is drawn at all.
- `material_id`: which material or shading path.
- `motion`: reprojection and velocity.
- `overdraw`: fill rate, transparency, things drawn twice.

They are signs, not conclusions.

## Compare

```text
game-dev visual compare BASELINE CANDIDATE --threshold 0 --output NEW_FOLDER --output-dir WORKSPACE --json
game-dev visual compare BASELINE CANDIDATE --aa-tolerance 1 --output-dir WORKSPACE --json
game-dev visual stability RUN_A RUN_B --output NEW_FOLDER --output-dir WORKSPACE --json
game-dev visual compare BASELINE CANDIDATE --noise-floor NEW_FOLDER/stability.json --output-dir WORKSPACE --json
```

- `--output` must be a new folder; it gets heatmaps and `comparison.json`. Open
  the heatmaps.
- `--aa-tolerance 1` is for a real renderer, where anti-aliasing moves edges by
  a pixel. Use 0 for a software rasterizer, which repeats exactly.
- `visual stability` measures how far runs of unchanged code differ. Given as
  `--noise-floor`, a comparison reports only what goes beyond that.
- `identical` and `within-tolerance` differ: the second has pixels that changed,
  none by more than the threshold.

Compare only runs with the same scene, camera, seed, resolution, renderer mode
and adapter scenario. Where one differs, call the result exploratory, not a
regression verdict.

## Which commit changed it

```text
game-dev bisect plan SCENARIO GOOD_REF BAD_REF --project PROJECT --criterion criterion.json --output-dir WORKSPACE --json
game-dev bisect run SCENARIO GOOD_REF BAD_REF --project PROJECT --criterion criterion.json --output-dir WORKSPACE --confirm --json
```

`criterion.json` is `{"kind": "visual", "threshold": 0}`, or
`{"kind": "metric", "metric": "render.frame_time", "above": 16}`. Each commit is
checked out in a temporary worktree, built with the adapter's `build` and
captured; one that does not build is skipped. On Windows `build` has to be a
program Windows starts by itself, not a script.

## A live session

```text
game-dev session run SCENARIO --project PROJECT --script steps.json --output-dir WORKSPACE --confirm --json
```

The steps are a JSON array of `snapshot`, `query`, `pause`, `resume` and `step`
(`{"op": "query", "query": "object 7"}`), for an engine with the probe compiled
in. A session helps to find a defect and is never evidence; prove it with a
sealed run. Version 1.5.1 cannot open one on Windows.
