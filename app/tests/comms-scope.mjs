import assert from 'node:assert/strict';
import { fixture } from './support/fixture.mjs';

await fixture(async ({ page }) => {
  const project = await page.evaluate(async () => {
    return Helios.call('POST', '/api/projects', { name: 'Scope fixture' });
  });
  await page.waitForFunction(id => Helios.data.list('projects').some(p => p.id === id), project.id);
  await page.evaluate(() => Helios.navigate('comms', 'dm-helios'));
  const scope = page.getByRole('combobox', { name: 'Memory scope' });
  await scope.focus(); await scope.press('Enter');
  await page.getByRole('option', { name: 'Scope fixture', exact: true }).click();
  const composer = page.locator('.cm-compose textarea');
  await composer.fill('remember Deploy: Run fixture checks');
  await page.locator('.cm-compose .cm-send').click();
  await page.locator('.cm-log').getByText('Memory saved locally. Review it in Memory.', { exact: true }).waitFor();
  const memories = await page.evaluate(() => Helios.call('GET', '/api/memory'));
  assert.equal(memories.find(m => m.topic === 'Deploy')?.scope, 'project:' + project.id);
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.locator('.sec-comms').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.evaluate(() => Helios.navigate('comms', 'dm-muse'));
  assert.equal(await page.getByRole('combobox', { name: 'Memory scope' }).count(), 0);
  console.log('Comms project memory scope and narrow layout passed');
});
