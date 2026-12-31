// Generate the offline browser bundle from pinned upstream npm release archives.
// Usage is documented in pdf-vendor.README.txt. Run with no user data present.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'

const [toolsDir, output] = process.argv.slice(2).map(path => resolve(path))
const pdfDir = join(toolsDir, 'package')
const fflateDir = join(toolsDir, 'fflate')
const coreJSDir = join(toolsDir, 'core-js')
const esbuild = join(toolsDir, 'esbuild', 'bin', 'esbuild')
const tmp = join(toolsDir, 'generated')
mkdirSync(tmp, { recursive: true })
const text = path => readFileSync(path, 'utf8')
function verifyVersion(dir, expected) {
  if (JSON.parse(text(join(dir, 'package.json'))).version !== expected) throw Error('Unexpected version: ' + dir)
}
verifyVersion(pdfDir, '6.5.438')
verifyVersion(fflateDir, '0.8.2')
verifyVersion(coreJSDir, '3.51.0')
if (execFileSync(esbuild, ['--version'], { encoding: 'utf8' }).trim() !== '0.25.12') throw Error('Unexpected esbuild version')

// The built-in PDF.js JavaScript image decoder fallback normally uses a dynamic
// module import. Statically include both official fallback decoders so even
// scanned JPX or JBIG2 PDFs are readable without WASM, eval or network access.
const workerSource = text(join(pdfDir, 'legacy', 'build', 'pdf.worker.mjs'))
const dynamicDecoder = /const \{\s*default: instantiate\s*\} = await import\(\s*\/\*webpackIgnore: true\*\/\s*\/\*@vite-ignore\*\/\s*`\$\{WasmImage\.#wasmUrl\}\$\{this\._noWasmFilename\}`\);/g
const matches = [...workerSource.matchAll(dynamicDecoder)]
if (matches.length !== 1) throw Error('Unexpected image-decoder import')
const workerEntry = join(tmp, 'worker.mjs')
writeFileSync(workerEntry, `import tipoJbig2 from '../package/wasm/jbig2_nowasm_fallback.js';\nimport tipoOpenjpeg from '../package/wasm/openjpeg_nowasm_fallback.js';\n` + workerSource.replace(dynamicDecoder, `const instantiate = this._noWasmFilename === 'jbig2_nowasm_fallback.js' ? tipoJbig2 : tipoOpenjpeg;`))
const mainEntry = join(tmp, 'main.mjs')
writeFileSync(mainEntry, `export { getDocument, PDFWorker, PDFDataRangeTransport, AnnotationMode, VerbosityLevel } from '../package/legacy/build/pdf.mjs';\n`)
const inflateEntry = join(tmp, 'inflate.mjs')
writeFileSync(inflateEntry, `export { gunzipSync } from '../fflate/esm/browser.js';\n`)
function bundle(entry, target, args) {
  execFileSync(esbuild, [entry, '--bundle', '--minify', '--target=safari16,chrome109,firefox115', '--legal-comments=none', `--outfile=${target}`, ...args], { stdio: 'inherit' })
}
const worker = join(tmp, 'worker.js'), main = join(tmp, 'main.js'), inflate = join(tmp, 'inflate.js')
bundle(workerEntry, worker, ['--format=esm'])
bundle(mainEntry, main, ['--format=iife', '--global-name=tipoPdfLibrary'])
bundle(inflateEntry, inflate, ['--format=iife', '--global-name=tipoPdfInflater'])
const compressed = bytes => gzipSync(bytes, { level: 9 }).toString('base64')
const resources = Object.create(null)
for (const [dir, kind] of [['cmaps','cMapUrl'], ['standard_fonts','standardFontDataUrl']]) {
  for (const file of readdirSync(join(pdfDir, dir)).sort()) {
    if (!/\.(?:bcmap|pfb|ttf)$/.test(file)) continue
    resources[kind + '/' + file] = compressed(readFileSync(join(pdfDir, dir, file)))
  }
}
const notices = [
  ['PDF.js 6.5.438 (Apache-2.0)\nCopyright 2024 Mozilla Foundation', join(pdfDir, 'LICENSE')],
  ['core-js 3.51.0 (MIT; bundled by PDF.js legacy)', join(coreJSDir, 'LICENSE')],
  ...['cmaps','standard_fonts','wasm'].flatMap(dir => readdirSync(join(pdfDir,dir)).filter(n=>n.startsWith('LICENSE')).map(n=>[dir+'/'+n,join(pdfDir,dir,n)])),
  ['fflate 0.8.2 (MIT)', join(fflateDir, 'LICENSE')],
].map(([label,path])=>label+'\n'+text(path)).join('\n\n')
const glue = `
const workerBytes = ${JSON.stringify(compressed(readFileSync(worker)))};
const assets = ${JSON.stringify(resources)};
const decode = encoded => tipoPdfInflater.gunzipSync(Uint8Array.from(atob(encoded), character => character.charCodeAt(0)));
class LocalBinaryDataFactory {
  async fetch({kind,filename}) {
    const key = kind + '/' + filename;
    if (!Object.hasOwn(assets,key)) throw Error('PDF resource unavailable');
    return decode(assets[key]);
  }
}
window.tipoPDFEngine = Object.freeze({
  ...tipoPdfLibrary,
  BinaryDataFactory: LocalBinaryDataFactory,
  workerURL: () => URL.createObjectURL(new Blob([decode(workerBytes)],{type:'text/javascript'})),
});
`
// A classic script used both in a nonced inline page and from the Go server.
// Keep the globals inside a closure and allow the rest of the app to initialize
// even if the renderer cannot execute on an outdated browser.
const banner = '/* Generated with pdf-vendor-build.mjs. Upstream licenses:\n' + notices.replaceAll('*/','* /') + '\n*/\n'
const contents = banner + '(() => {\ntry {\n' + text(main) + '\n' + text(inflate) + glue + '\n} catch { /* PDF reader can still offer original download. */ }\n})();\n'
writeFileSync(output, contents.replace(/<\/script/gi,'<\\/script'))
console.log(`Generated ${output}: ${Buffer.byteLength(contents)} bytes; ${Object.keys(resources).length} offline resources`)
