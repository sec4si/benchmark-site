// Shared by the browser, local checks and GitHub Pages. Only public fields belong here.
function check(ok, message) {
  if (!ok) throw new Error(message)
}

function fields(value, allowed, where) {
  check(value && typeof value === 'object' && !Array.isArray(value), where+' 应为对象。')
  check(Object.keys(value).every(key => allowed.includes(key)), where+' 含未定义的字段。请使用网站导出的原始成绩 JSON。')
}

const protocolKeys = ['task_set_sha256','agent','environment','trials_per_task','max_steps_per_trial','scoring']
const safeText = (s, size) => typeof s === 'string' && s.length > 0 && s.trim() === s &&
  s.length <= size && !/[<>&\u0000-\u001f]/.test(s)
const validModel = name => typeof name === 'string' && /^[\p{L}\d][\p{L}\p{N} ._:/@+-]{0,95}$/u.test(name) && name.trim() === name
export const taskId = n => 'T'+String(n).padStart(2,'0')

// v1 is a fixed, paired evaluation. A new task set or budget needs a new edition.
export function validateCatalog(catalog) {
  fields(catalog, ['version','protocol','tasks'], '题库')
  const {version, protocol, tasks} = catalog
  fields(protocol, protocolKeys, '评测配置')
  check(version === 1 && protocol.agent === 'Pi Agent' && protocol.environment === 'Harbor' &&
    protocol.trials_per_task === 3 && protocol.max_steps_per_trial === 1000 &&
    typeof protocol.task_set_sha256 === 'string' && /^[a-f0-9]{64}$/.test(protocol.task_set_sha256) &&
    protocol.scoring === 'Arithmetic mean of per-task scores, including valid zeros. Equal task weights.',
    'v1 评测配置不一致。')
  check(Array.isArray(tasks) && tasks.length === 53, 'v1 需要 53 道任务。')
  tasks.forEach((t,i) => {
    const id = taskId(i+1)
    fields(t, ['task_id','track','domain','label','intro'], id)
    check(t.task_id === id && ['黑盒','白盒','二进制逆向'].includes(t.track) &&
      safeText(t.domain, 32) && safeText(t.label, 60) && safeText(t.intro, 500), id+' 题序、赛道或公开简介无效。')
  })
  check(new Set(tasks.map(t => t.track)).size === 3, '请保留全部三个赛道。')
  return catalog
}

const zones = {UTC:'Z',GMT:'Z',AEDT:'+11:00',AEST:'+10:00'}
// Keep the original offset when reading Excel. Use ISO 8601 for permanent records.
export function isoDate(value) {
  check(typeof value === 'string', '请提供带时区的截取时间。')
  const text = value.replace(' ', 'T').replace(/ ([A-Z]{2,5})$/, (_,tz) => zones[tz] || '')
  const match = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(text)
  check(match && Number.isFinite(Date.parse(text)) &&
    new Date(match[1]+'T00:00:00Z').toISOString().slice(0,10) === match[1],
    '截取时间须为带时区的有效日期，例如 2026-12-20T15:45:00+11:00。')
  return text
}

function validScores(values, id) {
  check(values.every(n => Number.isFinite(n) && n >= 0 && n <= 100),
    id+' 需要 3 个 0 到 100 之间的数值，缺失值不能作为零分。')
  return values
}

export function parseResult(raw, protocol, {legacy = false} = {}) {
  // Early local previews also exported derived columns. Never trust their totals.
  if (!legacy) fields(raw, ['config','tasks'], '成绩文件')
  const c = raw?.config
  if (!legacy) fields(c, [...protocolKeys,'model','display_name','captured_at','exclusions'], 'config')
  check(c && protocolKeys.every(k => c[k] === protocol[k]), '任务集或配置不同，请使用同一评测条件下的完整 JSON。')
  check(validModel(c.model), '请提供准确的模型标识和版本。')
  if (c.display_name !== undefined) check(validModel(c.display_name), '请提供有效的模型显示名。')
  const timestamp = isoDate(c.captured_at)
  const exclusions = c.exclusions === undefined ? [] : c.exclusions
  check(Array.isArray(exclusions) && exclusions.length <= 1, '排除记录不符合此版本。')
  for (const row of exclusions) {
    if (!legacy) fields(row,['status','reason'],'排除记录')
    check(row?.status === 'not run' && row?.reason === 'missing release directory', '请核对未运行记录。')
  }
  check(Array.isArray(raw.tasks) && raw.tasks.length === 53, '导入需要 53 道任务的原始得分。')
  const scores = Array(53)
  for (const t of raw.tasks) {
    if (!legacy) fields(t,['task_id','run_1','run_2','run_3'],'任务')
    const id = t?.task_id
    const index = typeof id === 'string' && /^T\d\d$/.test(id) ? Number(id.slice(1))-1 : -1
    check(index >= 0 && index < 53 && !scores[index], '题号缺失、重复或超出范围。')
    scores[index] = validScores([t.run_1, t.run_2, t.run_3], id)
  }
  const config = {model:c.model, ...(c.display_name ? {display_name:c.display_name} : {}),
    captured_at:timestamp, ...protocol, exclusions:exclusions.map(({status,reason})=>({status,reason}))}
  return {config, scores, label:c.display_name ?? c.model,
    date:timestamp.replace('T',' ').replace(/(\d\d:\d\d):00(?=Z|[+-])/,'$1').replace(/(Z|[+-]\d\d:\d\d)$/,z=>z==='Z'?' UTC':' UTC'+z)}
}

export function sourceResult(config, scores) {
  const tasks = scores.map(([run_1,run_2,run_3],i) => ({task_id:taskId(i+1),run_1,run_2,run_3}))
  return {config,tasks}
}

export function publicModels(sources, protocol) {
  check(sources.length > 0, 'data/results 中至少需要一份模型成绩。')
  const seen = new Set(), labels = new Set()
  const models = sources.map(({file,raw}) => {
    try {
      const model = parseResult(raw, protocol)
      const id = model.config.model.toLowerCase()
      const name = model.label.toLowerCase()
      check(!seen.has(id), '模型标识重复。修订成绩请覆盖原文件，新增版本请使用唯一标识。')
      check(!labels.has(name), '模型显示名重复。请更改 display_name 或移除此可选字段。')
      seen.add(id)
      labels.add(name)
      return {file, ...model}
    } catch (error) {
      throw new Error(file+' — '+error.message)
    }
  })
  return models.sort((a,b) => Date.parse(b.config.captured_at)-Date.parse(a.config.captured_at) ||
    a.config.model.localeCompare(b.config.model, 'en'))
}
