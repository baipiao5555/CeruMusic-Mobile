import fs from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'

const root = process.cwd()
const source = path.join(root, 'node_modules', '@shiqianjiang', 'ceru-plugin-core', 'assets')
const destination = path.join(root, 'public', 'plugin-runtime')
const files = ['sandbox.js', 'node-globals.js', 'catalog.json']

if (!fs.existsSync(source)) {
  console.error('未找到 @shiqianjiang/ceru-plugin-core，请先运行 npm install')
  process.exit(1)
}

fs.mkdirSync(destination, { recursive: true })
for (const file of files) {
  if (file === 'sandbox.js') {
    // core 0.3.14 (also missing in 0.3.16): the bundled v2 HTTP client drops responseType.
    // Fail on a changed upstream bundle so the shim can be reviewed or removed at upgrade.
    const code = fs.readFileSync(path.join(source, file), 'utf8')
    const target = 'credential:a.credential,timeoutMs:a.timeoutMs,operation:a.operation'
    if (code.split(target).length !== 2) throw new Error('Review v2 sandbox responseType shim after core upgrade')
    fs.writeFileSync(path.join(destination, file), code.replace(target, 'credential:a.credential,timeoutMs:a.timeoutMs,responseType:a.responseType,operation:a.operation'))
    console.log('plugin runtime: sandbox.js (v2 binary HTTP support)')
    continue
  }
  fs.copyFileSync(path.join(source, file), path.join(destination, file))
  console.log('plugin runtime:', file)
}
const compatibilityRoot = process.env.CERU_MF_DEPENDENCY_ROOT || root
const names=['axios','crypto-js','cheerio','he','big-integer','qs']
const libraries=await build({
  stdin:{contents:'import axios from "axios";import crypto from "crypto-js";import {load} from "cheerio/slim";import he from "he";import integer from "big-integer";import qs from "qs";globalThis.__musicFreeModules={axios,"crypto-js":crypto,cheerio:{load},he,"big-integer":integer,qs};',
    resolveDir:compatibilityRoot,loader:'js'},
  bundle:true,platform:'browser',format:'iife',minify:true,legalComments:'eof',target:'chrome87',write:false
})
fs.writeFileSync(path.join(destination,'musicfree-libraries.js'),libraries.outputFiles[0].text)
const licenses=names.map(name=>{
 const directory=path.join(compatibilityRoot,'node_modules',name)
 const file=fs.readdirSync(directory).find(file=>/^licen[sc]e(?:\.|$)/i.test(file))
 return name+'\n'+(file?fs.readFileSync(path.join(directory,file),'utf8'):'See package metadata')+'\n'
}).join('\n')
fs.writeFileSync(path.join(destination,'musicfree-licenses.txt'),licenses)
console.log('plugin runtime: MusicFree dependency bundle')

// 澜音 v3 uses a different sandbox bundle and icon catalog. Keep it in its
// own directory so a v2 runtime upgrade can never silently replace it.
const v3Source = path.join(root, 'node_modules', '@ceru-v3', 'core', 'assets')
if (!fs.existsSync(v3Source)) {
  console.error('未找到 @ceru-v3/core，请先运行 npm install')
  process.exit(1)
}
const v3Destination = path.join(destination, 'v3')
fs.mkdirSync(v3Destination, { recursive: true })
for (const file of ['sandbox.js', 'catalog.json']) {
  fs.copyFileSync(path.join(v3Source, file), path.join(v3Destination, file))
  console.log('plugin runtime: v3/' + file)
}
