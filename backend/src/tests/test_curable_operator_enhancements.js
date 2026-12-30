const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('--- Testing Curable Operator Form Enhancements ---');

// Test 1: Frontend Modal Verification
console.log('Test 1: Verify AdminDocumentVerificationModal contains all 4 requirements');
const modalPath = path.resolve(__dirname, '../../../frontend/src/modules/admin/reports/AdminDocumentVerificationModal.jsx');
const modalContent = fs.readFileSync(modalPath, 'utf8');

// 1.1 Remove Complete & Complete Digital Journey, and show only the 5 options
assert.ok(!modalContent.includes('<option value="Complete">Complete</option>'), 'Must NOT include Complete option in Cureable Remark');
assert.ok(!modalContent.includes('<option value="Complete Digital Journey">Complete Digital Journey</option>'), 'Must NOT include Complete Digital Journey option in Cureable Remark');
assert.ok(modalContent.includes('<option value="PHYSICAL PENDING">PHYSICAL PENDING</option>'), 'Must include PHYSICAL PENDING option');
assert.ok(modalContent.includes('<option value="PHYSICAL SOLVED">PHYSICAL SOLVED</option>'), 'Must include PHYSICAL SOLVED option');
assert.ok(modalContent.includes('<option value="DIGITAL PENDING">DIGITAL PENDING</option>'), 'Must include DIGITAL PENDING option');
assert.ok(modalContent.includes('<option value="DIGITAL SOLVED">DIGITAL SOLVED</option>'), 'Must include DIGITAL SOLVED option');
assert.ok(modalContent.includes('<option value="NOT REQUIRED">NOT REQUIRED</option>'), 'Must include NOT REQUIRED option');

// 1.2 Address: Two separate input boxes for CURRENT ADDRESS and OFFICE ADDRESS
assert.ok(modalContent.includes('CURRENT ADDRESS'), 'Must render CURRENT ADDRESS label/box');
assert.ok(modalContent.includes('OFFICE ADDRESS'), 'Must render OFFICE ADDRESS label/box');
assert.ok(modalContent.includes('currentAddressText'), 'Must bind currentAddressText to current address input');
assert.ok(modalContent.includes('officeAddressText'), 'Must bind officeAddressText to office address input');
assert.ok(modalContent.includes('Enter current address manually...'), 'Must provide manual text input box for current address');
assert.ok(modalContent.includes('Enter office address manually...'), 'Must provide manual text input box for office address');

// 1.3 Final Form displays and saves Cureable Remark & Address
assert.ok(modalContent.includes('Cureable Remark: '), 'Final form must display Cureable Remark in summary');
assert.ok(modalContent.includes('Current Address: '), 'Final form must display Current Address in summary');
assert.ok(modalContent.includes('Office Address: '), 'Final form must display Office Address in summary');
assert.ok(modalContent.includes("queryable_remark: queryableRemark || 'NOT REQUIRED'"), 'Must save queryable_remark');
assert.ok(modalContent.includes("address_type: addressType || 'Current Address'"), 'Must save address_type');

// 1.3 Save Remarks & Stage moves to Cured & Approved
assert.ok(modalContent.includes("payload.status = 'approved'"), 'Must set status to approved for curable operator');
assert.ok(modalContent.includes("Object.assign(payload, finalStatusPayload('Approved'))"), 'Must set final_status to Approved');
assert.ok(modalContent.includes('isCurableOperator && isBankInProcess'), 'Must not approve while the bank decision is In Process');

// 1.4 Digital Journey Button available for PHYSICAL and NOT REQUIRED
assert.ok(modalContent.includes("'physical'"), 'Must allow physical in digital journey condition');
assert.ok(modalContent.includes("'not required'"), 'Must allow not required in digital journey condition');

console.log('✓ AdminDocumentVerificationModal frontend checks passed.');

// Test 2: Backend Controller & Filter Verification
console.log('Test 2: Verify application.controller.js backend logic');
const controllerPath = path.resolve(__dirname, '../modules/crm/application.controller.js');
const controllerContent = fs.readFileSync(controllerPath, 'utf8');

// Status filter excludes approved from rejected tab
const { getStatusBucket, classifyDecision } = require('../utils/helpers/applicationDecision');
assert.ok(controllerContent.includes("statusBucketSQL('combined.bank_decision', 'combined.status')"), 'statusFilterBlockSQL must use the shared status rule');
assert.strictEqual(getStatusBucket(null, 'approved'), 'approved', 'approved must not appear in the rejected tab');
assert.strictEqual(getStatusBucket(classifyDecision('approve'), 'operational_verified'), 'approved', 'final_status approve must count as approved');

// Selects address_type and curing_address_type
assert.ok(controllerContent.includes('as address_type'), 'listApplications must select address_type');
assert.ok(controllerContent.includes('as queryable_remark'), 'listApplications must select queryable_remark');

// Curable operator can approve
assert.ok(controllerContent.includes('isCurableOperatorLocal'), 'Must recognize curable operator in updateApplicationDetails');
assert.ok(controllerContent.includes('effectiveAddressText'), 'Backend must extract effectiveAddressText');
assert.ok(controllerContent.includes('curing_address'), 'Backend must handle curing_address');

console.log('✓ application.controller.js backend checks passed.');

// Test 3: ManageApplications UI Tab & Count Verification
console.log('Test 3: Verify ManageApplications.jsx statusCounts & onRefresh');
const managePath = path.resolve(__dirname, '../../../frontend/src/modules/admin/reports/ManageApplications.jsx');
const manageContent = fs.readFileSync(managePath, 'utf8');

assert.ok(manageContent.includes('new Set([getStatusGroup(app), app?.status_bucket]'), 'Must count each application in the group its badge shows');
assert.ok(manageContent.includes("setStatus('approved')"), 'Must switch to approved tab on modal refresh for curable operator');

console.log('✓ ManageApplications.jsx checks passed.');

console.log('\n========================================');
console.log('✓ All Curable Operator Enhancement Tests Passed Successfully!');
console.log('========================================');
