import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

/** Shared smoke flow for the current empty-workspace Jobs UI. Uses disposable browser/userData state. */
export async function verifyWorkbench(page) {
  page.setDefaultTimeout(15000);
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button',{name:'Jobs',exact:true}).click();
  const parts = page.locator('.setup-row .part-name-button');
  const initialParts = await parts.count();
  await page.locator('input[type=file][multiple]').setInputFiles({
    name:'kit.svg', mimeType:'image/svg+xml',
    buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="30mm" viewBox="0 0 80 30"><path d="M0 0H30V30H0Z M8 8H12V12H8Z M40 0H70V30H40Z"/></svg>'),
  });
  const editKit = page.getByRole('button',{name:'Edit part kit.svg',exact:true});
  await editKit.waitFor();
  const outline = () => page.locator('.setup-row').filter({has:editKit}).locator('.part-thumbnail path').first().getAttribute('d');
  const original = await outline();
  await editKit.click();
  await page.getByRole('button',{name:'Left / right',exact:true}).click();
  await page.getByRole('button',{name:'Top / bottom',exact:true}).click();
  await page.getByRole('button',{name:'Done editing'}).click();
  assert.notEqual(await outline(),original);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.equal(await outline(),original);
  await page.getByRole('button',{name:'Split into parts kit.svg'}).click();
  await page.getByRole('button',{name:'Edit part kit · 2',exact:true}).waitFor();
  assert.equal(await parts.count(),initialParts + 2);
  await page.keyboard.press('Control+z');
  await page.getByRole('button',{name:'Split into parts kit.svg'}).waitFor();
  assert.equal(await parts.count(),initialParts + 1);
  await page.getByRole('button',{name:'Delete part kit.svg',exact:true}).click();
  await page.getByRole('button',{name:'New part',exact:true}).click();
  await page.getByRole('button',{name:'Rectangle',exact:true}).click();
  await page.getByRole('tab',{name:'Cuts & tabs',exact:true}).click();
  const edge = await page.locator('[data-layer="contour-hit-area"]').evaluate(path => {
    const p = path.getPointAtLength(path.getTotalLength() * .12).matrixTransform(path.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  await page.mouse.click(edge.x, edge.y);
  const tabs = page.getByRole('region', {name:'Part tabs'});
  const handles = page.locator('[data-tab-handle]');
  const initial = await handles.count();
  assert.ok(initial > 0);
  await handles.first().click();
  await tabs.getByRole('spinbutton', {name:'Tab 1 width'}).fill('0.7');
  await tabs.getByRole('spinbutton', {name:'Tab 1 location'}).fill('37');
  await tabs.getByRole('spinbutton', {name:'Tab 1 location'}).press('Enter');
  assert.equal(await handles.count(), initial);
  assert.equal(await tabs.getByRole('combobox').inputValue(), 'manual');
  await tabs.getByRole('combobox').selectOption('auto');
  await tabs.getByRole('button', {name:'Add tab', exact:true}).click();
  await page.mouse.click(edge.x, edge.y);
  await page.keyboard.press('Escape');
  assert.equal(await handles.count(), initial + 1);
  assert.equal(await handles.last().getAttribute('aria-pressed'), 'true');
  await tabs.getByRole('button', {name:`Delete tab ${initial + 1}`, exact:true}).click();
  assert.equal(await handles.count(), initial);
  await page.keyboard.press('Control+z');
  assert.equal(await handles.count(), initial + 1);
  await tabs.getByRole('button', {name:'Tab 1', exact:true}).click();
  assert.equal(await handles.first().getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Backspace');
  assert.equal(await handles.count(), initial);
  await page.getByRole('spinbutton',{name:'Contour lead-in length',exact:true}).fill('3.5');
  await page.getByRole('button',{name:'Done editing',exact:true}).click();
  // Native OS file dialogs are covered separately; feed the same job into the
  // renderer's input so this smoke test is deterministic in both runtimes.
  await page.locator('input[type=file][accept=".wam,.json"]').setInputFiles({
    name:'preset-actions.wam',mimeType:'application/json',buffer:await readFile('fixtures/posting/two-sheets.wam'),
  });
  await page.getByRole('heading',{name:'Posting verification',exact:true}).waitFor();
  const choosePreset=async()=>{
    await page.getByRole('button',{name:'Presets',exact:true}).click();
    await page.getByRole('combobox',{name:'Material family preset database',exact:true}).selectOption('Metal');
    await page.getByRole('combobox',{name:'Material class preset database',exact:true}).selectOption('Aluminum');
    await page.getByRole('combobox',{name:'Material preset database',exact:true}).selectOption({label:'6061'});
    await page.getByRole('combobox',{name:'Thickness preset database',exact:true}).selectOption('0.5080');
  };
  await choosePreset();
  await page.getByRole('combobox',{name:'Quality preset database',exact:true}).selectOption('pro-0-0.02-medium');
  await page.getByRole('button',{name:'Use preset in this job',exact:true}).click();
  await page.getByRole('button',{name:'Jobs',exact:true}).click();
  assert.ok(await page.getByRole('button',{name:'Post sheet Sheet 1',exact:true}).isEnabled());
  assert.ok(await page.getByRole('button',{name:'Post sheet Sheet 2',exact:true}).isEnabled());
  await choosePreset();
  await page.getByRole('combobox',{name:'Quality preset database',exact:true}).selectOption('pro-0-0.02-medium');
  await page.getByRole('button',{name:'Delete preset',exact:true}).click();
  await page.reload();
  await choosePreset();
  assert.equal(await page.locator('option[value="pro-0-0.02-medium"]').count(),0);
  await page.getByRole('combobox',{name:'Quality preset database',exact:true}).selectOption('pro-0-0.02-fine');
  await page.getByRole('button',{name:'Use preset in this job',exact:true}).click();
  await page.getByRole('button',{name:'Jobs',exact:true}).click();
  assert.equal(await page.getByRole('combobox',{name:'Material job',exact:true}).inputValue(),'Aluminum - 6061');
  assert.equal(await page.getByRole('combobox',{name:'Thickness job',exact:true}).inputValue(),'0.5080');
}
