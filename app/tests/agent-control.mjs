#!/usr/bin/env node
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChromium, launchChrome, addPasskey } from './lib.mjs';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { overnightQueue } from '../../brain/src/jobs/overnight.ts';
import { createAgentControl } from '../../brain/src/agent-control.ts';
import { startServer } from '../../brain/src/server.ts';

const dir = await mkdtemp(join(tmpdir(), 'helios-agent-control-ui-'));
const appDir = join(dir, 'app');
let browser, server;
try {
  execFileSync('python3', [fileURLToPath(new URL('../assemble.py', import.meta.url)), '--out', join(appDir, 'index.html')]);
  const vault = new Vault(join(dir, 'vault', 'Helios'));
  await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(':memory:'), control = await createAgentControl(dir, log);
  const parent = 'job-00000000-0000-0000-0000-000000000001', child = 'job-00000000-0000-0000-0000-000000000002';
  const row = { type: 'run', by: 'Builder', title: 'Assemble the checkout', agent: 'builder', jobId: parent, tool: 'codex', model: 'mini', proj: 'Shop' };
  await log.append({ ...row, outcome: 'run', execution: { requester: 'Daniel' } });
  await log.append({ ...row, outcome: 'done', execution: { passed: 1, toolSteps: 2, usage: { input: 100, output: 25, costUsd: 0.24 }, routeReason: 'Owner selected Codex' } });
  await log.append({ ...row, title: 'Inspect tests', by: 'Reviewer', agent: 'reviewer', jobId: child, outcome: 'run',
    execution: { requester: 'Builder', parent } });
  await index.rebuild(vault, log);
  control.bind({ cancelJob: async id => {
    if (id !== child) return false;
    await log.append({ ...row, jobId: child, title: 'Inspect tests', by: 'Reviewer', agent: 'reviewer', outcome: 'cancel' });
    return true;
  }, resumeJob: async () => false });
  const overnight = await overnightQueue({dataDir:dir,now:Date.now,
    choices:async()=>[{agent:'builder',label:'Builder',tool:'codex',model:'mini',fingerprint:'builder-fixture'},
      {agent:'scout',label:'Scout',tool:'codex',model:'mini',fingerprint:'scout-fixture'}],
    cancel:async()=>false,start:async()=>{ throw Error('Unexpected start'); },recommend:control.recommend});
  server = await startServer({ config: { vault: join(dir, 'vault'), root: vault.root, port: 0, dataDir: join(dir, 'data'), owner: '', hosts: [] },
    vault, index, log, policy: createPolicy(log), agentControl: control, overnight, appDir, probe: async () => true });
  const anonymous = await fetch(server.url + '/api/agent-control');
  assert.equal(anonymous.status, 401);
  browser = await launchChrome(await loadChromium());
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/^https:\/\/fonts\./, route => route.abort());
  await addPasskey(await context.newCDPSession(page));
  await page.goto(server.url + '/#/agents/control');
  await page.locator('.signin-go').click();
  await page.getByRole('heading', { name: 'Agent command center' }).waitFor();
  const main = page.locator('.view-control');
  const statusFilter = main.getByRole('combobox', { name: 'Status' });
  await statusFilter.click();
  await page.getByRole('option', { name: 'Completed', exact: true }).click();
  assert.equal(await main.getByRole('button', { name: 'Inspect Assemble the checkout by Builder' }).count(), 1);
  assert.equal(await main.getByRole('button', { name: 'Inspect Inspect tests by Reviewer' }).count(), 0);
  await main.getByRole('button', { name: 'Inspect Assemble the checkout by Builder' }).press('Enter');
  await main.getByText('100 / 25', { exact: true }).waitFor();
  await main.getByText('$0.24', { exact: true }).waitFor();
  await main.getByText('Owner selected Codex', { exact: true }).waitFor();

  await statusFilter.click();
  await page.getByRole('option', { name: 'Active', exact: true }).click();
  const inspect = main.getByRole('button', { name: 'Inspect Inspect tests by Reviewer' });
  await inspect.press('Enter');
  const stop = main.getByRole('button', { name: 'Stop job', exact: true });
  await stop.press('Enter');
  const stopPrompt = page.getByRole('alertdialog', { name: 'Stop this job?' });
  await stopPrompt.waitFor();
  await page.keyboard.press('Escape');
  await stopPrompt.waitFor({ state: 'hidden' });
  assert.equal(await stop.evaluate(el => el === document.activeElement), true);
  await stop.click();
  await stopPrompt.getByRole('button', { name: 'Confirm stop' }).click();
  await main.getByRole('status').filter({ hasText: 'Job stopped.' }).waitFor();

  const crew = main.getByRole('textbox', { name: 'Active crew jobs' });
  await crew.fill('2');
  await crew.press('Tab');
  await main.getByRole('button', { name: 'Save execution limits' }).click();
  await main.getByRole('status').filter({ hasText: 'Execution limits saved.' }).waitFor();
  assert.equal(control.limits().crew, 2);

  for (const width of [320, 390, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await main.evaluate(region => region.scrollWidth <= region.clientWidth + 1), 'command center fits ' + width + ' px');
    if (width !== 320) continue;
    // The ranking table is wider than a small phone, so it scrolls by itself, with the keyboard too.
    const ranking = main.getByRole('region', { name: 'Agent ranking', exact: true });
    await ranking.focus();
    assert.ok(await ranking.evaluate(n => n === document.activeElement && n.scrollWidth > n.clientWidth), 'the ranking scrolls from the keyboard');
  }
  for (let i=0;i<5;i++) {
    const task = {...row,jobId:'job-'+randomUUID(),agent:'scout',by:'Scout',title:'Implement keyboard controls'};
    await log.append({...task,outcome:'run'});
    await log.append({...task,outcome:'done'});
    await log.append({type:'job.review',jobId:task.jobId,review:'accepted',detail:'Verified the controls',title:'Job review'});
  }
  await page.goto(server.url+'/#/briefing/overnight');
  const chooser = page.getByRole('button',{name:'Choose using review history'});
  const assignee = page.getByRole('combobox',{name:'Assign to',exact:true});
  const editor = page.getByRole('textbox',{name:'Task',exact:true});
  await editor.fill('Implement new form controls');
  await page.waitForFunction(() => customElements.get('ui-collapsible') && customElements.get('ui-collapsible-trigger'));   // a press before then does nothing
  await chooser.press('Enter');
  await page.getByText('5 of 5 accepted · codex / mini',{exact:true}).waitFor();
  const recommended = page.getByRole('button',{name:'Choose Scout for implementation',exact:true});
  assert.equal(await assignee.evaluate(n=>n.closest('ui-select').value),'builder');
  assert.equal(overnight.list().length,0);
  await recommended.press('Enter');
  await page.waitForFunction(()=>document.querySelector('ui-select[name="assignee"]')?.value==='scout');
  await assignee.and(page.locator(':focus')).waitFor();
  assert.equal(await editor.inputValue(),'Implement new form controls');
  assert.equal(overnight.list().length,0,'choosing a recommendation never schedules work');
  assert.equal(await assignee.evaluate(n=>n.closest('ui-select').api.setValue('builder',{source:'agent'})),true);
  assert.equal(await assignee.evaluate(n=>n.closest('ui-select').api.setValue('scout',{source:'agent'})),true);
  await page.getByRole('button',{name:'Schedule task',exact:true}).click();
  await page.getByText('Task scheduled.',{exact:true}).waitFor();
  assert.equal(overnight.list()[0]?.agent,'scout');
  assert.deepEqual(errors, []);
  console.log('PASS agent command center filters, cancellation, focus, limits, reviewed assignment choice and seven viewport widths');
} finally {
  await browser?.close();
  await server?.close();
  await rm(dir, { recursive: true, force: true });
}
