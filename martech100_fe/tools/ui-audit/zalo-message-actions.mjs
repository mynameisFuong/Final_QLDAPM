import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

const base = process.env.AUDIT_BASE_URL ?? 'http://localhost:3030';
const output = path.resolve('artifacts/ui-audit/zalo-actions');
await fs.mkdir(output, {recursive:true});
const results = [], blocked = [], limitations = [], api = [];
const state = path.join(os.tmpdir(), 'martech-ui-audit-session.json');
for (const [engine, launcher] of Object.entries({chromium,webkit})) {
  const browser = await launcher.launch();
  for (const width of [1440,1024,430,390,375]) {
    const context = await browser.newContext({storageState:state, viewport:{width,height:900},hasTouch:width<768,reducedMotion:'reduce'});
    if (engine === 'chromium') await context.grantPermissions(['clipboard-read','clipboard-write']);
    await context.route('**/*', async route => {
      const request = route.request();
      if (['GET','HEAD','OPTIONS'].includes(request.method())) return route.continue();
      let body; try { body = request.postDataJSON?.(); } catch { body = null; }
      blocked.push({engine,width,path:new URL(request.url()).pathname,method:request.method(),mode:body?.mode,requestIdValid:typeof body?.requestId==='string' && /^[0-9a-f-]{36}$/i.test(body.requestId)});
      await route.fulfill({status:409,contentType:'application/json',body:'{"error":"Audit: mutation blocked","message":"Audit: mutation blocked"}'});
    });
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    const errors = []; page.on('pageerror',error=>errors.push(error.message));
    const inboxResponse = await context.request.get(base+'/api/zalo/inbox');
    assert.equal(inboxResponse.status(),200,'Authenticated live inbox GET');
    const snapshot = await inboxResponse.json();
    const conversation = snapshot.conversations.find(item => item.account.status?.toLowerCase()==='connected' && item.messages.filter(message=>message.canQuote && !message.attachment && message.message?.trim() && !message.undoneAt).length>=2 && snapshot.conversations.filter(target=>target.account.accountId===item.account.accountId && target.conversationId!==item.conversationId).length>=2);
    if (!conversation) throw new Error('No connected live conversation with quoteable text and two destinations; do not fabricate data.');
    const messages = conversation.messages.filter(message=>message.canQuote && !message.attachment && message.message?.trim() && !message.undoneAt);
    const message = messages.at(-1);
    await page.goto(base+'/workspace/zalo?conversation='+encodeURIComponent(conversation.conversationId));
    const bubble = page.locator(`[data-zalo-message-bubble="${message.messageId}"]`);
    await bubble.waitFor(); await bubble.scrollIntoViewIfNeeded();
    const composer = page.getByRole('textbox',{name:'Nội dung tin nhắn',exact:true});
    const check = async (name,action) => {
      try { await action(); results.push({engine,width,name,passed:true}); }
      catch(error){results.push({engine,width,name,passed:false,error:error.message}); await page.screenshot({path:path.join(output,`${engine}-${width}-${name}-failure.png`)}).catch(()=>{});}
      await page.keyboard.press('Escape');
      // Wait for React's close render before the next independent interaction.
      await page.getByRole('dialog').waitFor({state:'hidden'}).catch(()=>{});
    };
    const open = async () => {await bubble.scrollIntoViewIfNeeded();await bubble.getByRole('button',{name:'Thao tác tin nhắn',exact:true}).click();};
    const menu = () => width<768 ? page.getByRole('dialog',{name:'Thao tác tin nhắn',exact:true}) : page.getByRole('menu',{name:'Thao tác tin nhắn',exact:true});
    const bounded = async locator => {const r=await locator.boundingBox();assert(r&&r.x>=-1&&r.x+r.width<=width+1&&r.y>=-1&&r.y+r.height<=await page.evaluate(()=>innerHeight)+1,JSON.stringify(r));};
    await check('hover-toolbar-and-menu',async()=>{
      if(width>=768){await bubble.hover();const toolbar=page.getByRole('toolbar',{name:'Công cụ tin nhắn'});await toolbar.waitFor();await bounded(toolbar);assert(await toolbar.getByRole('button',{name:'Trả lời tin nhắn'}).isVisible());assert(await toolbar.getByRole('button',{name:'Chuyển tiếp tin nhắn'}).isVisible());await page.screenshot({path:path.join(output,`${engine}-${width}-hover.png`)});}
      await open();await menu().waitFor();await bounded(menu());await page.screenshot({path:path.join(output,`${engine}-${width}-menu.png`)});
      await page.keyboard.press('Escape');assert(!await menu().isVisible());
    });
    await check('submenu-and-missing-api-disclosure',async()=>{await open();await menu().getByRole('menuitem',{name:'Tùy chọn khác'}).click();assert(await menu().getByRole('menuitem',{name:/Lưu vào My Documents/}).isDisabled());assert(await menu().getByRole('menuitem',{name:'Tạo nhắc hẹn'}).isVisible());await page.screenshot({path:path.join(output,`${engine}-${width}-submenu.png`)});await menu().getByRole('menuitem',{name:'Quay lại'}).click();assert(await menu().getByRole('menuitem',{name:/Đánh dấu tin nhắn/}).isDisabled());});
    await check('outside-dismiss',async()=>{await open();await page.mouse.click(4,4);assert(!await menu().isVisible());});
    await check('keyboard-menu-navigation',async()=>{await open();await page.keyboard.press('ArrowDown');const active=await page.evaluate(()=>document.activeElement?.getAttribute('role'));assert.equal(active,'menuitem');await page.keyboard.press('End');assert((await page.evaluate(()=>document.activeElement?.textContent)).includes('Xóa chỉ ở phía tôi'));});
    await check('copy-and-reaction-picker',async()=>{await open();await menu().getByRole('menuitem',{name:'Copy tin nhắn',exact:true}).click();await page.getByText(/Đã sao chép tin nhắn\.|Trình duyệt chưa cho phép sao chép/).waitFor();await menu().waitFor({state:'hidden'});await bubble.scrollIntoViewIfNeeded();if(width>=768){await bubble.hover();await page.getByRole('toolbar',{name:'Công cụ tin nhắn'}).getByRole('button',{name:'Thả cảm xúc',exact:true}).click();}else{await open();await menu().getByRole('menuitem',{name:'Thả cảm xúc',exact:true}).click();}const dialog=page.getByRole('dialog',{name:'Thả cảm xúc Zalo'});await bounded(dialog);assert.equal(await dialog.getByRole('button',{name:'Yêu thích',exact:true}).count(),1);});
    const original = message.quotedMessage?.msgId && conversation.messages.find(item=>item.id===String(message.quotedMessage.msgId)&&(!message.quotedMessage.uidFrom || (item.senderId ?? item.from.id)===message.quotedMessage.uidFrom));
    if(original)await check('quoted-message-jump',async()=>{await bubble.scrollIntoViewIfNeeded();await bubble.getByRole('button',{name:'Đi tới tin nhắn gốc được trích dẫn'}).click();assert.equal(await page.evaluate(()=>document.activeElement?.id),`zalo-message-${original.messageId}`);});
    else limitations.push({engine,width,feature:'quoted-message-jump',reason:'No matching original provider ID in loaded live history; no invented message'});
    await check('details-real-message',async()=>{await open();await menu().getByRole('menuitem',{name:'Xem chi tiết'}).click();const dialog=page.getByRole('dialog',{name:'Chi tiết tin nhắn'});assert((await dialog.innerText()).includes(message.messageId));assert((await dialog.innerText()).includes(message.message));await bounded(dialog);await page.screenshot({path:path.join(output,`${engine}-${width}-details.png`)});});
    const selfMessage = conversation.messages.find(item=>item.isFromSelf && !item.undoneAt);
    if(selfMessage)await check('sent-message-menu-and-type-permissions',async()=>{const sent=page.locator(`[data-zalo-message-bubble="${selfMessage.messageId}"]`);await sent.scrollIntoViewIfNeeded();await sent.getByRole('button',{name:'Thao tác tin nhắn',exact:true}).click();await bounded(menu());assert(await menu().getByRole('menuitem',{name:'Thu hồi với mọi người'}).isVisible());if(selfMessage.attachment)assert.equal(await menu().getByRole('menuitem',{name:'Chuyển tiếp',exact:true}).count(),0);await page.screenshot({path:path.join(output,`${engine}-${width}-sent-menu.png`)});});
    await check('reply-quote-focus-enter-rejection',async()=>{
      await open();await menu().getByRole('menuitem',{name:'Trả lời',exact:true}).click();assert(await page.getByRole('button',{name:'Hủy trả lời'}).isVisible());await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Nội dung tin nhắn');assert(await composer.evaluate(el=>el===document.activeElement));
      await page.getByRole('button',{name:'Đi tới tin nhắn đang trả lời'}).click();await composer.fill('Bản nháp kiểm thử thao tác, không gửi thật');await page.screenshot({path:path.join(output,`${engine}-${width}-reply.png`)});await composer.press('Enter');
      await page.getByText('Audit: mutation blocked',{exact:true}).last().waitFor();assert.equal(await composer.inputValue(),'Bản nháp kiểm thử thao tác, không gửi thật');assert(blocked.some(item=>item.engine===engine&&item.width===width&&item.path.endsWith(`/${message.messageId}/reply`)));
      await page.getByRole('button',{name:'Hủy trả lời'}).click();await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Nội dung tin nhắn');assert(await composer.evaluate(el=>el===document.activeElement));await composer.fill('');
    });
    await check('multi-recipient-forward-rejection',async()=>{
      await open();await menu().getByRole('menuitem',{name:'Chuyển tiếp',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Chuyển tiếp tin nhắn',exact:true});await bounded(dialog);
      const search=dialog.getByRole('textbox',{name:'Tìm người hoặc nhóm nhận'});await search.fill('___no_matches___');assert.equal(await dialog.getByRole('checkbox').count(),0);await search.fill('');assert(await dialog.getByRole('checkbox').count()>=2);
      await dialog.getByRole('checkbox').nth(0).check();await dialog.getByRole('checkbox').nth(1).check();assert((await dialog.innerText()).includes('Đã chọn 2 người nhận'));await page.screenshot({path:path.join(output,`${engine}-${width}-forward.png`)});
      await dialog.getByRole('button',{name:'Xác nhận chuyển tiếp'}).click();await dialog.getByRole('alert').waitFor();assert((await dialog.getByRole('alert').innerText()).includes('0/2'));assert(!await page.getByText(/^Đã chuyển tiếp/).count());
    });
    await check('pin-rejection-preserves-state',async()=>{await open();const pin=menu().getByRole('menuitem',{name:/^Ghim tin nhắn|^Bỏ ghim tin nhắn/});const label=await pin.innerText();await pin.click();await page.getByText('Audit: mutation blocked',{exact:true}).last().waitFor();assert.equal(await pin.innerText(),label);});
    await check('only-me-confirmation-rejection',async()=>{await open();await menu().getByRole('menuitem',{name:'Xóa chỉ ở phía tôi',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Xóa chỉ ở phía tôi'});assert((await dialog.innerText()).includes('Tin nhắn của người nhận không bị xóa'));await page.screenshot({path:path.join(output,`${engine}-${width}-delete-confirm.png`)});await dialog.getByRole('button',{name:'Xác nhận',exact:true}).click();await dialog.getByRole('alert').waitFor();assert(await bubble.isVisible());assert(blocked.some(item=>item.engine===engine&&item.width===width&&item.mode==='ONLY_ME'));});
    await check('reminder-form-rejection',async()=>{await open();await menu().getByRole('menuitem',{name:'Tùy chọn khác'}).click();await menu().getByRole('menuitem',{name:'Tạo nhắc hẹn'}).click();const dialog=page.getByRole('dialog',{name:'Tạo nhắc hẹn',exact:true});await dialog.getByLabel('Thời gian nhắc').fill('2026-12-15T10:30');await dialog.getByRole('button',{name:'Tạo nhắc hẹn',exact:true}).click();await dialog.getByRole('alert').waitFor();assert(!await page.getByText('Đã tạo nhắc hẹn trên Zalo.').count());await bounded(dialog);});
    await check('multi-selection-and-batch-dialog',async()=>{await open();await menu().getByRole('menuitem',{name:'Chọn nhiều tin nhắn'}).click();const first=page.getByRole('checkbox',{name:`Chọn tin nhắn ${message.messageId}`,exact:true});assert(await first.isChecked());const second=page.getByRole('checkbox',{name:`Chọn tin nhắn ${messages.at(-2).messageId}`,exact:true});await second.check();const bar=page.getByRole('toolbar',{name:'Thao tác tin nhắn đã chọn'});assert((await bar.innerText()).includes('Đã chọn 2'));await bounded(bar);await bar.getByRole('button',{name:'Chuyển tiếp',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Chuyển tiếp tin nhắn',exact:true});assert((await dialog.innerText()).includes('2 tin nhắn đã chọn'));await page.screenshot({path:path.join(output,`${engine}-${width}-batch.png`)});await page.keyboard.press('Escape');await bar.getByRole('button',{name:'Hủy chọn tin nhắn'}).click();});
    if(width<768)await check('long-press-and-keyboard-space',async()=>{await bubble.scrollIntoViewIfNeeded();await bubble.dispatchEvent('pointerdown',{pointerType:'touch',clientX:120,clientY:300});await bubble.dispatchEvent('pointermove',{pointerType:'touch',clientX:140,clientY:300});await page.waitForTimeout(550);await bubble.dispatchEvent('pointerup',{pointerType:'touch'});assert(!await menu().isVisible());await bubble.dispatchEvent('pointerdown',{pointerType:'touch',clientX:120,clientY:300});await page.waitForTimeout(550);await bubble.dispatchEvent('pointerup',{pointerType:'touch'});await menu().waitFor();await bounded(menu());await page.keyboard.press('Escape');await page.setViewportSize({width,height:440});await composer.scrollIntoViewIfNeeded();await composer.fill('Bản nháp, không gửi');await bounded(composer);await composer.fill('');await page.screenshot({path:path.join(output,`${engine}-${width}-keyboard.png`)});});
    await check('no-overflow-runtime-errors',async()=>{assert.equal(await page.evaluate(()=>Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth),0);assert.deepEqual(errors,[]);});
    api.push({engine,width,conversations:snapshot.conversations.length,liveData:true});
    await context.unrouteAll({behavior:'ignoreErrors'});await context.close();
    await fs.writeFile(path.join(output,'results.json'),JSON.stringify({results,blocked,api,limitations},null,2));
    console.log(`${engine} ${width}: ${results.filter(item=>item.engine===engine&&item.width===width&&item.passed).length} passed`);
  }
  await browser.close();
}
console.log(JSON.stringify({passed:results.filter(item=>item.passed).length,total:results.length,failures:results.filter(item=>!item.passed)}));
if(results.some(item=>!item.passed))process.exitCode=1;
