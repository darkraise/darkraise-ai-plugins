// The pane's icons (plan 2026-12-23-0010-cockpit-layout, D1). An icon says what
// a thing is; the marks that say how it stands (✓ ▸ ● × ▲ …) are the same in
// every set and are written where they are drawn.

/** A picture that any terminal draws, in two cells; the sign of a Nerd Font, which the owner has to install; a shape of the terminal's own font. */
export const SETS = ['picture', 'nerd', 'plain'];

/** Each icon by its name: its sign in every one of SETS, then what it stands for. */
export const ICONS = {
  account: ['👤', '\uf007', '◉', 'Account'],
  context: ['🧠', '\uf0e4', '◔', 'Context'],
  shells: ['💻', '\uf120', '$', 'Shells'],
  watch: ['👀', '\uf06e', '◦', 'Watch'],
  agents: ['🤖', '\uf0c0', 'Σ', 'Agents'],
  plans: ['📋', '\uf0ea', '◆', 'Plan'],
  repo: ['📦', '\uf1b2', '⬢', 'Repository'],
  run: ['🚀', '\uf135', '●', 'Auto run'],
  wait: ['⏳', '\uf252', '◷', 'Waiting, time left'],
  effort: ['⚡', '\uf0e7', '▲', 'Effort'],
  remote: ['📡', '\uf1eb', '◎', 'Remote Control'],
  branch: ['🌿', '\uf126', '▸', 'Branch'],
  design: ['📐', '\uf040', '◇', 'Design not planned'],
  path: ['📁', '\uf07b', '▤', 'Folder'],
  gate: ['🚦', '\uf132', '■', 'Gates'],
  tree: ['🌳', '\uf1bb', '⌂', 'Worktree'],
  note: ['📝', '\uf249', '→', 'Handoff note'],
  defer: ['📌', '\uf08d', '▪', 'Deferred items'],
  land: ['🔀', '\uf074', '⇡', 'How the branch lands'],
  need: ['🔔', '\uf0f3', '▲', 'Needs you'],
  ok: ['✅', '\uf00c', '✓', 'Finished'],
  bad: ['❌', '\uf00d', '×', 'Failed'],
  cache: ['🔥', '\uf06d', '◈', 'Cache kept warm'],
};

/** The signs of one set by their names. The functions of a view take it last. */
export const iconsOf = (set = 'picture') => name => ICONS[name][SETS.indexOf(set)];

/** The set that a surface draws of the picked one: the app has a font of its own, where the signs of a Nerd Font are boxes (plan 2026-12-23-0011-cockpit-desktop, D8). */
export const setOn = (isDesktop, set = 'picture') => (isDesktop && set === 'nerd' ? 'picture' : set);
