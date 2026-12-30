import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { runAgent } from '../review/agent.ts';
import { MODELS } from '../review/plan.ts';
import { DEFAULT_JEV_MODEL } from '../jev/transport.ts';
import { checkSuggestions } from './check.ts';
import { score } from './score.ts';
import { CrosswalkInput } from './standards.ts';
import { suggestReplacements } from './suggest.ts';

const USAGE = `Usage: npm run crosswalk -- --input <file> --output <file> [options]

Suggests the current standard that replaces each unmatched retired standard. Every suggestion needs a person's approval.

  --input        JSON with the retired standards, the current standards and the guids that need a match
  --output       where to write the suggestions as JSON
  --answers      JSON of known replacements per retired guid. Prints how many suggestions agree with it
  --model        the Claude model (default ${MODELS.opus})
  --batch-size   retired standards per Claude session (default 25)
  --concurrency  Claude sessions at once (default 3)

Claude runs on the local Claude Code login, or CLAUDE_CODE_OAUTH_TOKEN. With TYPESAFE_API_KEY, Jev adds the
probability that each match teaches the same thing.`;

const { values } = parseArgs({
    options: {
        input: { type: 'string' },
        output: { type: 'string' },
        answers: { type: 'string' },
        model: { type: 'string', default: MODELS.opus },
        'batch-size': { type: 'string', default: '25' },
        concurrency: { type: 'string', default: '3' },
        help: { type: 'boolean', default: false },
    },
});

if (values.help || values.input === undefined || values.output === undefined) {
    console.log(USAGE);
    process.exit(values.help ? 0 : 2);
}

const count = z.coerce.number().int().positive();
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const input = CrosswalkInput.parse(readJson(values.input));
const result = await suggestReplacements(input, {
    runAgent,
    model: values.model,
    effort: 'medium',
    batchSize: count.parse(values['batch-size']),
    concurrency: count.parse(values.concurrency),
    maxBudgetUsd: 3,
    onBatch: (done, total) => console.error(`${done} of ${total} batches`),
    onError: (error) => console.error(error.message),
});
const apiKey = process.env['TYPESAFE_API_KEY'];
const checked =
    apiKey === undefined ? undefined : await checkSuggestions(result.suggestions, input, { apiKey, model: DEFAULT_JEV_MODEL }, 5);
for (const error of new Set(checked?.errors)) console.error(`Jev: ${error}`);
const suggestions = checked?.suggestions ?? result.suggestions;
writeFileSync(values.output, JSON.stringify({ crosswalk: input.crosswalk, model: values.model, suggestions, unanswered: result.unanswered }, null, 2));

const matched = result.suggestions.filter(({ replacements }) => replacements.length > 0).length;
const costUsd = result.agents.reduce((sum, { costUsd }) => sum + costUsd, 0);
console.log(
    `${matched} matched, ${result.suggestions.length - matched} with no replacement, ${result.unanswered.length} unanswered, $${costUsd.toFixed(2)}`,
);
if (result.stoppedBy !== undefined) {
    console.error(`Stopped early, and saved what was finished: ${result.stoppedBy.message}`);
    process.exitCode = 1;
}
if (values.answers !== undefined) {
    const answers = z.record(z.string(), z.array(z.string())).parse(readJson(values.answers));
    console.log(JSON.stringify(score(result.suggestions, answers), null, 2));
}
