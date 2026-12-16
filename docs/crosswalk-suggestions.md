# Crosswalk suggestions

When a set of education standards is revised, each retired standard needs a pointer to the current standard that replaced it. This tool suggests those pointers with Claude and scores them with Jev. It never approves one: a person reviews every suggestion.

It runs from a checkout of this repository, not as a GitHub Action.

## Run it

```bash
cd ai-review
npm ci
TYPESAFE_API_KEY=... npm run crosswalk -- --input gaps.json --output suggestions.json
```

Claude runs on the local Claude Code login, or `CLAUDE_CODE_OAUTH_TOKEN`. Without `TYPESAFE_API_KEY`, Jev is skipped and the suggestions have no `probabilities`.

| Option | Meaning |
| --- | --- |
| `--input` | The file that describes the two editions. See [Input](#input). |
| `--output` | Where to write the suggestions. |
| `--answers` | A JSON object of known replacements per retired guid. The tool prints how many suggestions agree with it. |
| `--model` | The Claude model. |
| `--batch-size` | Retired standards per Claude session. The default is 25. |
| `--concurrency` | Claude sessions at once. The default is 3. |

## Input

```json
{
	"crosswalk": 12,
	"retired": [{ "guid": "r1", "parent": null, "section": "Grade 4", "label": null, "number": "1.A", "text": "Name the parts of a plant." }],
	"current": [{ "guid": "c1", "parent": null, "section": "Grades 3-5", "label": null, "number": "2.B", "text": "Identify plant parts.", "selectable": true }],
	"unmatched": ["r1"]
}
```

- `retired` and `current` hold each edition in outline order. Include the headings, because a short standard means little without the lines above it.
- `unmatched` lists the retired guids that need a suggestion.
- `selectable: false` marks a current line that Claude reads for context and can never pick.
- `crosswalk` is copied to the output.

## Output

Each suggestion has the `retired` guid and these fields:

| Field | Meaning |
| --- | --- |
| `replacements` | Zero to three current guids, the closest first. Empty when nothing replaces the standard. |
| `fit` | `close` when the replacements state the same concept and skill, `partial` when they are broader, narrower, or cover only part of it, `none` when there is no replacement. |
| `reason` | One sentence for the reviewer. |
| `probabilities` | For each replacement, Jev's probability that both standards are about the same specific concept. `null` when Jev failed. |

`unanswered` lists the standards without an answer. Either Claude skipped them twice, no current section lines up with theirs, or the run stopped early. When Claude reaches its usage limit, the tool saves what is finished and exits with code 1.

## How it works

1. **Line up the sections.** Claude matches each retired section to the current sections that could replace it, such as Grade 4 to Grades 3-5.
2. **Match.** Claude reads the matching sections of the current edition and answers for a batch of retired standards. The code discards an answer that names a line it did not offer, and asks again.
3. **Score.** Jev reads each pair on its own, without seeing Claude's answer or reason.

## Check the quality

Score the tool on standards whose replacements you already know before you trust it on a new subject. Leave out the standards whose text did not change, because they are easy and raise the score.

```bash
npm run crosswalk -- --input known.json --output out.json --answers answers.json
```
