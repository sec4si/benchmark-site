import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateReleases } from './releases.mjs'
import { validateCatalog, publicModels } from '../public/schema.js'

async function readJSON(file) {
  const text = await readFile(file,'utf8')
  try {
    return JSON.parse(text.replace(/^\uFEFF/,''))
  } catch {
    throw new Error(path.basename(file)+' 格式错误，请检查 JSON 语法。')
  }
}

export async function loadData(root = fileURLToPath(new URL('../data/',import.meta.url))) {
  const catalog = validateCatalog(await readJSON(path.join(root,'tasks.json')))
  const dir = path.join(root,'results')
  const files = (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name,'en'))
  const names = new Set()
  const sources = []
  for (const entry of files) {
    const file = entry.name
    if (!entry.isFile() || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.json$/.test(file) || names.has(file.toLowerCase())) {
      throw new Error('data/results 只接受文件名各异的 JSON，文件名用英文字母、数字、短横线、下划线或点。')
    }
    names.add(file.toLowerCase())
    sources.push({file,raw:await readJSON(path.join(dir,file))})
  }
  const models = publicModels(sources,catalog.protocol)
  const pkg = await readJSON(fileURLToPath(new URL('../package.json',import.meta.url)))
  const releases = validateReleases(await readJSON(path.join(root,'releases.json')),pkg.version)
  return {catalog,models,releases}
}

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const {catalog,models,releases} = await loadData()
  console.log('Validated Bench v'+releases[0].version+' · '+models.length+' model(s) × '+catalog.tasks.length+' tasks × 3 runs.')
}
