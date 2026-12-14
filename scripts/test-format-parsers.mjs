import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),require=createRequire(path.join(root,'package.json')),ts=require('typescript')
const sha=s=>crypto.createHash('sha256').update(s).digest('hex')
function load(file,mocks){const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const exports={};new Function('require','exports','module',code)(name=>{if(!(name in mocks))throw new Error('unmocked '+name);return mocks[name]},exports,{exports});return exports}
const manifests=JSON.parse(fs.readFileSync(path.join(root,'src/core/plugin/musicfree-manifests.json'),'utf8'))
const musicfree=load('src/core/plugin/musicfree.ts',{
  'acorn':require('acorn'),
  './musicfree-manifests.json':{default:manifests},
  './musicfree-runtime':{installMusicFreeAdapter:function installMusicFreeAdapter(){}},
  './lx':{lxLyrics:()=>({lines:[]})},
  '../storage/idb':{sha256Hex:async s=>sha(s)}
})
assert.equal(musicfree.musicFreeSlug('qq-source.plugin.js'),'qq')
assert.equal(musicfree.musicFreeSlug('qq-source.plugin.v1.9.26.js'),'qq')
assert.equal(musicfree.musicFreeSlug('apple-music-v1.0.2.js'),'apple-music')
assert.equal(musicfree.musicFreeSlug('bobidj-source.plugin.js'),'bobidj')
assert.equal(musicfree.musicFreeIdentitySlug({file:'bobidj-source.plugin.js',platform:'波比DJ',name:'波比DJ',author:'hebijunge'}),'bobidj')
const qqMeta={file:'qq-source.plugin.js',platform:'qq',name:'QQ音乐',version:'1.9.38',author:'研发2号',keys:[],supportedQualities:['128k','320k']}
assert.equal(musicfree.musicFreeManifest(qqMeta).id,'musicfree.hebijunge.qq')
const source="module.exports={platform:'qq',name:'QQ音乐',version:'1.9.38',author:'研发2号',supportedQualities:['320k'],search:async()=>({data:[]})};"
const adapted=await musicfree.adaptMusicFreeCode(source,undefined,'https://hebijunge.github.io/musicfree-plugins/plugins/qq-source.plugin.js')
assert.match(adapted,/"id":"musicfree\.hebijunge\.qq"/)
assert.match(adapted,/"version":"1\.9\.38"/)
console.log('PASS MusicFree identity: versionless files, platform slug and runtime manifest id match')

const seed=JSON.parse(fs.readFileSync(path.join(root,'src/core/plugin/musicfree-seed.json'),'utf8'))
const mfCatalog=load('src/core/plugin/musicfree-catalog.ts',{
  vue:{reactive:v=>v},
  './distribution':{repositoryPath:url=>{const m=/^(?:https:\/\/hebijunge\.github\.io\/musicfree-plugins\/|https:\/\/raw\.githubusercontent\.com\/hebijunge\/musicfree-plugins\/master\/)(.+)$/.exec(url);return m?m[1].split(/[?#]/)[0]:null},repositoryUrl:(p,line)=>'https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/'+p,requestRepository:async()=>({status:200,body:{}}),distributionState:{line:'github'}},
  './musicfree':musicfree,
  './musicfree-seed.json':{default:seed},
  './catalog':{}
})
const remote={plugins:[{name:'QQ音乐',url:'https://hebijunge.github.io/musicfree-plugins/plugins/qq-source.plugin.js',version:'1.9.38'},{name:'波比DJ',url:'https://hebijunge.github.io/musicfree-plugins/plugins/bobidj-source.plugin.js',version:'1.0.1'}]}
const items=mfCatalog.parseMusicFreeCatalog(remote,'github')
assert.equal(items[0].manifestId,'musicfree.hebijunge.qq')
assert.equal(items[0].category,'常用音乐')
assert.equal(items[0].author,'研发2号')
assert.equal(items[1].manifestId,'musicfree.hebijunge.bobidj')
assert.equal(items[1].category,'DJ电音')
assert.equal(mfCatalog.musicFreeCatalogManifest(items[0]).id,items[0].manifestId)
console.log('PASS MusicFree catalog: versionless ids, categories, author and manifest identity match')

const lx=load('src/core/plugin/lx-catalog-list.ts',{
  vue:{reactive:v=>v},
  './distribution':{distributionState:{line:'github'},repositoryPathFromAnyUrl:url=>{const m=/(?:^|\/)plugins\/[\w.-]+\.js(?:[?#]|$)/.exec(url);return m?m[0].replace(/^\//,''):(url.includes('raw.githubusercontent.com/hebijunge/musicfree-plugins/master/')?url.split('/master/')[1]:null)},repositoryUrl:(p,line)=>'https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/'+p,requestRepository:async()=>({status:200,body:{}})},
  './catalog':{}
})
const lxItem=lx.parseLxCatalog({plugins:[{name:'五源合一',author:'研发1号',version:'1.6.4',description:'五源',url:'https://gh.padao.fun/https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/plugins/lx.plugin.js'}]},'github')[0]
assert.equal(lxItem.manifestId,'lx:研发1号:五源合一')
assert.equal(lxItem.version,'1.6.4')
assert.equal(lxItem.url,'https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/plugins/lx.plugin.js')
console.log('PASS LX catalog: separate parser follows lx-list.json and resolves proxied file to the selected line')

const catalog=load('src/core/plugin/catalog.ts',{
  vue:{reactive:v=>v},
  './distribution':{distributionState:{line:'github'},selectCatalogLine:()=>{},repositoryUrl:(p,line)=>'https://raw.githubusercontent.com/hebijunge/musicfree-plugins/master/'+p,requestRepository:async()=>({status:200,body:{}})},
  './catalogSeed':{initialCatalog:{plugins:[]}}
})
assert.equal(catalog.parseCatalog({plugins:[]}).length,0)
console.log('PASS Ceru catalog no longer injects a hard-coded LX file name')




const manifestsKnown={}
const formats=load('src/core/plugin/formats.ts',{
  '@shiqianjiang/ceru-plugin-core':{readPluginArtifact:code=>{const at=code.indexOf('exports.manifest = ');const end=code.indexOf(';\nexports.activate');if(at<0||end<0)throw new Error('Expected exports.manifest');return {header:{manifest:JSON.parse(code.slice(at+'exports.manifest = '.length,end))}}}},
  '../storage/idb':{sha256Hex:async s=>sha(s)},
  './catalogManifests':{knownCatalogManifests:manifestsKnown},
  './lx':{inspectLxPlugin:code=>{const h=/^\s*\/\*([\s\S]*?)\*\//.exec(code)?.[1];const n=/@name\s+(\S+)/.exec(h||'')?.[1];if(!n)return null;return {format:'lx',id:'lx:'+(/@author\s+(\S+)/.exec(h||'')?.[1]||'')+':'+n,name:n,version:(/@version\s+(\S+)/.exec(h||'')?.[1]||'1.0.0'),author:(/@author\s+(\S+)/.exec(h||'')?.[1]||''),permissions:[],contributes:{providers:[]}}}},
  './musicfree':musicfree,
  './v3':{isV3Plugin:code=>/manifestVersion\s*:\s*3/.test(code),inspectV3Plugin:()=>{throw new Error('v3 fixture not used')}}
})
const ceruCode='exports.manifest = {"manifestVersion":2,"id":"ceru.qa","name":"QA","version":"1.0.0"};\nexports.activate = function(core) { return core };\n'
assert.equal(await formats.preparePluginSource(ceruCode,{format:'ceru'}),ceruCode.trim())
assert.equal(formats.inspectPreparedPlugin(ceruCode,'ceru').format,'ceru')
const lxCode='/**\n * @name 五源合一\n * @version 1.6.4\n * @author 研发1号\n */\nvar lx=globalThis.lx;\n'
assert.equal(await formats.preparePluginSource(lxCode,{format:'lx'}),lxCode.trim())
assert.equal(formats.inspectPreparedPlugin(lxCode,'lx').format,'lx')
await assert.rejects(()=>formats.preparePluginSource(ceruCode,{format:'lx'}),/@name/)
const mfSource="module.exports={platform:'qq',name:'QQ音乐',version:'1.9.38',author:'研发2号',supportedQualities:['320k'],search:async()=>({data:[]})};"
const mfPrepared=await formats.preparePluginSource(mfSource,{format:'musicfree',sourceName:'https://hebijunge.github.io/musicfree-plugins/plugins/qq-source.plugin.js'})
assert.match(mfPrepared,/"id":"musicfree\.hebijunge\.qq"/)
assert.equal(formats.inspectPreparedPlugin(mfPrepared,'musicfree').format,'musicfree')
assert.throws(()=>formats.inspectPreparedPlugin(ceruCode,'musicfree'),/不一致/)
assert.equal(formats.detectPluginFormat(ceruCode),'ceru')
assert.equal(formats.detectPluginFormat(lxCode),'lx')
console.log('PASS format parser branches are isolated: Ceru, LX and MusicFree validate their own files and reject wrong selections')

