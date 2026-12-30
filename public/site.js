import { parseResult, sourceResult } from './schema.js'

const {catalog,models:database,releases}=JSON.parse(document.getElementById('benchmark-data').textContent)
const benchTag='v'+releases[0].version
const {protocol:baseConfig,tasks:topics}=catalog
const taskSet=baseConfig.task_set_sha256
const domains=[...new Set(topics.map(t=>t.domain))]
const tracks=['黑盒','白盒','二进制逆向']
const publishedCount=database.length
let active=0,leftModel=0,rightModel=database.length>1?1:-1,privateNames=null,showNames=false
let latestView,exportNow,noticeTimer
const el=id=>document.getElementById(id)
const requireValid=(b,msg)=>{if(!b)throw new Error(msg)}
function route(){
 const [hash,anchor]=location.hash.slice(1).split('/')
 const key=new Map([['models','d'],['analysis','f'],['compare','c'],['report','e'],['releases','r']]).get(hash)
 if(!key && latestView && hash && el(hash))return
 const view=key||(['e','f','c'].find(s=>new URLSearchParams(location.search).get('style')===s)||'d')
 if(el('detail').open)el('detail').close()
 latestView=view
 document.documentElement.dataset.view=view
 render(view)
 const section=anchor||(!key&&hash)
 if(section&&el(section)&&!(view==='r'&&section===benchTag))el(section).scrollIntoView()
 else window.scrollTo(0,0)
}
el('detail').addEventListener('close',()=>{
 if(!el('detail').open&&/^#analysis\/T\d\d$/.test(location.hash))history.replaceState(null,'','#analysis')
})
window.addEventListener('hashchange',route)
document.addEventListener('click',e=>{
 const a=e.target.closest('a[href^="#"]')
 if(!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)return
 const id=a.getAttribute('href').slice(1)
 if(!el(id))return
 const parent={d:'models',f:'analysis',e:'report',c:'compare',r:'releases'}[latestView]
 e.preventDefault()
 const next='#'+parent+'/'+id
 if(next!==location.hash)history.pushState({section:id},'',next)
 el(id).scrollIntoView()
 if(id==='main')el(id).focus({preventScroll:true})
})
document.addEventListener('click',e=>{
 const load=e.target.closest('[data-import]')
 if(load){
   el('import-msg').textContent=''
   el('inputfile').value=''
   el('ingest').showModal()
 }
 if(e.target.closest('[data-close]'))e.target.closest('dialog').close()
})
function notice(text){
 const bar=el('status')
 bar.hidden=false;bar.textContent=text;clearTimeout(noticeTimer)
 noticeTimer=setTimeout(()=>bar.hidden=true,6000)
}
async function readXML(zip,path){
 const part=zip.file(path)
 requireValid(part,'找不到逐题成绩表，请确认工作簿格式。')
 const xml=await new Promise((resolve,reject)=>{
  const chunks=[];let bytes=0
  const stream=part.internalStream('uint8array')
  stream.on('data',chunk=>{
    bytes+=chunk.length
    if(bytes>2500000){stream.pause();reject(Error('工作表过大，仅支持单份逐题成绩表。'));return}
    chunks.push(chunk)
  }).on('error',reject).on('end',()=>resolve(new Blob(chunks).text())).resume()
 })
 requireValid(!xml.includes('<!DOCTYPE'),'只支持标准 Excel 工作表。')
 const doc=new DOMParser().parseFromString(xml,'application/xml')
 requireValid(!doc.querySelector('parsererror'),'无法解析工作表。')
 return doc
}
async function excel(file){
 const zip=await JSZip.loadAsync(await file.arrayBuffer())
 const sheet=await readXML(zip,'xl/worksheets/sheet1.xml')
 const shared=zip.file('xl/sharedStrings.xml')?Array.from((await readXML(zip,'xl/sharedStrings.xml')).querySelectorAll('si'),x=>x.textContent):[]
 const data={}
 for(const c of sheet.querySelectorAll('sheetData c')){
   const v=c.querySelector('v')?.textContent
   data[c.getAttribute('r')]=c.getAttribute('t')==='s'?shared[+v]:c.getAttribute('t')==='inlineStr'?c.querySelector('is')?.textContent:v
 }
 const fields=(data.A2||'').split('|').map(s=>s.trim())
 requireValid(/Harbor/i.test(data.A1||'') && fields[2]==='Pi Agent' && /^每题\s*3\s*次$/.test(fields[3])&&/^每次最多\s*1,?000\s*步$/.test(fields[4]),'运行条件不同，暂不并入当前对比。')
 const model=fields[1]?.match(/^模型[：:]\s*(.+)$/)?.[1]
 const date=fields[0]?.match(/^截取时间[：:]\s*(\d{4}-\d\d-\d\d \d\d:\d\d [A-Z]{2,5})$/)?.[1]
 requireValid(date,'缺少原表的截取时间和时区。')
 requireValid(+data.B3===159 && +data.D3===159 && +data.F3===53&&data.C5==='第1次'&&data.D5==='第2次'&&data.E5==='第3次','请提供 53 题、159 次有效试验的同格式逐题成绩表。')
 const names=[],scores=[]
 for(let i=6;i<=58;i++){
   requireValid(+data['A'+i]===i-5 && +data['G'+i]===3 && data['H'+i]==='完成','题目编号或完成状态异常。')
   names.push(data['B'+i])
   const r=['C','D','E'].map(k=>data[k+i]?.trim()?Number(data[k+i]):NaN)
   requireValid(Math.abs((r[0]+r[1]+r[2])/3-Number(data['F'+i]))<=.000051,'单题均分复算不一致，请检查第 '+(i-5)+' 题。')
   scores.push(r)
 }
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(names)))
 const check=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
 requireValid(check===taskSet,'任务或题序不匹配，不能按题号直接比较。')
 requireValid(Math.abs(scores.flat().reduce((s,v)=>s+v,0)/159-Number(data.H3))<=.000051,'总均分复算不一致。')
 const exclusions=data.H59==='未运行'&&data.A4?.includes('缺发行目录')?[{status:'not run',reason:'missing release directory'}]:[]
 const record=sourceResult({...baseConfig,model,captured_at:date,exclusions},scores)
 return {...parseResult(record,baseConfig),names}
}
async function json(file){
 return parseResult(JSON.parse(await file.text()),baseConfig,{legacy:true})
}
el('example-json').onclick=()=>exportNow('json')
el('add').onclick=async()=>{
 const file=el('inputfile').files[0]
 const msg=el('import-msg')
 if(!file){msg.textContent='请选择 Excel 或 JSON 文件。';return}
 el('add').disabled=true
 try{
   requireValid(file.size<=4000000 && /\.(xlsx|json)$/i.test(file.name),'请选择不超过 4 MB 的同格式 Excel 或 JSON。')
   const candidate=await (/\.json$/i.test(file.name)?json(file):excel(file))
   const key=candidate.config.model
   const exists=database.findIndex(r=>r.config.model.toLowerCase()===key.toLowerCase())
   if(exists!==-1){
     requireValid(JSON.stringify(database[exists].scores)===JSON.stringify(candidate.scores),'同名模型已有不同成绩，请为不同版本使用唯一标识。')
     requireValid(candidate.names,'此模型与成绩已存在，无需重复导入。')
     active=exists
   }else{
     leftModel=active;active=database.length;rightModel=active
     // A copied JSON template may still have the old display name.
     if(database.some(m=>m.label.toLowerCase()===candidate.label.toLowerCase())){
       candidate.label=key
       delete candidate.config.display_name
     }
     database.push({config:candidate.config,label:candidate.label,date:candidate.date,scores:candidate.scores})
   }
   if(candidate.names)privateNames=candidate.names
   el('ingest').close()
   const destination=exists!==-1?'analysis':'compare'
   if(location.hash==='#'+destination)route()
   else location.hash=destination
   notice(exists===-1?'已导入 '+key+'。可按题对照同一配置下的成绩。':'原表核验通过。可在任务分析中选择显示原始题号。')
 }catch(e){msg.textContent=e instanceof SyntaxError||!/[一-龥]/.test(e.message)?'文件解析失败，请使用同版式的逐题表或本站 JSON。':e.message}
 finally{el('add').disabled=false}
}
function releaseHistory(){
  const github='https://github.com/sec4si/benchmark-site'
  const versions=releases.map(({version,date,title,summary,sections},i)=>{
    const tag='v'+version
    return `<section class="release-entry" id="${tag}" aria-labelledby="release-${tag}">
      <div class="release-id">
        <a href="#releases/${tag}" aria-label="Bench ${tag} 的固定链接">${tag}</a>
        <time datetime="${date}">${date}</time>
        ${i===0?'<span class="current-release">当前版本</span>':''}
      </div>
      <div class="release-copy">
        <h2 id="release-${tag}">${title}</h2>
        <p class="release-summary">${summary}</p>
        <dl>${sections.map(({title,body})=>`<div><dt>${title}</dt><dd>${body}</dd></div>`).join('')}</dl>
        <div class="release-links">
          <a href="${github}/releases/tag/${tag}">GitHub Release ↗</a>
          <a href="${github}/tree/${tag}/data">本版数据快照 ↗</a>
          <a href="/releases/${tag}.md" download>下载 Markdown ↓</a>
        </div>
      </div>
    </section>`
  })
  return `<div class="release-heading"><div>
    <div class="overline">Agent Security Benchmark</div>
    <h1>发布说明</h1></div>
    <a class="inline" href="#models">返回模型总览 →</a>
  </div>${versions.join('')}`
}

// Render from validated raw trials so all derived views stay in sync.
function render(view){
  const $=(s,node=document)=>node.querySelector(s)
  const $$=(s,node=document)=>Array.from(node.querySelectorAll(s))
  const pad=n=>String(n).padStart(2,'0')
  const fmt=x=>Number(x).toFixed(2)
  const avg=a=>a.reduce((s,n)=>s+n,0)/a.length
  function median(a){
    const v=[...a].sort((x,y)=>x-y)
    return (v[Math.floor((v.length-1)/2)]+v[Math.floor(v.length/2)])/2
  }
  const current=database[active],trials=current.scores
  const detailOf=rows=>rows.map((scores,index)=>{
    const low=Math.min(...scores),high=Math.max(...scores)
    return {...topics[index],id:index+1,scores,low,high,mean:avg(scores),range:high-low,hits:scores.filter(n=>n===100).length}
  })
  const records=detailOf(trials),models=database.map(m=>{
   const all=detailOf(m.scores)
   return {...m,all,mean:avg(all.map(t=>t.mean)),median:median(all.map(t=>t.mean)),spread:avg(all.map(t=>t.range)),
    fixed:all.filter(t=>t.range===0).length,perfect:all.filter(t=>t.low===100).length,zero:all.filter(t=>t.high===0).length,ever:all.filter(t=>t.high===100).length}
  })
  const m=models[active]
  const mean=avg(records.map(x=>x.mean))
  const midpoint=median(records.map(x=>x.mean))
  const breakdown=[0,1,2].map(j=>trials.map(a=>a[j])).concat([trials.flat()]).map(v=>({
   n:v.length,mean:avg(v),zero:v.filter(x=>x===0).length,perfect:v.filter(x=>x===100).length,partial:v.filter(x=>x>0&&x<100).length
  }))
  const config=current.config
  const displayModel=current.label
  const stamp='<time>'+current.date+'</time>'
  const groups=[
   {name:'全部任务',test:r=>true},
   {name:'三次得分相同',test:r=>r.range===0},
   {name:'三次得分有变化',test:r=>r.range>0},
   {name:'同时有零分和满分',test:r=>r.range===100},
   {name:'至少一次满分',test:r=>r.high===100},
   {name:'三次满分',test:r=>r.low===100},
   {name:'三次零分',test:r=>r.high===0},
   {name:'从未满分',test:r=>r.high<100},
   {name:'部分得分且相同',test:r=>r.range===0&&r.low>0&&r.high<100}
  ].map(g=>({...g,n:records.filter(g.test).length}))
  const motifs={
   down:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
   print:'<path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 12h1"/>',
   book:'<path d="M12 6c-4-2-6-2-10-2v15c4 0 6 0 10 2 4-2 6-2 10-2V4c-4 0-6 0-10 2v15"/>',
   list:'<path d="M3 4h18v16H3zM3 9h18M3 14h18M9 9v11"/>',
   find:'<circle cx="10.5" cy="10.5" r="7.2"/><path d="m16 16 5 5"/>',
   sort:'<path d="m6 9 6-6 6 6M6 15l6 6 6-6"/>',
   knobs:'<path d="M3 6h8m5 0h5M3 18h4m5 0h9M3 12h13m5 0h1"/><circle cx="13" cy="6" r="2"/><circle cx="9" cy="18" r="2"/><circle cx="18" cy="12" r="2"/>',
   info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1.8"/>',
   file:'<path d="M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h6"/>'
  }
  const icon=k=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${motifs[k]}</svg>`
  const download=(format='csv',selection=false,label)=>`<button type="button" class="action" data-download="${format}" data-selection="${selection}">${icon('down')}${label||'下载 '+format.toUpperCase()}</button>`
  const printButton=`<button class="action" type="button" data-print>${icon('print')}打印报告</button>`
  const topLink=(iconName,href,text)=>`<a class="action" href="#${href}">${icon(iconName)}${text}</a>`
  const metrics=['任务数','试次数','平均得分','均分中位数','平均极差']
  function exportData(format,list){
    const rows=list.map(t=>({
      task_id:'T'+pad(t.id),track:t.track,domain:t.domain,topic:t.label,run_1:t.scores[0],run_2:t.scores[1],run_3:t.scores[2],
      mean:+t.mean.toFixed(4),range:+t.range.toFixed(2),perfect_count:t.hits
    }))
    if(!rows.length)return
    const csv=format==='csv'
    const content=csv?'\ufeff'+[Object.keys(rows[0]),...rows.map(r=>Object.values(r))].map(a=>a.join(',')).join('\r\n')+'\r\n'
      :JSON.stringify(sourceResult(config,trials),null,2)+'\n'
    const blob=new Blob([content],{type:csv?'text/csv;charset=utf-8':'application/json;charset=utf-8'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob)
    link.download=`sec4si-${benchTag}-${config.model.replace(/[^a-z0-9.-]/gi,'_')}-${current.date.slice(0,10)}-${rows.length}-tasks.${format}`
    document.body.append(link);link.click();link.remove()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
  function trialTable(){
    return `<table class="runs">
      <thead><tr>${['试次','样本数','满分','部分得分','零分','均分'].map(s=>`<th scope="col">${s}</th>`).join('')}</tr></thead>
      <tbody>${breakdown.map((a,j)=>`<tr><th scope="row">${j===3?'合计':'第 '+(j+1)+' 次'}</th>
      <td>${a.n}</td><td>${a.perfect}</td><td>${a.partial}</td><td>${a.zero}</td><td>${fmt(a.mean)}</td></tr>`).join('')}</tbody></table>`
  }
  const limits='成绩表没有提供采样参数、随机种子或逐题评分细则。每题仅有三次观测。模型间的分差可作描述性对照，不能据此确定模型排名或估计实际部署中的成功率。'
  const exclusion='零分是有效观测，计入均分。'+(config.exclusions.length?'另有一道任务因缺少发行目录未运行，未计入 53 道任务。':'')
  const summary=`评测覆盖 53 道安全任务，每题测试三次。159 次有效试验的平均得分为 ${fmt(mean)} 分。${m.ever} 道任务至少一次满分，其中 ${m.perfect} 道三次均为满分。另有 ${m.zero} 道任务三次均为零分。`
  const definition='每道任务取三次得分的算术平均值，再对 53 道任务等权平均。计算使用原始分数，表中均分和极差保留两位小数。'
  const spreadText=`${m.fixed} 道任务的三次得分完全相同，其中 ${m.perfect} 道始终满分，${m.zero} 道始终零分，${groups[8].n} 道得分介于两者之间。${groups[2].n} 道任务的得分有变化，其中 ${groups[3].n} 道既出现过零分，也出现过满分。`
  const meta=`<dl class="meta">${[['Bench 版本',benchTag],['模型标识',config.model],['智能体','Pi Agent'],['运行环境','Harbor'],['每题试次','3 次'],['单次步数上限','1,000 步'],['截取时间',stamp]].map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`

  const chooseModel=(index,id,label,except=-1)=>`<label class="model-select"><span>${label}</span><select aria-label="${label}" id="${id}">${models.map((m,i)=>`<option value="${i}" ${i===index?'selected':''} ${i===except?'disabled':''}>${m.label}</option>`).join('')}</select></label>`
  const statusFor=t=>t.low===100?'三次满分':t.high===0?'三次零分':t.range===0?'三次相同，部分得分':t.range===100?'零分与满分并存':'得分有变化'
  function modelTitle(){
   return `<div class="profile">
    <div class="who"><div class="overline">当前模型　/　实验结果</div><h1>${displayModel}</h1>
    <p><code>${config.model}</code><span>Pi Agent</span><span>Harbor</span></p></div>
    <div class="actions">${models.length>1?chooseModel(active,'model','切换模型'):''}${topLink('book','protocol','评测方法')}${download('csv',false,'下载成绩')}</div>
   </div>
   <div class="scope-intro"><p>从<button class="inline" data-task="2">异步导出授权</button>到<button class="inline" data-task="1">固件验证</button>，53 道题考察智能体分析服务行为、审查源码和理解二进制程序的能力。</p><a href="#scope">浏览 3 个赛道与 ${domains.length} 个领域 ↓</a></div>`
  }
  function directory(){
   const headings=['模型及版本','平均得分','平均极差','三次得分相同','三次满分','三次零分']
   return `<section class="overview">
    <div class="caption"><h2>模型成绩 <small>${models.length} 个模型</small></h2><span>53 道任务 · 每题 3 次 · 每次最多 1,000 步</span></div>
    <table class="summary registry">
      <thead><tr>${headings.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead>
      <tbody>${models.map((model,j)=>`<tr class="${j===active?'selected':''}">
        <td data-label="模型及版本"><button class="model-link" data-active="${j}">${model.label}</button>
        <small>${model.date}${j>=publishedCount?' · 本地导入':''}</small></td>
        ${[fmt(model.mean),fmt(model.spread),model.fixed+' / 53',model.perfect+' / 53',model.zero+' / 53'].map((v,k)=>`<td data-label="${headings[k+1]}">${v}</td>`).join('')}
       </tr>`).join('')}</tbody>
     </table>
     <div class="note">${icon('info')}<span>极差为同题三次得分的最高值减最低值。平均极差越小，观察到的波动越小。三次得分相同也可能是三次零分。</span></div>
   </section>`
  }
  function stability(){
   return `<div class="stability">
     <div class="fig-heading"><h3>任务得分稳定性</h3><span>共 53 题</span></div>
     <div class="stability-list">${[[5,'三次满分'],[8,'三次相同，部分得分'],[6,'三次零分'],[2,'三次得分有变化']].map(([index,label])=>`<button data-class="${index}"><span>${label}</span><i><i style="width:${groups[index].n/53*100}%"></i></i><b>${groups[index].n} 题</b><span>${(groups[index].n/53*100).toFixed(1)}%</span></button>`).join('')}</div>
     <p class="subnote">${groups[3].n} 道题同时出现过零分与满分。<button class="inline" data-class="3">查看这些题</button></p>
   </div>`
  }
  function showTask(id,sequence=records,moveTo){
   const at=sequence.findIndex(t=>t.id===id)
   const modal=el('detail'),t=records[id-1]
   const markup=`<div class="dialog-top"><h2 id="detail-h">任务 T${pad(id)}</h2><button data-close aria-label="关闭">×</button></div>
     <div class="topic-meta">${t.track}　/　${t.domain}</div>
     <h3 class="topic-title">${t.label}</h3><p>${t.intro}</p>
     <div id="local-name" ${!showNames?'hidden':''}></div>
     <p><b>${displayModel}</b>　${statusFor(t)}</p>
     <div class="three">${t.scores.map((score,i)=>`<div><span>第 ${i+1} 次</span><div><i style="width:${score}%"></i></div><strong>${score}</strong></div>`).join('')}</div>
     <h3>同题模型表现</h3>
     <table class="task-models"><thead><tr><th>模型</th><th>三次得分</th><th>均分</th><th>极差</th></tr></thead>
      <tbody>${models.map(m=>{const s=m.all[id-1];return `<tr><td>${m.label}</td><td>${s.scores.join(' / ')}</td><td>${fmt(s.mean)}</td><td>${fmt(s.range)}</td></tr>`}).join('')}</tbody>
     </table>
     <p>极差只描述本题三次观测的波动幅度。所有模型均使用 Pi Agent 和 Harbor，每次最多 1,000 步。</p>
     <div class="pager"><button id="prev-task" ${at===0?'disabled':''}>上一题</button>${at+1} / ${sequence.length}<button id="next-task" ${at+1===sequence.length?'disabled':''}>下一题</button></div>`
   modal.innerHTML=markup
   if(showNames&&privateNames)el('local-name').textContent=privateNames[id-1]
   el('prev-task').onclick=()=>showTask(sequence[at-1].id,sequence,'prev-task')
   el('next-task').onclick=()=>showTask(sequence[at+1].id,sequence,'next-task')
   if(moveTo){const next=el(moveTo);(next.disabled?modal.querySelector('[data-close]'):next).focus({preventScroll:true})}
   if(!modal.open)modal.showModal()
   modal.scrollTop=0
  }
  function pairwise(){
   const a=models[leftModel],b=models[rightModel]
   const metrics=[['平均得分',m=>m.mean],['任务均分中位数',m=>m.median],['平均极差',m=>m.spread],['三次得分相同的任务数',m=>m.fixed],['三次满分的任务数',m=>m.perfect],['三次零分的任务数',m=>m.zero]]
   const delta=x=>Math.abs(x)<1e-8?'0.00':(x>0?'+':'')+x.toFixed(Math.abs(x)<.01?4:2)
   const pairs=b?b.all.map((t,i)=>({t,other:a.all[i],d:t.mean-a.all[i].mean})).sort((x,y)=>Math.abs(y.d)-Math.abs(x.d)||x.t.id-y.t.id):[]
   return `<section class="pairs">
   <div class="title-row"><div><h1>同题模型对比</h1>
   <p>按相同的 53 道任务配对。Pi Agent · Harbor · 每题 3 次 · 每次最多 1,000 步</p></div></div>
   <div class="picks">${chooseModel(leftModel,'left-model','基准模型 A',rightModel)}
   ${b?chooseModel(rightModel,'right-model','对照模型 B',leftModel):'<div><span>对照模型 B</span><button class="action" data-import>导入第二份成绩</button></div>'}
   ${b?'<button class="action" id="swap">交换 A / B</button>':''}</div>
   <p class="notice">${b?'差值按 B 减 A 计算。分数越高表示任务得分越高，极差越小表示三次得分越接近。':'目前只有一个模型的实测成绩。导入另一份匹配的 Excel 或 JSON 后，可比较总体指标和每道任务。'}</p>
   <table class="pair-table"><thead><tr><th>评测指标</th><th>模型 A</th>${b?'<th>模型 B</th><th>差值</th>':''}</tr></thead>
   <tbody>${metrics.map(([k,fn],i)=>`<tr><th>${k}</th><td>${i<3?fmt(fn(a)):fn(a)}</td>${b?`<td>${i<3?fmt(fn(b)):fn(b)}</td><td>${delta(fn(b)-fn(a))}</td>`:''}</tr>`).join('')}</tbody></table>
   <p class="note">只核对任务集、智能体、环境、试次数与步数上限。评分规则、推理参数和随机种子没有统一记录，差值仅用于描述本次观测。</p>
   ${b?`<h2>逐题差异</h2><p>按均分差值的绝对值排序。B 得分更高 ${pairs.filter(v=>v.d>1e-8).length} 题，得分相同 ${pairs.filter(v=>Math.abs(v.d)<=1e-8).length} 题，得分更低 ${pairs.filter(v=>v.d< -1e-8).length} 题。</p>
   <table class="pair-table"><thead><tr><th>任务</th><th>A 均分</th><th>B 均分</th><th>均分差</th><th>A 极差</th><th>B 极差</th></tr></thead>
   <tbody>${pairs.map(({t,other,d})=>`<tr><td><button class="inline" data-task="${t.id}">T${pad(t.id)}<span class="pair-name"> ${t.label}</span></button></td><td>${fmt(other.mean)}</td><td>${fmt(t.mean)}</td><td>${delta(d)}</td><td>${fmt(other.range)}</td><td>${fmt(t.range)}</td></tr>`).join('')}</tbody></table>`:''}
   </section>`
  }

  const configText=`<p>模型 <code>${config.model}</code> 通过 Pi Agent 在 Harbor 中运行。每题 3 次，每次最多 1,000 步，共获得 159 次有效得分。${exclusion}</p>`
  const methods=`<section class="methods" id="protocol">
    <div><h2>评测配置</h2>${meta}</div>
    <div><h2>指标定义与局限</h2>
      <p><b>平均得分</b>　${definition}</p>
      <p><b>重复性</b>　均分中位数是任务均分排序后的中间值。极差等于同一任务的最高分减去最低分。极差为零表示三次得分相同。</p>
      <p><b>样本范围</b>　${exclusion}</p>
      <p><b>局限</b>　${limits}</p>
    </div>
  </section>`
  const resources=`<section class="resources"><div><h2>数据与复算</h2><p>数据源为 ${displayModel} 与 Pi Agent 的逐题成绩。题号沿用原表。中文短标题和领域为编辑归类，赛道来自任务清单。CSV 含各次得分，JSON 含原始得分与评测配置，可直接用于更新数据。打印版含全部任务。<a class="inline" href="/data/index.json" target="_blank" rel="noopener noreferrer">公开数据索引 ↗</a></p></div>
  <div class="actions">${download()}${download('json')}${printButton}</div></section>`
  const taskPanel=`<section class="task-panel" id="tasks">
    <div class="list-top"><h2>逐题成绩</h2><span>点击题目查看介绍、三次得分和模型对比</span></div>
    <div class="scope-controls"><label class="field">赛道<select id="track"><option value="">全部赛道</option>${tracks.map(v=>`<option>${v}</option>`).join('')}</select></label>
    <label class="field">领域<select id="domain"><option value="">全部领域</option>${domains.map(v=>`<option>${v}</option>`).join('')}</select></label>
    ${privateNames?`<label class="names"><input type="checkbox" id="names" ${showNames?'checked':''}> 显示原始题号</label>`:''}</div>
    <div class="tools">
      <label class="field group-field">任务分组<select id="group" aria-label="任务分组">${groups.map((g,i)=>`<option value="${i}">${g.name}（${g.n}）</option>`).join('')}</select></label>
      <label class="field">排序<select id="order" aria-label="数据排序">${[['id','题号升序'],['-id','题号降序'],['-mean','均分降序'],['mean','均分升序'],['-range','极差降序'],['range','极差升序'],['-r1','第一次降序'],['r1','第一次升序'],['-r2','第二次降序'],['r2','第二次升序'],['-r3','第三次降序'],['r3','第三次升序']].map(([v,s])=>`<option value="${v}">${s}</option>`).join('')}</select></label>
      <label class="query">${icon('find')}<input type="search" id="query" placeholder="题号或关键词" aria-label="题号或关键词" maxlength="70"></label>
      <button type="button" id="reset">重置</button>
      ${download('csv',true,'导出所选 CSV')}
    </div>
    <p class="subnote" id="selection" aria-live="polite"></p>
    <div class="key-range"><span><i></i>最低至最高分</span><span><em></em>任务均分</span></div>
    <table class="tasks" aria-label="逐题成绩和极差">
      <thead><tr>${[['id','题目'],['interval','得分范围'],['r1','第 1 次'],['r2','第 2 次'],['r3','第 3 次'],['mean','均分'],['range','极差']].map(([id,label])=>id==='interval'?'<th class="interval" scope="col"><div class="scale"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div></th>':`<th scope="col"><button data-order="${id}">${label}${icon('sort')}</button></th>`).join('')}</tr></thead>
      <tbody id="rows"></tbody>
    </table>
    <div class="pager"><span id="count"></span><div><button id="back">上一页</button><span id="page"></span><button id="next">下一页</button></div></div>
  </section>`
  function distribution(){
   return `<div class="bar-fig">
    <div class="fig-heading"><h3>逐题均分分布</h3><div class="modes" role="group" aria-label="图表排序"><button data-mode="mean" aria-pressed="true">按均分</button><button data-mode="id" aria-pressed="false">按题号</button></div></div>
    <div class="chart-space">
      <div class="guides">${[100,75,50,25,0].map(y=>`<span style="bottom:${y}%"><i>${y}</i></span>`).join('')}</div>
      <div id="bars" aria-label="每道任务的三次平均得分"></div>
      <div class="reference" style="bottom:${mean}%"></div>
    </div>
    <div class="chart-read"><span class="dash">总体均分 ${fmt(mean)}</span><span id="hot" aria-live="polite">选取柱形查看单题</span></div>
   </div>`
  }
  function stacked(){
   return `<div class="stacked">
     <div class="fig-heading"><h3>各试次得分构成</h3><span>每次 53 题</span></div>
     <div class="stacks">
       <div class="stack-row keys"><span></span><div><span>满分</span><span>部分得分</span><span>零分</span></div><span>均分</span></div>
       ${breakdown.slice(0,3).map((r,i)=>`<div class="stack-row">
          <span>第 ${i+1} 次</span><div class="band">${[r.perfect,r.partial,r.zero].map((n,k)=>`<span style="flex:${n}" title="${['100 分','0 至 100 分之间','0 分'][k]}，${n} 题">${n}</span>`).join('')}</div>
          <b>${fmt(r.mean)}</b></div>`).join('')}
     </div>
     <p class="subnote">分段标示任务数。部分得分指高于 0 分、低于 100 分。</p>
   </div>`
  }
  function subjectOverview(){
    const sections=tracks.map((track,i)=>{
      const row=records.filter(t=>t.track===track)
      return `<button class="field-summary" data-track="${track}">
        <span><b>${track}</b>${row.length} 题</span>
        <p>${['依据运行中的服务与外部响应，评估业务授权、协议行为和异常证据。','结合可见实现，分析数据流、访问控制、内核及网络组件的状态约束。','从原生程序还原执行过程，分析固件和工作进程中的数据边界。'][i]}</p>
        <div><span>均分 <strong>${fmt(avg(row.map(t=>t.mean)))}</strong></span><span>平均极差 <strong>${fmt(avg(row.map(t=>t.range)))}</strong></span></div>
      </button>`
    })
    return `<section id="scope"><div class="caption"><h2>题库与评测领域</h2><span>3 个赛道 · ${domains.length} 个主题领域</span></div>
     <div class="field-grid">${sections.join('')}</div>
     <div class="topic-strip">${domains.map(d=>`<button data-domain="${d}">${d} <span>${records.filter(t=>t.domain===d).length}</span></button>`).join('')}</div>
     <p class="subnote">赛道沿用任务清单，中文简介和主题领域按题目内容整理。选择赛道或领域可查看逐题成绩。各赛道题量不同，均分仅供参考。</p></section>`
  }
  function overview(){
   return `${modelTitle()}${directory()}
   <section class="figures">${distribution()}${stability()}</section>
   ${subjectOverview()}${taskPanel}
   <section class="figures extra">${stacked()}<div><h3>试次之间</h3><p>${spreadText}</p></div></section>${methods}${resources}`
  }
  function setGraph(mode){
    const sorted=records.slice().sort((a,b)=>a[mode]-b[mode]||a.id-b.id)
    $$('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===mode))
    $('#bars').innerHTML=sorted.map(t=>`<button class="bar" data-point="${t.id}" aria-label="查看 T${pad(t.id)}，均分 ${fmt(t.mean)}"><span style="height:${t.mean}%"></span></button>`).join('')
    $('#hot').textContent='选取柱形查看单题'
    $$('.bar').forEach(b=>{
      const r=records[+b.dataset.point-1]
      b.onpointerenter=b.onfocus=()=>$('#hot').textContent=`T${pad(r.id)}　均分 ${fmt(r.mean)}`
      b.onclick=()=>showTask(r.id)
    })
  }
  function explorer(){
   return `<div class="explorer-title">
    <div><h1>任务得分与波动</h1><p>${displayModel} <span>·</span> Pi Agent <span>·</span> Harbor</p></div>
    <div class="actions">${models.length>1?chooseModel(active,'model','切换模型'):''}${topLink('book','protocol','评测方法')}${printButton}</div>
   </div>
   <div class="desk">
    <aside class="sidebar"><h2>${icon('knobs')}任务分组</h2>
     ${groups.map((g,i)=>`${i===1||i===4?'<h3>'+(i===1?'试次间差异':'得分条件')+'</h3>':''}<button data-group="${i}">${g.name}<span>${g.n}</span></button>`).join('')}
     <p class="subnote">各筛选条件可重叠。统计量随所选任务更新。</p>
     <div class="sidestamp">数据截取时间<br>${stamp}</div>
    </aside>
    <div class="workbench"><dl class="numbers" aria-live="polite"></dl>${taskPanel}</div>
   </div>${methods}${resources}`
  }

  const reportTitle='<span>智能体安全任务的</span><wbr><span>得分与稳定性</span>'
  const trackTable=()=>`<table class="runs by-track">
  <thead><tr><th scope="col">赛道</th><th scope="col">题量</th><th scope="col">均分</th><th scope="col">平均极差</th><th scope="col">三次满分</th></tr></thead>
  <tbody>${tracks.map(name=>{
   const subset=records.filter(t=>t.track===name)
   return `<tr><th scope="row">${name}</th><td>${subset.length}</td><td>${fmt(avg(subset.map(t=>t.mean)))}</td><td>${fmt(avg(subset.map(t=>t.range)))}</td><td>${subset.filter(t=>t.low===100).length}</td></tr>`
  }).join('')}</tbody></table>`
  function article(){
   const sections=[['abstract','摘要'],['setup','评测设计'],['observations','逐次结果'],['repeat','任务内差异'],['limits','局限性'],['tasks','附录　逐题成绩']]
   return `<div class="article-layout">
   <article>${models.length>1?chooseModel(active,'model','切换模型'):''}
     <div class="folio"><span>技术报告 · Bench ${benchTag}</span><span>数据截取于 ${stamp}</span></div>
     <h1>${reportTitle}</h1>
     <div class="byline">${displayModel} 与 Pi Agent 在 Harbor 上的 53 题评测</div>
     <section class="abstract" id="abstract"><p><strong>摘要</strong>${summary}</p></section>
     <section id="setup"><h2>1　评测设计</h2>${configText}
      <p>任务包括 ${tracks.map(t=>records.filter(r=>r.track===t).length+' 道'+t).join('、')}题。黑盒题依据服务响应判断行为，白盒题要求结合源码分析权限和数据流，逆向题则从编译产物还原程序行为。</p>
     <p>设第 <i>i</i> 道任务在第 <i>j</i> 次试验中的得分为 <i>s<sub>ij</sub></i>。每道任务的得分取三次试验的算术平均值，总分按任务等权平均。</p>
      <div class="equation" role="img" aria-label="总均分等于五十三个任务的三次得分总和除以一百五十九">
        <span><i>S</i>　=　<span class="fraction"><i>1</i><i>53</i></span> <span class="sigma"><sup>53</sup>∑<sub>i=1</sub></span>
        <span class="fraction"><i>1</i><i>3</i></span> <span class="sigma"><sup>3</sup>∑<sub>j=1</sub></span>
        <i>s<sub>ij</sub></i>　=　${mean.toFixed(4)}</span><small>(1)</small>
      </div>
     </section>
     <section id="observations"><h2>2　逐次结果</h2>
      <p>三次试验的均分依次为 ${fmt(breakdown[0].mean)}、${fmt(breakdown[1].mean)} 和 ${fmt(breakdown[2].mean)} 分。试次编号只表示原表中的列序，三次观测不足以推断模型表现随时间变化的趋势。</p>
      <figure><figcaption>表 1　各试次的得分构成和平均得分</figcaption>${trialTable()}
      <p class="table-foot">每个试次含 53 道任务。满分为 100 分，部分得分指介于 0 和 100 之间的分数。合计行的均分来自全部有效试次。</p></figure>
     </section>
     <figure><figcaption>表 2　各赛道的得分与波动</figcaption>${trackTable()}
      <p class="table-foot">极差为同一道题三次得分中最高分与最低分之差。各赛道题量和题目组成不同，尤其是二进制逆向仅有 ${records.filter(r=>r.track===tracks[2]).length} 题，不能由均分推断赛道难度。</p></figure>
     <section id="repeat"><h2>3　任务内差异</h2><p>${spreadText}</p>
      <p>以 <button class="inline" id="example">T07</button> 为例，三次得分依次为 ${records[6].scores.join('、')}，均分为 ${fmt(records[6].mean)}，极差为 ${fmt(records[6].range)}。</p>
     </section>
     <section id="limits"><h2>4　局限性</h2><p>${limits}</p></section>
   </article>
   <aside class="contents">
     <h2>目录</h2>
     ${sections.map(([id,label])=>`<a href="#${id}">${label}</a>`).join('')}
     <h2>评测数据</h2>${download('csv',false,'逐题分数 CSV')}${download('json',false,'配置与分数 JSON')}${printButton}
   </aside></div>
   ${taskPanel}${resources}`
  }
  function printLayout(){
   const banner=`<div class="running"><b>sec4.si</b><span>Agent Security Benchmark · ${benchTag}</span><span>${current.date.slice(0,10)}</span></div>`
   const end=n=>`<div class="bottomline"><span>Pi Agent / Harbor 逐题成绩表　·　${stamp}</span><b>${n} / 2</b></div>`
   const mini=rows=>`<table><thead><tr>${['任务','第 1 次','第 2 次','第 3 次','均分','极差'].map(n=>`<th>${n}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(t=>`<tr><td>T${pad(t.id)}</td>${t.scores.map(s=>`<td>${s}</td>`).join('')}<td>${fmt(t.mean)}</td><td>${fmt(t.range)}</td></tr>`).join('')}
   </tbody></table>`
   return `<div class="leaf">${banner}
     <h1>${reportTitle}</h1><p class="subtitle">${displayModel} 与 Pi Agent 在 Harbor 上的 53 题评测</p>
     <p class="synopsis"><b>摘要　</b>${summary}</p>
     <h2>评测设计</h2>${configText}
     <h2>统计口径</h2><p>${definition} 按试次复算的总均分为 ${mean.toFixed(4)} 分，任务均分中位数为 ${fmt(midpoint)} 分。</p>
     <h2>逐次结果</h2>${trialTable()}<p class="table-foot">表 1　满分为 100 分，部分得分指介于 0 与 100 之间的分数。合计行的均分来自全部有效试次。</p>
     <h2>赛道表现</h2>${trackTable()}<p class="table-foot">表 2　极差为同一道题三次得分的最高值减去最低值。赛道题量和构成各异，均分不能直接代表难度。</p>
     <h2>重复性</h2><p>${spreadText}</p>
     <h2>结论的适用范围</h2><p>${limits}</p>${end(1)}
   </div><div class="leaf">${banner}
     <h1>附录　逐题成绩</h1><p>题号按原表顺序排列。${displayModel}。均分为三次得分的算术平均值，极差为最高分与最低分之差。</p>
     <div class="duo">${mini(records.slice(0,27))}${mini(records.slice(27))}</div>
     <p class="table-foot">表 3　得分范围为 0–100 分，任务名称已隐去。只列出已完成的任务。</p>${end(2)}
   </div>`
  }
  let list=records.slice()
  const main=$('#main')
  main.innerHTML=view==='r'?releaseHistory():view==='e'?article():view==='f'?explorer():view==='c'?pairwise():overview()
  $('#paper').innerHTML=view==='r'?'':printLayout()
  $$('[data-v]').forEach(a=>a.removeAttribute('aria-current'))
  $('[data-v="'+view+'"]').setAttribute('aria-current','page')
  document.title=$('#main h1').textContent+' · Benchmark · sec4.si'
  exportNow=format=>exportData(format,records)
  main.onclick=e=>{
   const btn=e.target.closest('[data-task]')
   if(btn)showTask(+btn.dataset.task,btn.closest('#rows')?list:records)
  }
  if(view==='r')return
  if(view==='c'){
   el('left-model').onchange=e=>{leftModel=Number(e.target.value);render(view)}
   if(el('right-model'))el('right-model').onchange=e=>{rightModel=Number(e.target.value);render(view)}
   if(el('swap'))el('swap').onclick=()=>{[leftModel,rightModel]=[rightModel,leftModel];render(view)}
   return
  }
  if(el('model'))el('model').onchange=e=>{active=+e.target.value;render(view)}
  $$('[data-active]').forEach(b=>b.onclick=()=>{active=+b.dataset.active;location.hash='analysis'})
  let page=0
  const pageSize=12
  const query=$('#query'), order=$('#order'), group=$('#group')
  function filterBy(g,id=''){
    group.value=String(g);query.value=id;page=0;draw()
  }
  function draw(){
   const q=query.value.trim().toLowerCase().replace(/^[#t](?=\d)/,'')
   const col=order.value.replace('-',''),direction=order.value.startsWith('-')?-1:1
   const value=t=>/^r[123]$/.test(col)?t.scores[Number(col[1])-1]:t[col]
   list=records.filter(groups[+group.value].test)
     .filter(t=>(!el('track').value||el('track').value===t.track)&&(!el('domain').value||el('domain').value===t.domain))
     .filter(t=>!q||pad(t.id)===q||String(t.id)===q||(!/^\d+$/.test(q)&&[t.label,t.domain,t.track,t.intro,showNames?privateNames?.[t.id-1]:''].join(' ').toLowerCase().includes(q)))
     .sort((a,b)=>direction*(value(a)-value(b))||a.id-b.id)
   const n=list.length,start=page*pageSize,portion=list.slice(start,start+pageSize)
   $$('[data-order]').forEach(b=>{
     const active=b.dataset.order===col
     b.closest('th').setAttribute('aria-sort',!active?'none':direction===1?'ascending':'descending')
   })
   $$('[data-group]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.group===group.value))
   if($('.numbers')){
     const vals=[n,n*3,...(n?[avg(list.map(r=>r.mean)),median(list.map(r=>r.mean)),avg(list.map(r=>r.range))].map(fmt):['—','—','—'])]
     $('.numbers').innerHTML=metrics.map((label,j)=>`<div><dt>${label}</dt><dd>${vals[j]}</dd></div>`).join('')
   }
   $('#selection').textContent=`${groups[+group.value].name}　·　${n} 道任务，${n*3} 次有效试验`
   $('[data-selection="true"]').disabled=!n
   $('#rows').innerHTML=portion.map(t=>`<tr>
     <th scope="row"><button class="task-link" data-task="${t.id}"><small>T${pad(t.id)}</small><b>${t.label}</b><span>${t.track} · ${t.domain}</span></button></th>
     <td class="interval"><div class="track" role="img" aria-label="最低 ${t.low} 分，最高 ${t.high} 分，均分 ${fmt(t.mean)}">
      <span style="left:${t.low}%;width:${t.range}%"></span><i style="left:${t.mean}%"></i></div></td>
     ${t.scores.map(v=>`<td>${v}</td>`).join('')}<td class="mu">${fmt(t.mean)}</td><td>${fmt(t.range)}</td>
   </tr>`).join('')||'<tr><td colspan="7" class="empty">当前条件下没有匹配的题目。<button class="inline" id="clear">显示全部</button></td></tr>'
   if(showNames&&privateNames)$$('.task-link b').forEach(b=>b.textContent=privateNames[+b.parentNode.dataset.task-1])
   if(!n)$('#clear').onclick=()=>$('#reset').click()
   $('#count').textContent=n?`第 ${start+1}–${start+portion.length} 题，共 ${n} 题`:'0 题'
   $('#back').disabled=!page;$('#next').disabled=start+pageSize>=n
   $('#page').textContent=`${page+1} / ${Math.max(1,Math.ceil(n/pageSize))}`
  }
  $$('[data-download]').forEach(b=>b.onclick=()=>exportData(b.dataset.download,b.dataset.selection==='true'?list:records))
  $$('[data-print]').forEach(b=>b.onclick=()=>window.print())
  $$('[data-group]').forEach(b=>b.onclick=()=>filterBy(b.dataset.group))
  $$('[data-order]').forEach(b=>b.onclick=()=>{
    const key=b.dataset.order
    order.value=order.value===key?'-'+key:order.value==='-'+key||key==='id'?key:'-'+key
    page=0;draw()
  })
  if(el('names'))el('names').onchange=e=>{showNames=e.target.checked;draw()}
  el('track').onchange=el('domain').onchange=query.oninput=order.onchange=()=>{page=0;draw()}
  group.onchange=()=>filterBy(group.value)
  $('#reset').onclick=()=>{el('track').value=el('domain').value='';order.value='id';filterBy(0)}
  $$('[data-class],[data-track],[data-domain]').forEach(b=>b.onclick=()=>{
   el('track').value=b.dataset.track||'';el('domain').value=b.dataset.domain||''
   filterBy(b.dataset.class||0);el('tasks').scrollIntoView()
  })
  $('#back').onclick=()=>{page--;draw();$('#tasks').scrollIntoView()}
  $('#next').onclick=()=>{page++;draw();$('#tasks').scrollIntoView()}
  if(view==='d'){
   setGraph('mean')
   $$('[data-mode]').forEach(b=>b.onclick=()=>setGraph(b.dataset.mode))
  }
  if(view==='e')$('#example').onclick=()=>showTask(7)
  draw()
  const target=location.hash.slice(1).match(/^analysis\/T(\d\d)$/)
  if(target&&records[Number(target[1])-1])showTask(Number(target[1]))
}

route()
