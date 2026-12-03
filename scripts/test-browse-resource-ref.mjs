import path from 'node:path'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const root=path.resolve(import.meta.dirname,'..'),base='http://127.0.0.1:5448'
const server=spawn(process.execPath,[root+'/node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5448','--strictPort'],{cwd:root,windowsHide:true})
const fixture=`exports.manifest={manifestVersion:2,id:'qa.playlist.ref',name:'歌单传参回归',version:'1.0.0',author:'QA',engines:{hostApi:'^2.0.0',logicRuntime:'ceru-js@1'},modules:{logic:{entry:'logic.main'}},permissions:[],contributes:{providers:[{id:'qa',name:'回归平台',qualities:['128k'],protocols:['music.search@1']}]}};
exports.activate=function(core){core.providers.register('qa',{
tracks:{search:async function(){return {items:[]}},resolve:async function(){return {ok:true,url:'https://audio.test/qa.wav'}}},
playlists:{
categories:async function(){return {items:[{ref:{providerId:'qa',kind:'playlist-category',id:'all',pluginId:core.plugin.id},title:'全部',capabilities:[]}]}},
list:async function(){return {items:[{ref:{providerId:'qa',kind:'playlist',id:'sheet-1',pluginId:core.plugin.id,data:{marker:'keep-me'}},title:'回归歌单',capabilities:['play'],playlist:{trackCount:1}}]}},
get:async function(resource){if(resource?.data?.marker!=='keep-me')throw new Error('歌单 ref.data 丢失');return {items:[{ref:{providerId:'qa',kind:'track',id:'song-1',scope:'provider'},title:'歌单歌曲',metadata:{artists:['QA'],qualities:['128k']},capabilities:['play']}]}}
}})};
`
let browser,page,errors=[]
try{
  for(let i=0;i<80;i++){try{if((await fetch(base)).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
  page=await browser.newPage({viewport:{width:390,height:844}})
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(base)||!/^https?:/i.test(url))return route.continue();return route.fulfill({status:503,json:{error:'fixture offline'}})})
  await page.goto(base+'/')
  await page.waitForFunction(()=>window.__ceruDebug&&!window.__ceruDebug.pluginState.loading)
  const installed=await page.evaluate(async code=>window.__ceruDebug.installPlugin(code,{enable:true,grantDeclared:true}),fixture)
  await page.evaluate(async p=>window.__ceruDebug.selectProvider(p.providerId,p.pluginId),{providerId:'qa',pluginId:installed.pluginId})
  await page.evaluate(({provider,plugin})=>{location.hash='#/browse?tab=playlists&provider='+encodeURIComponent(provider)+'&plugin='+encodeURIComponent(plugin)}, {provider:'qa',plugin:installed.pluginId})
  await page.waitForSelector('.catalog-grid .mediacard',{timeout:15000})
  await page.locator('.catalog-grid .mediacard').first().click()
  await page.waitForFunction(()=>document.body.innerText.includes('歌单歌曲'),null,{timeout:15000})
  const text=await page.locator('.browse-page').innerText()
  assert.match(text,/歌单歌曲/)
  assert.doesNotMatch(text,/歌单 ref\.data 丢失/)
  assert.deepEqual(errors,[])
  console.log('PASS Browse playlist navigation retains the full resource ref (including ref.data)')
}catch(e){console.error(e);process.exitCode=1;await page?.screenshot({path:path.resolve(root,'../evidence/browse-resource-ref-failure.png')}).catch(()=>{})}
finally{await browser?.close();server.kill()}


