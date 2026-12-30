import assert from 'node:assert/strict';
import fs from 'node:fs';
const api=fs.readFileSync('app/api/work-checklist/route.ts','utf8');
const ui=fs.readFileSync('app/WorkChecklist.tsx','utf8');
const dashboard=fs.readFileSync('app/LegacyDashboard.tsx','utf8');
const sql=fs.readFileSync('supabase/20261226_work_checklist.sql','utf8');
assert.match(api,/await actor\(\)/);
assert.match(api,/p_actor:a\.id/);
assert.match(sql,/nk_work_scope\(a,t\)/);
assert.match(sql,/enable row level security/);
assert.match(sql,/revoke all on function/);
assert.match(sql,/where id=p_item and thread=p_thread/);
assert.doesNotMatch(ui,/setInterval\(/);
assert.equal((dashboard.match(/<WorkChecklist key=/g)||[]).length,2);
assert.doesNotMatch(dashboard,/Chọn tất cả nhân viên/);
for(const name of ['tasks','reminders']){
 const editor=dashboard.split('\n').find(line=>line.includes("module==='"+name+"'")&&line.includes('<WorkChecklist key='));
 assert.ok(editor?.includes('draftMode={!form.row_no&&!conversationId}')&&editor.includes('form.__workChecklistDraft')&&editor.includes('onDraftChange='),name);
}
console.log('Checklist: route, scope, grants, two editors and no polling verified');
