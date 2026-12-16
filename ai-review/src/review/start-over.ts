import { z } from 'zod';
import { SUMMARY_MARKER } from './state.ts';

export const START_OVER_TASK = 'Start the AI review over from round 1';
export const START_OVER_BOX = `- [ ] ${START_OVER_TASK}`;
const TICKED = new RegExp(`^- \\[[xX]\\] ${START_OVER_TASK}$`, 'm');

const SummaryEdit = z.object({
    action: z.literal('edited'),
    issue: z.object({ number: z.number().int().positive(), pull_request: z.object({}) }),
    comment: z.object({ id: z.number().int(), body: z.string(), user: z.object({ type: z.literal('Bot') }) }),
    changes: z.object({ body: z.object({ from: z.string() }) }),
    sender: z.object({ login: z.string().min(1), type: z.literal('User') }),
});

export type StartOverRequest = { number: number; commentId: number; body: string; sender: string };

export function startOverRequest(payload: unknown): StartOverRequest | undefined {
    const edit = SummaryEdit.safeParse(payload);
    if (!edit.success) return undefined;
    const { issue, comment, changes, sender } = edit.data;
    if (!comment.body.startsWith(SUMMARY_MARKER) || !TICKED.test(comment.body) || TICKED.test(changes.body.from)) return undefined;
    return { number: issue.number, commentId: comment.id, body: comment.body, sender: sender.login };
}

export const untick = (body: string): string => body.replace(TICKED, START_OVER_BOX);
