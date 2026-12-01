import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const sandbox = fs.readFileSync(path.join(root, 'src/core/plugin/sandbox.ts'), 'utf8')
const runtime = fs.readFileSync(path.join(root, 'src/core/plugin/lx-runtime.js'), 'utf8')

assert.match(sandbox, /globalThis\.window = globalThis/)
assert.doesNotMatch(sandbox, /globalThis\.window = \{\s*addEventListener/)
assert.match(runtime, /globalThis\.fetch = async function lxFetcher/)
assert.match(runtime, /permissionKey: 'network'/)
assert.match(runtime, /responseType: 'arraybuffer'/)
console.log('PASS LX worker exposes complete window globals and routes window.fetch through the host network permission bridge')
