// Browser verification of served Vite and Expo Web clients. No secrets in output.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'apps/web/package.json'));
const puppeteer = require('puppeteer-core');
const accounts = JSON.parse(fs.readFileSync(path.join(root, 'scratch/local-test-accounts.json'), 'utf8'));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--disable-background-networking', '--disable-component-update'], timeout: 60000 });
const findings = [];
const blocked = new Set();
let debugPage;
try {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (['data:', 'blob:', 'about:'].includes(url.protocol) || ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return request.continue();
    blocked.add(url.hostname); return request.abort();
  });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded', timeout: 120000 });
  for (const gender of ['female', 'male']) {
    const result = await page.evaluate(async ({ email, password }) => {
      const { supabase } = await import('/src/lib/supabase.ts');
      const { resolveBackendApiUrl } = await import('/src/config/apiConfig.ts');
      if (supabase.supabaseUrl !== 'http://127.0.0.1:54321' || resolveBackendApiUrl() !== 'http://127.0.0.1:8000/api') throw Error('Non-local web target');
      await supabase.auth.signOut();
      const login = await supabase.auth.signInWithPassword({ email, password });
      if (login.error) throw Error('Web SDK password login failed');
      const profile = await supabase.from('profiles').select('id,gender,pathway');
      const module = profile.data?.[0]?.gender === 'male' ? 'male_hypogonadism' : 'female_pcos';
      const response = await fetch(resolveBackendApiUrl() + '/v1/intelligence/lifestyle-recommendations/?module=' + module, { headers: { Authorization: 'Bearer ' + login.data.session.access_token } });
      const rec = await response.json();
      return { status: response.status, pathway: rec.pathway, ownerMatches: rec.user_id === login.data.user.id, profileCount: profile.data?.length };
    }, { email: accounts[gender].email, password: accounts[gender].password });
    assert.equal(result.status, 200); assert.equal(result.ownerMatches, true); assert.equal(result.profileCount, 1);
    assert.equal(result.pathway, gender === 'male' ? 'male_hypogonadism' : 'female_pcos');
    findings.push(`Vite ${gender}: actual browser SDK login, profile isolation, authenticated Django recommendation`);
    console.log('PASS:', findings.at(-1));
  }
  for (const gender of ['female', 'male']) {
  const context = await browser.createBrowserContext();
  const mobile = await context.newPage();
  debugPage = mobile;
  mobile.on('dialog', dialog => dialog.accept());
  await mobile.setRequestInterception(true);
  mobile.on('request', request => {
    const url = new URL(request.url());
    if (['data:', 'blob:', 'about:'].includes(url.protocol) || ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return request.continue();
    blocked.add(url.hostname); return request.abort();
  });
  await mobile.setViewport({ width: 390, height: 844 });
  await mobile.goto('http://127.0.0.1:8081/login', { waitUntil: 'domcontentloaded', timeout: 180000 });
  await mobile.waitForSelector('input[placeholder="Email"]', { timeout: 180000 });
  await mobile.type('input[placeholder="Email"]', accounts[gender].email);
  await mobile.type('input[placeholder="Password"]', accounts[gender].password);
  const authResponse = mobile.waitForResponse(r => r.url().includes('127.0.0.1:54321/auth/v1/token') && r.request().method() === 'POST', { timeout: 60000 });
  await mobile.evaluate(() => [...document.querySelectorAll('[role="button"]')].find(e => e.textContent.includes('Login')).click());
  assert.equal((await authResponse).status(), 200);
  await mobile.waitForFunction(() => {
    const session = localStorage.getItem('biopulse_auth_session');
    return session && JSON.parse(session).user?.id;
  }, { timeout: 60000 });
  const recommendation = mobile.waitForResponse(r => r.url().includes('/lifestyle-recommendations/') && r.request().method() === 'GET' && r.status() === 200, { timeout: 120000 });
  await mobile.goto('http://127.0.0.1:8081/recommendations', { waitUntil: 'domcontentloaded', timeout: 120000 });
  const rec = await (await recommendation).json();
  assert.equal(rec.user_id, accounts[gender].id);
  assert.equal(rec.pathway, gender === 'female' ? 'female_pcos' : 'male_hypogonadism');
  await mobile.waitForFunction(title => document.body.innerText.includes(title), { timeout: 60000 }, rec.nutrition.strategy_title);
  findings.push(`Expo Web ${gender}: actual login form, restored account and rendered Django nutrition pillar`);
  console.log('PASS:', findings.at(-1));
  await mobile.goto('http://127.0.0.1:8081/recommendations?category=Lifestyle', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await mobile.waitForFunction(title => document.body.innerText.includes(title), { timeout: 60000 }, rec.lifestyle.circadian_headline);
  findings.push(`Expo Web ${gender}: rendered backend sleep, stress and circadian habits`);
  console.log('PASS:', findings.at(-1));
  await mobile.goto('http://127.0.0.1:8081/meal-plan', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await mobile.waitForFunction(() => document.body.innerText.includes('Rule-based meal concepts'), { timeout: 60000 });
  findings.push(`Expo Web ${gender}: rendered rule-based meal concepts`);
  console.log('PASS:', findings.at(-1));
  await mobile.goto('http://127.0.0.1:8081/movement', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await mobile.waitForFunction(() => document.body.innerText.includes('Recommendations'), { timeout: 60000 });
  await mobile.evaluate(() => [...document.querySelectorAll('div')].filter(e => e.textContent === 'Recommendations').at(-1).click());
  await mobile.waitForFunction(title => document.body.innerText.includes(title), { timeout: 60000 }, rec.fitness.protocol_name);
  findings.push(`Expo Web ${gender}: rendered personalized movement protocol`);
  console.log('PASS:', findings.at(-1));
  await mobile.evaluate(() => [...document.querySelectorAll('div')].filter(e => e.textContent === 'Log Activity').at(-1).click());
  await mobile.waitForSelector('input[placeholder="e.g. Walking, Light Strength"]');
  const fill = async (selector, text) => {
    await mobile.focus(selector); await mobile.keyboard.down('Control'); await mobile.keyboard.press('A'); await mobile.keyboard.up('Control'); await mobile.type(selector, text);
  };
  await fill('input[placeholder="e.g. Walking, Light Strength"]', 'Synthetic Expo browser walk');
  await fill('input[placeholder="30"]', '17');
  await fill('input[placeholder="2000"]', '0');
  const fitnessWrite = mobile.waitForResponse(r => r.url().includes('127.0.0.1:54321/rest/v1/fitness_logs') && r.request().method() === 'POST', { timeout: 60000 });
  await mobile.evaluate(() => [...document.querySelectorAll('div')].filter(e => e.textContent === 'Save Activity').at(-1).click());
  const savedFitness = await fitnessWrite; assert.equal(savedFitness.status(), 201);
  const fitnessRow = (await savedFitness.json())[0]; assert.equal(fitnessRow.user_id, accounts[gender].id); assert.equal(fitnessRow.duration_minutes, 17);
  findings.push(`Expo Web ${gender}: existing fitness form persisted the logged activity to local Supabase`);
  console.log('PASS:', findings.at(-1));
  await mobile.goto('http://127.0.0.1:8081/movement', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await mobile.waitForSelector('[aria-label="Edit activity Synthetic Expo browser walk"]',{timeout:60000});
  await mobile.evaluate(()=>[...document.querySelectorAll('[aria-label="Edit activity Synthetic Expo browser walk"]')].at(0).click());
  await mobile.waitForSelector('input[placeholder="30"]',{visible:true});
  await fill('input[placeholder="30"]','19');
  const fitnessEdit=mobile.waitForResponse(r=>r.url().includes('/rest/v1/fitness_logs')&&r.request().method()==='PATCH',{timeout:60000});
  await mobile.evaluate(()=>[...document.querySelectorAll('div')].filter(e=>e.textContent==='Save Activity').at(-1).click());
  const fitnessEdited=await fitnessEdit; assert.equal(fitnessEdited.status(),200); assert.equal((await fitnessEdited.json())[0].duration_minutes,19);
  findings.push(`Expo Web ${gender}: existing movement diary edits actual duration`); console.log('PASS:',findings.at(-1));
  await mobile.goto('http://127.0.0.1:8081/nutrition', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await mobile.waitForFunction(() => document.body.innerText.includes('Add Meal'), { timeout: 60000 });
  await mobile.evaluate(() => [...document.querySelectorAll('div')].filter(e => e.textContent === 'Add Meal').at(-1).click());
  await mobile.waitForSelector('input[placeholder="Food name (e.g. Oatmeal with fruits, Lentil soup)"]');
  await mobile.type('input[placeholder="Food name (e.g. Oatmeal with fruits, Lentil soup)"]', 'Synthetic Expo browser meal');
  await fill('input[placeholder="Calories (kcal)*"]', '310');
  await fill('input[placeholder="Protein (g)"]', '21');
  const mealWrite = mobile.waitForResponse(r => r.url().includes('127.0.0.1:54321/rest/v1/nutrition_food_logs') && r.request().method() === 'POST', { timeout: 60000 });
  await mobile.evaluate(() => [...document.querySelectorAll('div')].filter(e => e.textContent === 'Save Meal').at(-1).click());
  const savedMeal = await mealWrite; assert.equal(savedMeal.status(), 201);
  const mealRow = (await savedMeal.json())[0]; assert.equal(mealRow.user_id, accounts[gender].id); assert.equal(mealRow.calories, 310);
  findings.push(`Expo Web ${gender}: existing nutrition form persisted the logged meal to local Supabase`);
  console.log('PASS:', findings.at(-1));
  await mobile.waitForFunction(()=>!document.querySelector('input[placeholder="Calories (kcal)*"]'),{timeout:60000});
  await mobile.waitForSelector('[aria-label="Edit meal Synthetic Expo browser meal"]',{timeout:60000});
  await mobile.evaluate(()=>[...document.querySelectorAll('[aria-label="Edit meal Synthetic Expo browser meal"]')].at(0).click());
  await mobile.waitForSelector('input[placeholder="Calories (kcal)*"]',{visible:true});
  await fill('input[placeholder="Calories (kcal)*"]','325');
  const mealEdit=mobile.waitForResponse(r=>r.url().includes('/rest/v1/nutrition_food_logs')&&r.request().method()==='PATCH',{timeout:60000});
  await mobile.evaluate(()=>[...document.querySelectorAll('div')].filter(e=>e.textContent==='Save Meal').at(-1).click());
  const mealEdited=await mealEdit; assert.equal(mealEdited.status(),200); assert.equal((await mealEdited.json())[0].calories,325);
  findings.push(`Expo Web ${gender}: existing nutrition diary edits actual consumption`); console.log('PASS:',findings.at(-1));
  const text = await mobile.evaluate(() => document.body.innerText.slice(0, 900));
  fs.writeFileSync(path.join(root, 'scratch/local-mobile-initial-dom.txt'), text);
  await mobile.screenshot({ path: path.join(root, `scratch/local-mobile-${gender}.png`) });
  await context.close();
  }
  assert.ok(![...blocked].some(host => host.includes('supabase.co') || host.includes('azurewebsites.net')), 'A client attempted to reach a hosted API');
  fs.writeFileSync(path.join(root, 'scratch/local-browser-results.json'), JSON.stringify({ findings, blockedExternalHosts: [...blocked] }, null, 2));
} catch (error) {
  if (debugPage && !debugPage.isClosed()) {
    fs.writeFileSync(path.join(root,'scratch/local-browser-failure-dom.txt'),await debugPage.evaluate(()=>document.body.innerText));
    await debugPage.screenshot({path:path.join(root,'scratch/local-browser-failure.png')});
  }
  throw error;
} finally { await browser.close(); }
