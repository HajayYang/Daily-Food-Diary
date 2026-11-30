import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});try {
const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1440,height:1100}});const errors=[];page.on('pageerror',error=>errors.push(error.message));
await page.goto(process.env.APP_URL??'http://127.0.0.1:3000');const weeklyNutrients = page.locator('#weekly-nutrients');
await weeklyNutrients.locator('dd').first().waitFor({state:'attached'});
assert.deepEqual(await weeklyNutrients.locator('dd').allTextContents(), Array(4).fill('—'));
assert.deepEqual(await weeklyNutrients.locator('small').allTextContents(), Array(4).fill('未记录'));
await page.locator('#add-record').click();await page.locator('#food-preset').selectOption('2');await page.locator('#food-grams').fill('50');await page.locator('#apply-food').click();await page.locator('#record-form [type=submit]').click();
assert.equal(await page.locator('.record').count(),1);await page.locator('.record-actions button').filter({hasText:/^收藏$/}).first().click();assert.equal(await page.locator('#favorites-list .utility-row').count(),1);
await page.locator('#favorites-list button').filter({hasText:'使用收藏'}).click();await page.locator('#favorite-target-meal').selectOption('dinner');await page.locator('#favorite-form [type=submit]').click();assert.equal(await page.locator('.record').count(),2);
const rows=await page.evaluate(()=>JSON.parse(localStorage.getItem('daily-bites.records.v1')));assert.notEqual(rows[0].id,rows[1].id);assert.equal(rows[1].saturatedFat,1.634);assert.equal(rows[1].meal,'dinner');
await page.locator('#favorite-save-name').fill('晚餐收藏');await page.locator('#favorite-meal').selectOption('dinner');await page.locator('#save-meal-favorite').click();assert.equal(await page.locator('#favorites-list .utility-row').count(),2);
await page.locator('#dietary-settings').click();for(const allergen of ['milk','egg','soy','fish','gluten'])await page.locator(`[data-allergen][value=${allergen}]`).check();await page.locator('#excluded-foods').fill('苹果, 扁豆');await page.locator('#restrictions-form [type=submit]').click();
const menu=await page.locator('#next-day-meals').textContent();for(const blocked of ['牛奶','鸡蛋','豆腐','苹果','扁豆','原味燕麦'])assert.ok(!menu.includes(blocked),blocked);
await page.locator('#generate-shopping').click();const count=await page.locator('#shopping-list li').count();assert.ok(count>4);await page.locator('#shopping-list input').first().check();await page.locator('#generate-shopping').click();assert.equal(await page.locator('#shopping-list li').count(),count);assert.equal(await page.locator('#shopping-list input').first().isChecked(),true);await page.locator('#shopping-name').fill('自定义食材 <script>');await page.locator('#shopping-add').click();assert.equal(await page.locator('#shopping-list script').count(),0);
await page.locator('#day-complete').check();assert.match(await page.locator('#weekly-note').textContent(),/1 个/);await page.reload();assert.equal(await page.locator('#favorites-list .utility-row').count(),2);assert.equal(await page.locator('#shopping-list li').count(),count+1);assert.ok(!(await page.locator('#next-day-meals').textContent()).includes('牛奶'));
// Mock OFF by barcode, not visual inference. Confirm portion scaling and no automatic save.
let calls=0;await page.route('https://world.openfoodfacts.org/api/v2/product/**',route=>{calls++;return route.fulfill({json:{status:1,product:{code:'3017620422003',product_name:'测试包装食品',ingredients_text:'sample ingredients',allergens:'en:milk',nutriments:{'energy-kcal_100g':60,proteins_100g:3.5,fat_100g:0,'saturated-fat_100g':0,'vitamin-b12_100g':.00000037}}}});});
await page.locator('#barcode-open').click();await page.locator('#barcode-code').fill('3017620422003');await page.locator('#barcode-search').click();await page.locator('#barcode-result').waitFor({state:'visible'});assert.equal(calls,1);assert.equal(await page.locator('.record').count(),2);await page.locator('#barcode-amount').fill('200');await page.locator('#barcode-unit').selectOption('ml');await page.locator('#barcode-use').click();assert.equal(await page.locator('#record-form [name=calories]').inputValue(),'120');await page.locator('.extended-nutrients summary').click();assert.equal(await page.locator('#record-form [name=vitaminB12]').inputValue(),'0.74');assert.equal(await page.locator('#record-form [name=saturatedFat]').inputValue(),'0');assert.equal(await page.locator('#record-form [name=carbs]').inputValue(),'');await page.locator('#record-form [type=submit]').click();assert.equal(await page.locator('.record').count(),3);assert.equal(await page.locator('#day-complete').isChecked(),false);
const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('daily-bites.records.v1')));assert.equal(saved.at(-1).source,'barcode');assert.equal(saved.at(-1).barcode,'3017620422003');assert.equal(saved.at(-1).carbs,null);
// Import validates before mutation, allows conflict choices and preserves local restrictions by default.
await page.locator('#backup-open').click();let before=await page.evaluate(()=>localStorage.getItem('daily-bites.records.v1'));await page.locator('#import-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{')});assert.match(await page.locator('#backup-status').textContent(),/有效 JSON/);assert.equal(await page.evaluate(()=>localStorage.getItem('daily-bites.records.v1')),before);
const incoming={version:2,records:[{...saved[0],calories:900},{...saved[0],id:'imported',food:'导入食物'}]};await page.locator('#import-file').setInputFiles({name:'good.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(incoming))});await page.waitForFunction(()=>!document.querySelector('#import-preview').hidden);assert.match(await page.locator('#import-counts').textContent(),/冲突 1 项/);await Promise.all([page.waitForEvent('load'),page.locator('#import-apply').click()]);assert.equal(await page.locator('.record').count(),4);const after=await page.evaluate(()=>JSON.parse(localStorage.getItem('daily-bites.records.v1')));assert.equal(after[0].calories,saved[0].calories);assert.ok(!(await page.locator('#next-day-meals').textContent()).includes('牛奶'));
// Export roundtrips all tools without sync keys or sessions.
const downloadPromise=page.waitForEvent('download');await page.locator('#export').click();const download=await downloadPromise;const exported=JSON.parse(await fs.readFile(await download.path(),'utf8'));assert.equal(exported.version,4);assert.equal(exported.records.length,4);assert.equal(exported.lifestyle.favorites.length,2);assert.equal(exported.lifestyle.shopping.length,count+1);assert.equal(exported.sync,undefined);
for(const language of ['en','ja','ko','zh-CN']){
 await page.locator('#language-select').selectOption(language);
 if(language==='en'){
  const label=await page.locator('#chart-pie svg').getAttribute('aria-label');
  assert.match(label,/^Meal energy shares:.*Breakfast/);
  assert.doesNotMatch(label,/[\u4e00-\u9fff]/);
 }
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:1000});const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);if(overflow)console.log('overflow',language,width,await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1).map(el=>[el.tagName,el.className,el.id]).slice(0,10)));assert.equal(overflow,false,`${language}/${width}`);}
 for(const [open,dialog,close] of [['#backup-open','#backup-dialog','#close-backup'],['#dietary-settings','#restrictions-dialog','#close-restrictions'],['#barcode-open','#barcode-dialog','#close-barcode']]){
 await page.locator(open).click();if(dialog==='#backup-dialog')await page.locator('#sync-settings').evaluate(el=>el.open=true);assert.equal(await page.locator(dialog).evaluate(el=>el.scrollWidth>el.clientWidth+1),false,`${dialog} ${language}`);await page.locator(close).click();}
 if(language==='en'){const remaining=await page.evaluate(()=>{const a=[],w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);while(w.nextNode()){const n=w.currentNode;if(!n.parentElement.closest('script,style,textarea,[translate=no],#language-select')&&/[\u4e00-\u9fff]/.test(n.nodeValue))a.push(n.nodeValue.trim());}return [...new Set(a)];});assert.deepEqual(remaining,[]);}
}
await page.evaluate(()=>{const rows=JSON.parse(localStorage.getItem('daily-bites.records.v1'));for(const row of rows){row.calories=null;row.protein=null;row.fiber=null;}localStorage.setItem('daily-bites.records.v1',JSON.stringify(rows));});await page.reload();assert.match(await page.locator('#weekly-days').textContent(),/未填写热量/);assert.ok(!(await page.locator('#weekly-days').textContent()).includes('0 kcal'));
assert.match(await page.locator('#calorie-count').textContent(), /— 未填写热量/);
assert.match(await page.locator('.meal-total').first().textContent(), /条未填热量/);
assert.equal(await page.locator('.donut-center strong').textContent(), '—');
assert.match(await page.locator('#week-scale').textContent(), /暂无已填写热量/);
assert.match(await page.locator('#energy-status').textContent(), /未填写热量/);
assert.equal(await page.locator('#next-day-metrics strong').first().textContent(), '—');

const protein = weeklyNutrients.locator('div').filter({has:page.getByText('蛋白质',{exact:true})});
const fiber = weeklyNutrients.locator('div').filter({has:page.getByText('膳食纤维',{exact:true})});
assert.equal(await protein.locator('dd').textContent(), '—');
assert.equal(await protein.locator('small').textContent(), '4 条未填写');

// A measured zero contributes to the total, even when other entries are still unknown.
await page.locator('.record-actions button').filter({hasText:'编辑'}).first().click();
await page.locator('#record-form [name=calories]').fill('0');
await page.locator('#record-form [name=protein]').fill('0');
await page.locator('.extended-nutrients').evaluate(details => { details.open = true; });
await page.locator('#record-form [name=fiber]').fill('2.5');
await page.locator('#record-form [type=submit]').click();
assert.match(await page.locator('#calorie-count').textContent(), /0 kcal.*3 条未填热量/);
assert.equal(await page.locator('.donut-center strong').textContent(), '0');
assert.match(await page.locator('#week-scale').textContent(), /本区间最高 0 kcal/);
assert.equal(await page.locator('#next-day-metrics strong').first().textContent(), '0 kcal');
assert.equal(await protein.locator('dd').textContent(), '0 g');
assert.equal(await fiber.locator('dd').textContent(), '2.5 g');
assert.equal(await fiber.locator('small').textContent(), '3 条未填写');
assert.deepEqual(errors,[]);console.log('PASS favorites/meals, safe menu filtering, shopping dedup/pantry, weekly completeness, barcode portion scaling, import preview/merge/invalid rejection, full export, persistence and four-language mobile flows');} finally {await browser.close();}
