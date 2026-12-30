import assert from 'node:assert/strict'
import {hospitalDepartment,activeDepartment} from '../lib/department-catalog.ts'
import {roleForStaffPosition} from '../lib/staff-roles.ts'
for (const name of ['Khoa Cấp cứu','Phòng Điều dưỡng','KSNK','Khoa Nhi']) assert.ok(hospitalDepartment(name))
for (const name of [null,' ','']) assert.ok(!hospitalDepartment(name))
assert.equal(activeDepartment('Tạm ngừng'),false)
assert.equal(activeDepartment('Hoạt động'),true)
for (const position of ['Trưởng khoa','Trưởng phòng','Phó phòng','Phó khoa','Điều dưỡng trưởng','Tổ trưởng']) assert.equal(roleForStaffPosition(position),'team')
assert.equal(roleForStaffPosition('PHỤ TRÁCH KSNK CÔNG TY'),'chief')
assert.equal(roleForStaffPosition('Phó giám đốc'),'deputy')
assert.equal(roleForStaffPosition('Nhân viên'),'staff')
assert.equal(roleForStaffPosition('Chưa xác định'),null)
console.log('PASS hospital catalog and role assignments')
