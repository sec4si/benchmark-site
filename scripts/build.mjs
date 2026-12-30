import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { markdown } from './releases.mjs'
import { loadData } from './catalog.mjs'
import { sourceResult } from '../public/schema.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = path.resolve(root,'dist')
const read = name => readFile(path.join(root,name),'utf8')
const write = (name,data) => writeFile(path.join(output,name),data)
const writeJSON = (name,record) => write(name,JSON.stringify(record,null,2)+'\n')
if (path.dirname(output) !== path.resolve(root) || path.basename(output) !== 'dist') throw new Error('Unexpected output directory.')
if ((await read('public/CNAME')).trim() !== 'benchmark.sec4.si') throw new Error('Unexpected custom domain.')

// Finish validation before touching dist. All published files use the same snapshot.
const data = await loadData()
const bench = data.releases[0].version
const template = await read('public/index.html')
const js = await read('public/site.js')
const zip = await read('node_modules/jszip/dist/jszip.min.js')
const license = await read('node_modules/jszip/LICENSE.markdown')
const embedded = JSON.stringify(data).replaceAll('<','\\u003c')
const hash = createHash('sha256')
for (const input of [embedded,template,js,zip,await read('public/schema.js'),await read('public/styles.css'),await read('public/visit-metrics.js')]) {
  hash.update(input.replaceAll('\r\n','\n'))
}
const version = hash.digest('hex').slice(0,16)
if (!template.includes('>BENCHMARK_DATA</script>')) throw new Error('Missing data element.')
const html = template.replaceAll('BENCH_VERSION',bench).replaceAll('?v=VERSION','?v='+version).replace('BENCHMARK_DATA',()=>embedded)
const app = js.replace("from './schema.js'", "from './schema.js?v="+version+"'")
const index = {version,bench_version:bench,release_notes:'/#releases/v'+bench,releases:'/data/releases.json',
  catalog:'/data/tasks.json',models:data.models.map(({file,config,label})=>({
  model:config.model,display_name:label,captured_at:config.captured_at,url:'/data/results/'+file
}))}

await rm(output,{recursive:true,force:true})
await cp(path.join(root,'public'),output,{recursive:true})
await mkdir(path.join(output,'data/results'),{recursive:true})
await write('index.html',html)
await write('site.js',app)
await write('assets/jszip.min.js',zip)
await write('licenses/jszip.txt',license)
await writeJSON('data/index.json',index)
await writeJSON('data/tasks.json',data.catalog)
await writeJSON('data/releases.json',data.releases)
await mkdir(path.join(output,'releases'),{recursive:true})
for (const release of data.releases) {
  await write('releases/v'+release.version+'.md',markdown(release))
}
for (const {file,config,scores} of data.models) {
  await writeJSON('data/results/'+file,sourceResult(config,scores))
}
console.log('Built benchmark.sec4.si v'+bench+' · '+version+' with '+data.models.length+' model(s).')
