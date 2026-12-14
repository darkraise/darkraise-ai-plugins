export const meta = {
  name: 'plan-panel',
  description: 'dflow plan panel: one reviewer per lens records findings on the plan, then one judge rules each confirmed or refuted',
  whenToUse: 'Step 5 of the dflow plan skill, once `dflow plan check` reports no problems and before the owner approves',
  phases: [
    { title: 'Lenses', detail: 'one reviewer per required lens, in parallel', model: 'opus' },
    { title: 'Judge', detail: 'one judge rules every recorded finding', model: 'opus' },
  ],
}

const input = args || {}
// The reviewers run in the project, so the lens texts are named by a path
// they can open: the plan skill passes it.
if (!input.plan || !input.panel || !Array.isArray(input.lenses) || !input.lenses.length) {
  throw new Error('plan-panel needs args: { plan: "<plan path>", panel: "<path of the plan skill\'s panel.md>", lenses: ["requirements", "design", …] }')
}

const SUMMARY = {
  type: 'object',
  properties: {
    recorded: { type: 'array', items: { type: 'string' }, description: 'ids of the findings recorded, such as F1' },
  },
  required: ['recorded'],
}

const VERDICTS = {
  type: 'object',
  properties: {
    confirmed: { type: 'array', items: { type: 'string' } },
    refuted: { type: 'array', items: { type: 'string' } },
  },
  required: ['confirmed', 'refuted'],
}

phase('Lenses')
const results = await parallel(input.lenses.map(lens => () => agent(
  `Review the plan document at ${input.plan} through one lens. Read the heading \`## ${lens}\` of ${input.panel}: it says what this lens asks. Read the plan and the code it names; edit nothing. Record each finding against the plan's path and line with \`dflow review add --file ${input.plan} --line <n> --severity blocking|should|nit --claim "<…>" --breaks "<…>" --quote "<exact plan text>" --lens ${lens}\`, or with --cmd when a command shows it. Return the ids you recorded.`,
  { label: `lens:${lens}`, phase: 'Lenses', agentType: 'dflow:reviewer', model: 'opus', effort: 'high', schema: SUMMARY },
)))

// A reviewer that failed comes back as null: its lens did not run, and the
// session records only the lenses that did.
const missingLenses = input.lenses.filter((lens, index) => !results[index])
const lenses = input.lenses.filter((lens, index) => results[index])
if (missingLenses.length) log(`Not reviewed: the ${missingLenses.join(', ')} lens did not run. Run it again before recording the panel.`)

const recorded = results.filter(Boolean).flatMap(result => result.recorded)
if (!recorded.length) {
  return { complete: missingLenses.length === 0, lenses, missingLenses, recorded: [], confirmed: [], refuted: [] }
}

phase('Judge')
const verdicts = await agent(
  `Findings ${recorded.join(', ')} were recorded against the plan at ${input.plan}. Read them with \`dflow review list\`, and read each against the plan and the code it names. Merge duplicates: refute the later one as a duplicate. Rule each with \`dflow review judge <id> confirmed\` or \`dflow review judge <id> refuted "<why it does not hold>"\`. Refute only what you can show is wrong; when you cannot tell, confirm. Record no finding of your own.`,
  { label: 'judge', phase: 'Judge', agentType: 'dflow:reviewer', model: 'opus', effort: 'high', schema: VERDICTS },
)

if (!verdicts) log('Not judged: the judge did not run. Run it again before recording the panel.')

return {
  complete: missingLenses.length === 0 && Boolean(verdicts),
  lenses,
  missingLenses,
  recorded,
  confirmed: verdicts ? verdicts.confirmed : [],
  refuted: verdicts ? verdicts.refuted : [],
}
