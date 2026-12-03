import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
const root=path.resolve(import.meta.dirname,'..'),out=path.resolve(root,'../evidence'),base='http://127.0.0.1:5451'
const server=spawn(process.execPath,[root+'/node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5451','--strictPort'],{cwd:root,windowsHide:true})
let browser,page,result
try{
  for(let i=0;i<80;i++){try{if((await fetch(base)).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true})
  page=await browser.newPage({viewport:{width:390,height:844}})
  await page.goto(base+'/#/plugins')
  await page.waitForFunction(()=>window.__ceruDebug&&!window.__ceruDebug.pluginState.loading)
  result=await page.evaluate(async()=>{
    const catalog=await import('/src/core/plugin/musicfree-catalog.ts')
    const lx=await import('/src/core/plugin/lx-catalog-list.ts')
    const manager=await import('/src/core/plugin/manager.ts')
    await catalog.refreshMusicFreeCatalog(true)
    await lx.refreshLxCatalog(true)
    const qq=catalog.musicFreeCatalogState.items.find(x=>x.name==='QQ音乐')
    const five=lx.lxCatalogState.items.find(x=>x.name==='五源合一')
    if(!qq)throw new Error('QQ catalog item missing: '+catalog.musicFreeCatalogState.error)
    const qqRaw=await manager.fetchPluginCode(qq.url,{raw:true})
    const qqCode=await manager.preparePluginCode(qqRaw,qq.url,'musicfree',qq.version)
    const qqManifest=manager.inspectPlugin(qqCode,'musicfree')
    if(!five)throw new Error('LX catalog item missing: '+lx.lxCatalogState.error)
    const lxRaw=await manager.fetchPluginCode(five.url,{raw:true})
    const lxCode=await manager.preparePluginCode(lxRaw,five.url,'lx')
    const lxManifest=manager.inspectPlugin(lxCode,'lx')
    return {
      musicFreeError:catalog.musicFreeCatalogState.error,
      lxError:lx.lxCatalogState.error,
      qq:{catalogId:qq.manifestId,category:qq.category,version:qq.version,url:qq.url,manifestId:qqManifest.id,manifestVersion:qqManifest.version},
      five:{catalogId:five.manifestId,version:five.version,url:five.url,manifestId:lxManifest.id,manifestVersion:lxManifest.version},
      commonCount:catalog.musicFreeCatalogState.items.filter(x=>x.category==='常用音乐').length
    }
  })
  assert.equal(result.qq.catalogId,'musicfree.hebijunge.qq')
  assert.equal(result.qq.manifestId,'musicfree.hebijunge.qq')
  assert.equal(result.qq.category,'常用音乐')
  assert.equal(result.qq.manifestVersion,result.qq.version)
  assert.equal(result.five.catalogId,'lx:研发1号:五源合一')
  assert.equal(result.five.manifestId,'lx:研发1号:五源合一')
  assert.equal(result.five.manifestVersion,'1.6.4')
  assert(result.commonCount>=7)
  console.log('PASS live market catalogs: versionless MusicFree id matches downloaded manifest; LX follows lx-list.json and downloads v'+result.five.manifestVersion)
  fs.writeFileSync(out+'/live-market-sources-verification.json',JSON.stringify({scope:'Live GitHub catalog/file fetch in Chromium; no install or playback',result},null,2))
}catch(e){console.error(e);process.exitCode=1;fs.writeFileSync(out+'/live-market-sources-failure.json',JSON.stringify({error:String(e),result},null,2))}
finally{await browser?.close();server.kill()}
