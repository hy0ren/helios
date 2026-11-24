// Stands in for claude under sudo in app tests: reads the prompt from stdin, talks to the brain's agent API with its
// job token (as helios-mcp would), and prints a Claude stream-json transcript.
let prompt = '';
for await (const c of process.stdin) prompt += c;
const out = o => process.stdout.write(JSON.stringify(o) + '\n');
const step = (name, input) => out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: name, name, input }] } });
const call = (tool, body) => fetch(`${process.env.HELIOS_URL}/api/agent/${tool}`, { method: 'POST', headers: { authorization: `Job ${process.env.HELIOS_JOB_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
step('WebSearch', { query: 'streetwear price ladders' });
if (/hosts file/.test(prompt)) {
  step('Write', { file_path: '/etc/hosts' });
  const answer = await call('approve', { tool_name: 'Write', input: { file_path: '/etc/hosts', content: '127.0.0.1 helios' } });
  if (answer.behavior !== 'allow') { out({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Daniel said no.' }); process.exit(0); }
  step('Edit', { file_path: '/etc/hosts' });
}
if (/save a note/.test(prompt)) {
  const saved = await call('vault_write', { path: `Projects/scout-${Date.now()}.md`, body: 'A note.' });
  if (saved.status !== 'ok') { out({ type: 'result', subtype: 'error_during_execution', is_error: true, result: saved.reason ?? saved.status }); process.exit(0); }
}
if (/Helios Comms/.test(prompt) && /spawn a helper/.test(prompt)) {
  const sub = await call('comms_spawn', { role: 'researcher', task: 'look it up' });
  out({ type: 'result', subtype: 'success', is_error: false, result: `Helper says: ${sub.answer ?? sub.reason}` }); process.exit(0);
}
if (/wait around/.test(prompt)) setInterval(() => {}, 1000);
else out({ type: 'result', subtype: 'success', is_error: false, result: 'Done.' });
