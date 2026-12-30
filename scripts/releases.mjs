// A single, newest-first history drives the UI, metadata and GitHub release notes.
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const clean = text => typeof text === 'string' && text.trim().length > 0 &&
  !/[<>&\u0000-\u001f]/.test(text)
const fields = (record,keys) => record && typeof record === 'object' &&
  Object.keys(record).length === keys.length && keys.every(key=>Object.hasOwn(record,key))

function newer(a,b) {
  const rhs = b.split('.').map(Number)
  const diff = a.split('.').map((n,i)=>Number(n)-rhs[i])
  return (diff.find(n=>n!==0) ?? 0) > 0
}

export function validateReleases(entries, packageVersion) {
  if (!Array.isArray(entries) || !entries.length) throw Error('缺少发布说明。')
  for (const [i,item] of entries.entries()) {
    if (!fields(item,['version','date','title','summary','sections'])) throw Error('发布说明字段不完整或含额外字段。')
    const {version,date,title,summary,sections} = item
    if (typeof version !== 'string' || !semver.test(version) ||
        !version.split('.').every(v=>Number.isSafeInteger(Number(v)))) {
      throw Error('版本号须采用 X.Y.Z 格式。')
    }
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) {
      throw Error('发布日期无效。')
    }
    if (i && (!newer(entries[i-1].version,version) || entries[i-1].date < date)) {
      throw Error('请按版本号和日期倒序排列，不可复用版本号。')
    }
    if (![title,summary].every(clean) || !Array.isArray(sections) || !sections.length ||
        sections.some(s=>!fields(s,['title','body']) || !clean(s.title) || !clean(s.body))) {
      throw Error('请提供完整的纯文本发布说明。')
    }
  }
  if (entries[0].version !== packageVersion) throw Error('首条发布记录应与 package.json 版本一致。')
  return entries
}

export function markdown({version,date,summary,title,sections}) {
  const tag = 'v'+version
  return [
    '## '+title,
    'Bench '+tag+' · '+date,
    summary,
    ...sections.map(section=>'### '+section.title+'\n\n'+section.body),
    '[站内发布说明](https://benchmark.sec4.si/#releases/'+tag+') · '+
    '[本版数据快照](https://github.com/sec4si/benchmark-site/tree/'+tag+'/data) · '+
    '[研究报告](https://benchmark.sec4.si/#report)'
  ].join('\n\n')+'\n'
}
