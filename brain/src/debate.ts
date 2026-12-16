import { validModelName } from './models.ts';

const providers = { gpt: 'Codex', claude: 'Claude', gemini: 'Antigravity', local: 'Local general', coder: 'Local coder' } as const;
export type Reviewer = string;
export function panel(text: string) {
  if (!/^\s*\/debate(?:\s|$)/i.test(text)) return;
  const match = /^\s*\/debate\s+(\S+)\s+([\s\S]+)$/i.exec(text.trim());
  if (!match) throw new Error('Choose reviewers and add a request after /debate.');
  const names = match[1].split('+').map(name => name.replace(/^[^:]+/, key => key.toLowerCase()));
  const choices = names.map(name => {
    const [key, ...parts] = name.split(':');
    if (!Object.hasOwn(providers, key) || (parts.length && !validModelName(parts.join(':'))))
      throw new Error('Choose a chat model from the /debate picker.');
    return providers[key as keyof typeof providers];
  });
  if (names.length < 2 || names.length > 3 || new Set(names).size !== names.length)
    throw new Error('Choose two or three different chat models.');
  const request = match[2];
  if (/^--slides$/i.test(request)) throw new Error('Add a presentation request after --slides.');
  const localOnly = choices.every(choice => choice.startsWith('Local'));
  return { names, choices, localOnly, slides: /^--slides\s+/i.test(request) };
}

export async function* debate(names: Reviewer[], ask: (name: Reviewer, task: string) => Promise<string>, slides: boolean) {
  const all = (task: string) => Promise.all(names.map(async name => ({ name, text: await ask(name, task) })));
  const format = slides ? 'Write only slide content. Begin each slide with # Title followed by up to five short lines. No preamble.' :
    'Return only the finished deliverable in chat, without review commentary or claims about saving files.';
  yield { progress: 'Drafting independently' };
  const drafts = await all('Independently draft the requested work. Check it against the request. ' + format);
  yield { progress: 'Comparing peers’ drafts' };
  const critiques = await all('PEER REVIEW. Compare every draft against the request. Identify the strongest answer and why. Challenge weaknesses in your own and other drafts and suggest concrete improvements in under 150 words.\n' + JSON.stringify(drafts));
  const discussion = (heading: string, replies: {name: string; text: string}[]) =>
    '**' + heading + '**\n\n' + replies.map(r => '`' + r.name + '` — ' + r.text.slice(0, 1600)).join('\n\n') + '\n\n';
  let material = JSON.stringify({ drafts, critiques });
  let previous: { name: Reviewer; text: string }[] = [];
  for (let round = 1; round <= 3; round++) {
    const editor = names[(round - 1) % names.length];
    yield { progress: editor + ' revising · round ' + round, discussion: round === 1 ? discussion('Peer reviews', critiques) : undefined };
    const candidate = await ask(editor,
      'Compare these proposals and objections. Resolve disagreements on their merits, correct errors and produce one complete version. ' + format + '\n' + material);
    yield { progress: 'Checking the same version · round ' + round };
    const votes = await all('VERDICT. The candidate must meet this requirement: ' + JSON.stringify(format) + '\nRecheck the candidate against the original request, your own work and peer feedback. Challenge factual errors, omissions and format issues. Reply exactly APPROVE only if highly satisfied with this exact version. Otherwise reply REVISE: followed by concrete fixes in under 100 words.\n' +
      JSON.stringify({ drafts, critiques, previous, candidate }));
    yield { progress: 'Review complete · round ' + round, discussion: discussion('Round ' + round + ' · edited by ' + editor, votes) };
    const dissent = votes.filter(v => v.text !== 'APPROVE');
    if (!dissent.length || round === 3) {
      const status = dissent.length ? 'No consensus' : 'Unanimous approval';
      const issues = dissent.map(v => v.name + ' — ' + v.text.slice(0, 600)).join('\n\n');
      yield { candidate, approved: !dissent.length, issues, status: status + ' · ' + round + (round === 1 ? ' round' : ' rounds') };
      return;
    }
    previous = votes;
    material = JSON.stringify({ candidate, critiques, votes });
  }
}
