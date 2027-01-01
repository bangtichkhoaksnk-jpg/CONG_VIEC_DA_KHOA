import assert from 'node:assert/strict'
import {isKsnk,teamIndex,treeOrder,migrationPlan,ksnkName,teamLabels} from '../lib/unit-tree.ts'
assert.ok(isKsnk('Khoa Kiểm soát nhiễm khuẩn đa khoa'))
assert.deepEqual(['KSNK NK115 - VSMT','KSNK NK 115 - DUNG CỤ','KSNK NK 115 - GIÁM SÁT','KSNK NK115 - ĐỒ VẢI'].map(teamIndex),[3,1,0,2])
const units=[...teamLabels.map(t=>'Tổ '+t),ksnkName,'Khoa Nhi'].map((name,i)=>({name,row_no:i+1,parentNo:0,status:'Hoạt động'}))
assert.deepEqual(units.map(u=>teamIndex(u.name)),[0,1,2,3,-1,-1])
const ids=[1,2,3,4]
for(const row of migrationPlan(units,5,ids))row.parentNo=5
assert.equal(migrationPlan(units,5,ids).filter(r=>!r.parentNo).length,0)
assert.deepEqual(treeOrder(units).map(r=>r.row_no),[5,1,2,3,4,6])
assert.throws(()=>migrationPlan(units,6,ids))
assert.throws(()=>migrationPlan(units,5,[1,2,3,3]))
assert.throws(()=>migrationPlan(units,5,[1,2,3,5]))
assert.throws(()=>migrationPlan(units,5,[1,2,3,77]))
assert.throws(()=>migrationPlan(units,5,[1,2,3,6]))
units[0].parentNo=6
assert.throws(()=>migrationPlan(units,5,ids))
console.log('PASS KSNK transfer, hierarchy, repeat, invalid selections')
