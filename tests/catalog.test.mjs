import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { loadData } from '../scripts/catalog.mjs'
import { validateReleases, markdown } from '../scripts/releases.mjs'
import { isoDate, parseResult, publicModels, sourceResult, validateCatalog } from '../public/schema.js'

const {catalog, models, releases} = await loadData()
const sample = models[0]
const protocol = catalog.protocol
const fixture = () => sourceResult(structuredClone(sample.config),sample.scores)
const parse = raw => parseResult(raw,protocol)
const groups = (...items) => publicModels(items.map((raw,i)=>({file:'model-'+i+'.json',raw})),protocol)

test('release history keeps tagged links and separate snapshots', () => {
  assert.ok(releases.some(r=>r.version==='0.1.0'))
  for (const release of releases) {
    const note = markdown(release)
    assert.ok(note.includes('/#releases/v'+release.version))
    assert.ok(note.includes('benchmark-site/tree/v'+release.version+'/data'))
    for (const {body} of release.sections) assert.ok(note.includes(body))
    assert.doesNotMatch(note,/github\.com\/sec4si\/benchmark\//)
  }
})
test('release validation requires chronological, distinct versions matching the package', () => {
  const previous = {...releases[0],version:'0.1.0'}
  const next = {...previous,version:'0.1.2'}
  const newest = {...previous,version:'0.1.10'}
  assert.deepEqual(validateReleases([newest,next,previous],'0.1.10'),[newest,next,previous])
  for (const items of [[],[previous],[next,next],[next,newest],[{...next,date:'2026-02-30'}],
      [{...next,date:'2000-01-01'},previous],[{...next,version:'v0.1.2'}],[{...next,extra:'internal'}],
      [{...next,title:'<b>example</b>'}],[{...next,sections:[]}],[{...next,sections:[{title:'a',body:'b',extra:1}]}]]) {
    assert.throws(()=>validateReleases(items,'0.1.2'))
  }
})
test('all published JSON files are complete and round-trip through the website format', () => {
  assert.ok(models.length)
  for (const m of models) {
    const json = sourceResult(m.config,m.scores)
    assert.equal(json.tasks.length,53)
    assert.equal(m.scores.flat().length,159)
    assert.deepEqual(parse(JSON.parse(JSON.stringify(json))).scores,m.scores)
  }
})
test('newest model is first, independent of filenames and row order', () => {
  const a = fixture(), b = fixture()
  a.config.captured_at = '2026-12-20T00:00:00Z'
  b.config.captured_at = '2026-12-20T15:45:00+11:00'
  b.config.model = 'Example-B'
  b.config.display_name = 'Example B'
  b.tasks[6].run_1 = 0
  b.tasks[6].run_2 = 44.56
  b.tasks.reverse()
  const results = groups(a,b)
  assert.equal(results[0].label,'Example B')
  assert.deepEqual(results[0].scores[6].slice(0,2),[0,44.56])
  assert.deepEqual(results[1].scores,sample.scores)
  assert.deepEqual(groups(b,a).map(v=>v.label),results.map(v=>v.label))
})
test('reject duplicated models and ambiguous titles', () => {
  const a = fixture(), b = fixture()
  b.config.model = a.config.model.toUpperCase()
  assert.throws(()=>groups(a,b),/模型标识重复/)
  b.config.model = 'Example-B'
  b.config.display_name = a.config.display_name ?? a.config.model
  assert.throws(()=>groups(a,b),/模型显示名重复/)
})
test('reject missing, repeated or invalid samples and incompatible settings', () => {
  for (const mutate of [
    x=>x.tasks.pop(), x=>x.tasks[0].task_id='T02', x=>x.tasks[1].task_id='T54',
    x=>x.tasks[1].run_2=null, x=>x.tasks[1].run_2=-1, x=>x.tasks[2].run_1=100.01,
    x=>x.tasks[1].run_3='0', x=>delete x.tasks[1].run_2, x=>x.config.trials_per_task=2,
    x=>x.config.max_steps_per_trial=100, x=>x.config.agent='unknown',
    x=>x.config.task_set_sha256='different', x=>x.config.model='<b>model</b>',
    x=>x.config.captured_at='2026-02-30T15:45:00Z', x=>x.config.captured_at='2026-12-01',
    x=>x.tasks[0].mean=33, x=>x.tasks[1].raw_name='unapproved field', x=>x.unexpected=true
  ]) {
    const r = fixture()
    mutate(r)
    assert.throws(()=>parse(r))
  }
})
test('legacy workbook metadata can be converted to a valid public JSON', () => {
  assert.equal(isoDate('2026-12-20 15:45 AEDT'),'2026-12-20T15:45+11:00')
  const raw = fixture()
  raw.tasks[0].mean = -1
  raw.tasks[0].topic = 'ignored'
  const converted = parseResult(raw,protocol,{legacy:true})
  const exported = sourceResult(converted.config,converted.scores)
  assert.deepEqual(parse(exported).scores,sample.scores)
  assert.ok(!('topic' in exported.tasks[0]))
})
test('reject unsafe or ambiguous catalog entries', () => {
  for (const mutate of [x=>x.tasks.reverse(),x=>x.tasks[0].intro='<script>',x=>x.tasks[0].extra='private']) {
    const copy = structuredClone(catalog)
    mutate(copy)
    assert.throws(()=>validateCatalog(copy))
  }
})
test('the public deployment keeps the existing domain and privacy notice', async () => {
  const file = path => readFile(new URL('../public/'+path,import.meta.url),'utf8')
  assert.equal((await file('CNAME')).trim(),'benchmark.sec4.si')
  assert.match(await file('index.html'),/metric\.sec4\.si\/privacy/)
  assert.match(await file('index.html'),/BENCHMARK_DATA/)
})
