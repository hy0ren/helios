// Stands in for claude/codex/opencode under sudo: prints a fixture stream, or hangs until killed.
const scenario = process.argv[2], ws = process.argv[3];
if (scenario === 'missing') process.exit(127); // sh's exit when the program it was to exec isn't there
const out = o => process.stdout.write(JSON.stringify(o) + '\n');
const tool = (name, input) => out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: name, name, input }] } });
out({ type: 'system', subtype: 'init', session_id: 's1' });
tool('Edit', { file_path: `${ws}/notes/prices.md`, old_string: 'a', new_string: 'b' });
if (scenario === 'hang') setInterval(() => {}, 1000);
else {
  tool('Bash', { command: scenario === 'leak' ? 'echo sk-test-token' : 'npm test' });
  const result = { type: 'result', subtype: 'success', is_error: false, result: scenario === 'leak' ? 'It is sk-test-token' : 'Priced 3 brands.' };
  if (scenario === 'unterminated') process.stdout.write(JSON.stringify(result)); // last line, no trailing newline
  else out(result);
}
