const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const html=readFileSync(require.resolve('../index.html'),'utf8');
function section(start,end){
  const i=html.indexOf(start),j=html.indexOf(end,i);
  assert.ok(i>=0&&j>i,start);
  return html.slice(i,j);
}
function fixture(){
  const series=[{id:'a',title:'Report',project:'Work',startDate:'2026-12-14',
    repeat:{type:'weekly',weekdays:[1]},status:'active',skippedOccurrences:[]}];
  return new Function('series',`
    let tasks=[],todayISO='2026-12-14';
    const PLAN_VERSION=1,colorOf=()=>'gray';
    ${section('const pad=n','const cap=')}
    ${section('const numericDate=', 'const compactDate=')}
    ${section('const isWorkday=', 'function taskDates')}
    ${section('const templateStatus=', 'const normalizeTemplate=')}
    ${section('const validIsoDate=', 'function normalizeTaskHistory')}
    ${section('function occurrenceDates(', 'ensureOccurrences();save(false)')}
    ${section('function repeatSource(', 'function renderTemplates(')}
    ${section('function refreshFutureTemplateTasks(', 'function removeTemplate(')}
    return {series,get tasks(){return tasks},ensureOccurrences,repeatHints,repeatConflict,upcoming,refreshFutureTemplateTasks};
  `)(series);
}
test('generation is idempotent, including moved and legacy instances',()=>{
  const f=fixture();
  f.ensureOccurrences();
  const count=f.tasks.length;
  assert.ok(count>3);
  f.tasks[0].date='2026-12-21';
  delete f.tasks[2].occurrenceKey;
  f.ensureOccurrences();
  assert.equal(f.tasks.length,count);
  assert.match(f.repeatHints(f.tasks.slice(0,2)).get(f.tasks[0]),/14\.12\.2026/);
});
test('pause preserves today, exceptions and history, resume skips the gap',()=>{
  const f=fixture(),s=f.series[0];
  f.ensureOccurrences();
  f.tasks[2].subtasks.push({title:'Keep'});
  f.tasks[3].done=true;
  f.tasks[4].templateDetached=true;
  s.status='paused';
  f.refreshFutureTemplateTasks(s);
  assert.equal(f.tasks.length,4);
  s.status='active';
  s.generateFrom='2027-01-01';
  f.refreshFutureTemplateTasks(s);
  assert.ok(!f.tasks.some(t=>t.date==='2026-12-21'));
  assert.ok(f.tasks.some(t=>t.date==='2027-01-18'));
});
test('overlap accounts for project, weekdays and skipped dates',()=>{
  const f=fixture(),s=f.series[0],other={...s,id:'b',title:' REPORT '};
  s.skippedOccurrences=['a@2026-12-14'];
  assert.equal(f.repeatConflict(other),'2026-12-21');
  assert.equal(f.repeatConflict({...other,project:'Elsewhere'}),undefined);
  assert.equal(f.repeatConflict({...other,repeat:{type:'weekly',weekdays:[2]}}),undefined);
});
