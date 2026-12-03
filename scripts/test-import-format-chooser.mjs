import path from 'node:path'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const root=path.resolve(import.meta.dirname,'..'),base='http://127.0.0.1:5450'
const server=spawn(process.execPath,[root+'/node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5450','--strictPort'],{cwd:root,windowsHide:true})
const ceru=`exports.manifest={manifestVersion:2,id:'qa.import.ceru',name:'导入格式回归',version:'1.0.0',author:'QA',engines:{hostApi:'^2.0.0',logicRuntime:'ceru-js@1'},modules:{logic:{entry:'logic.main'}},permissions:[],contributes:{providers:[{id:'qa',name:'QA',qualities:['128k'],protocols:['music.search@1']}]}};exports.activate=function(core){};`
let browser,page,errors=[]
try{
  for(let i=0;i<80;i++){try{if((await fetch(base)).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
  page=await browser.newPage({viewport:{width:390,height:844}})
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base)||!/^https?:/i.test(url))return route.continue();return route.fulfill({status:503,json:{error:'fixture offline'}})})
  await page.goto(base+'/#/plugins')
  await page.waitForFunction(()=>window.__ceruDebug&&!window.__ceruDebug.pluginState.loading)
  await page.locator('button[aria-label="添加音源"]').click({force:true})
  await page.locator('.market-panel').waitFor()
  const group=page.getByRole('group',{name:'导入格式'})
  await group.getByRole('button',{name:'洛雪 LX'}).click()
  assert.match(await group.getByRole('button',{name:'洛雪 LX'}).getAttribute('class'),/active/)
  assert.match(await page.getByLabel('插件文件地址').getAttribute('placeholder'),/lx\.plugin\.js/)
  const input=page.locator('input[type=file]')
  await input.setInputFiles({name:'wrong.ceru.js',mimeType:'text/javascript',buffer:Buffer.from(ceru)})
  await page.waitForFunction(()=>document.body.innerText.includes('所选格式为洛雪 LX'))
  await group.getByRole('button',{name:'MusicFree'}).click()
  await input.setInputFiles({name:'wrong.ceru.js',mimeType:'text/javascript',buffer:Buffer.from(ceru)})
  await page.waitForFunction(()=>document.body.innerText.includes('所选格式为 MusicFree'))
  await group.getByRole('button',{name:'澜音 v2'}).click()
  await input.setInputFiles({name:'ok.ceru.js',mimeType:'text/javascript',buffer:Buffer.from(ceru)})
  await page.getByText('实际权限清单').waitFor({timeout:15000})
  assert.match(await page.locator('.market-panel').innerText(),/导入格式回归/)
  assert.deepEqual(errors,[])
  console.log('PASS import format chooser: explicit LX/MusicFree selections reject a Ceru file; Ceru selection reaches the permission confirmation')
}catch(e){console.error(e);process.exitCode=1;await page?.screenshot({path:path.resolve(root,'../evidence/import-format-chooser-failure.png')}).catch(()=>{})}
finally{await browser?.close();server.kill()}

