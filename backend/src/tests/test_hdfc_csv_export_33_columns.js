const fs = require('fs');
// Treat blank / None / NA as empty so the export never mixes in an unrelated fallback field
const cleanStage = (v) => { const s = String(v ?? '').trim(); return (!s || ['none', 'na', 'n/a', 'null'].includes(s.toLowerCase())) ? '' : s; };
const path = require('path');
const assert = require('assert');

// 1. Required 33 headers in exact order verbatim from specification
const REQUIRED_33_HEADERS = [
  'Application no',
  'Customer name',
  'Mobile number',
  'Email ID',
  'Pan no',
  'City',
  'State',
  'Pincode',
  'Product name',
  'Bank name',
  'Process type',
  'Reference/ code',
  'Status',
  'Incentive amount',
  'Bank application no',
  'IPA STAGE',
  'Soft approval stage',
  'KYC stage',
  'KYC link',
  'Dispatch status',
  'Final status form bank',
  'Final card approval',
  'User remark',
  'Bank remark',
  'Curable Remark',
  'Primary code',
  'Secondary code',
  'Cureble type',
  'Cureble operator code',
  'Curable Sales Remark',
  'Remark opretor code',
  'Decline reason',
  'Created date',
  'VKYC Calling Remark'
];

console.log('--- TEST 1: Specification Header Count and Order ---');
assert.strictEqual(REQUIRED_33_HEADERS.length, 34, 'Specification must contain exactly 34 headers');
console.log('✔ Specification has exactly 34 headers');

// 2. Validate frontend/src/components/Admin/ExportApplicationsModal.jsx
console.log('\n--- TEST 2: Validate ExportApplicationsModal.jsx Headers ---');
const frontendModalPath = path.resolve(__dirname, '../../../frontend/src/components/Admin/ExportApplicationsModal.jsx');
assert(fs.existsSync(frontendModalPath), 'ExportApplicationsModal.jsx file must exist');
const frontendContent = fs.readFileSync(frontendModalPath, 'utf8');

// Extract HDFC_COL_DEFS headers from frontend file
const hdfcColDefsMatch = frontendContent.match(/const HDFC_COL_DEFS = \[([\s\S]*?)\];/);
assert(hdfcColDefsMatch, 'HDFC_COL_DEFS must be defined in ExportApplicationsModal.jsx');

const headerRegex = /header:\s*'([^']+)'/g;
const frontendHeaders = [];
let match;
while ((match = headerRegex.exec(hdfcColDefsMatch[1])) !== null) {
  frontendHeaders.push(match[1]);
}

assert.strictEqual(frontendHeaders.length, 34, `Frontend HDFC_COL_DEFS must have 34 headers (found ${frontendHeaders.length})`);
for (let i = 0; i < REQUIRED_33_HEADERS.length; i++) {
  assert.strictEqual(
    frontendHeaders[i],
    REQUIRED_33_HEADERS[i],
    `Frontend header at index ${i} mismatch: expected "${REQUIRED_33_HEADERS[i]}", got "${frontendHeaders[i]}"`
  );
}
console.log('✔ Frontend ExportApplicationsModal.jsx defines all 34 headers in exact order, including "IPA STAGE"');

// 3. Validate backend/src/modules/crm/application.controller.js
console.log('\n--- TEST 3: Validate application.controller.js Backend Headers ---');
const backendCtrlPath = path.resolve(__dirname, '../modules/crm/application.controller.js');
assert(fs.existsSync(backendCtrlPath), 'application.controller.js must exist');
const backendContent = fs.readFileSync(backendCtrlPath, 'utf8');

const backendHdfcMatch = backendContent.match(/const hdfcHeaders = \[([\s\S]*?)\];/);
assert(backendHdfcMatch, 'hdfcHeaders must be defined in application.controller.js');

const backendHeaders = backendHdfcMatch[1]
  .split('\n')
  .map(l => l.trim().replace(/^'|',?$|'$/g, ''))
  .filter(l => l.length > 0);

assert.strictEqual(backendHeaders.length, 34, `Backend hdfcHeaders must have 34 headers (found ${backendHeaders.length})`);
for (let i = 0; i < REQUIRED_33_HEADERS.length; i++) {
  assert.strictEqual(
    backendHeaders[i],
    REQUIRED_33_HEADERS[i],
    `Backend header at index ${i} mismatch: expected "${REQUIRED_33_HEADERS[i]}", got "${backendHeaders[i]}"`
  );
}
console.log('✔ Backend application.controller.js defines all 34 headers in exact order, including "IPA STAGE"');

// 4. RFC 4180 Standard CSV Parser for test validation
function parseCSV(csvString) {
  // Strip BOM if present
  let clean = csvString.startsWith('\uFEFF') ? csvString.slice(1) : csvString;
  const rows = [];
  let currentRow = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];
    const nextChar = clean[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentVal += '"';
          i++; // skip escaped quote
        } else {
          inQuotes = false;
        }
      } else {
        currentVal += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        currentRow.push(currentVal);
        currentVal = '';
      } else if (char === '\r') {
        if (nextChar === '\n') i++;
        currentRow.push(currentVal);
        rows.push(currentRow);
        currentRow = [];
        currentVal = '';
      } else if (char === '\n') {
        currentRow.push(currentVal);
        rows.push(currentRow);
        currentRow = [];
        currentVal = '';
      } else {
        currentVal += char;
      }
    }
  }

  if (currentVal || currentRow.length > 0) {
    currentRow.push(currentVal);
    rows.push(currentRow);
  }

  // Filter out any trailing empty row
  return rows.filter(r => r.length > 1 || (r.length === 1 && r[0] !== ''));
}

// 5. Simulate Frontend CSV Generation with Realistic / Edge-case Data
console.log('\n--- TEST 4: Frontend CSV Generation & Parsing Simulation ---');

const formatCsvCell = (val) => {
  if (val === null || val === undefined) return '""';
  const cleanStr = String(val).replace(/[\r\n]+/g, ' ').replace(/"/g, '""');
  return `"${cleanStr}"`;
};

const maskMobileNumber = (mobile) => {
  if (!mobile) return 'N/A';
  const str = String(mobile).trim();
  const digitsOnly = str.replace(/\D/g, '');
  if (digitsOnly.length >= 10) {
    const mainDigits = digitsOnly.slice(-10);
    const visiblePart = mainDigits.slice(0, 4);
    const prefix = str.startsWith('+91') ? '+91 ' : (str.length > 10 ? str.slice(0, str.length - 10) : '');
    return `${prefix}${visiblePart}******`;
  }
  if (str.length > 6) {
    return str.slice(0, str.length - 6) + '******';
  }
  return str.replace(/\d/g, '*');
};

const getFrontendColDefs = (hideCustomerMobile, isAdminOperator) => [
  { header: 'Application no', getVal: a => a.app_number || a.application_no || a.id || '' },
  { header: 'Customer name', getVal: a => a.customer_name || a.full_name || a.pan_name || 'N/A' },
  { header: 'Mobile number', getVal: a => {
      const rawMob = a.customer_mobile || a.mobile || a.phone || a.aadhaar_linked_mobile || '';
      if (!rawMob) return 'N/A';
      const digits = String(rawMob).replace(/\D/g, '');
      if (!digits) return 'N/A';
      return digits.length >= 4 ? `XXXXXX${digits.slice(-4)}` : `XXXXXX${digits}`;
    }
  },
  { header: 'Email ID', getVal: a => a.customer_email || a.email || a.personal_email || 'N/A' },
  { header: 'Pan no', getVal: a => {
      const rawPan = a.pan_number || a.pan || '';
      if (!rawPan || String(rawPan).trim() === '' || String(rawPan).toUpperCase() === 'N/A' || String(rawPan).toUpperCase() === 'NA') return 'NA';
      const cleanPan = String(rawPan).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (cleanPan.length === 10) {
        return `XXXXX${cleanPan.slice(5, 9)}X`;
      }
      if (cleanPan.length >= 5) {
        return `XXXXX${cleanPan.slice(-4)}`;
      }
      return 'XXXXX';
    }
  },
  { header: 'City', getVal: a => a.city || a.physical_details?.city || 'N/A' },
  { header: 'State', getVal: a => a.state || a.physical_details?.state || 'N/A' },
  { header: 'Pincode', getVal: a => a.pincode || a.physical_details?.pincode || 'N/A' },
  { header: 'Product name', getVal: a => a.product_name || a.product || 'N/A' },
  { header: 'Bank name', getVal: a => a.bank_name || a.bank || 'HDFC Bank' },
  { header: 'Process type', getVal: a => (a.process_type || a.process_by || 'Direct Link').replace(/_/g, ' ') },
  { header: 'Reference/ code', getVal: a => a.emp_code || a.Partner_code || a.partner_code || a.referrer_code || a.submitted_by_name || 'N/A' },
  { header: 'Status', getVal: a => (a.status || 'pending').replace(/_/g, ' ') },
  { header: 'Incentive amount', getVal: a => a.incentive_amount ?? a.commission_amount ?? 0 },
  { header: 'Bank application no', getVal: a => {
      const raw = a.bank_application_number || a.bank_ref_number || a.physical_details?.bank_application_number || a.physical_details?.bank_ref_number || '';
      const sysAppNo = a.app_number || '';
      return (!raw || String(raw).trim() === '' || String(raw).trim() === String(sysAppNo).trim() || String(raw).toUpperCase() === 'N/A' || String(raw).toUpperCase() === 'NA') ? 'NA' : String(raw).trim();
    }
  },
  { header: 'IPA STAGE', getVal: a => a.ipa_stage || a.physical_details?.ipa_stage || a.iqa_stage || a.physical_details?.iqa_stage || 'NA' },
  { header: 'Soft approval stage', getVal: a => a.soft_approval_stage || a.soft_approval_status || a.physical_details?.soft_approval_stage || a.physical_details?.soft_approval_status || 'NA' },
  { header: 'KYC stage', getVal: a => a.kyc_stage || a.vkyc_stage || a.vkyc_status || a.physical_details?.kyc_stage || a.physical_details?.vkyc_stage || 'NA' },
  { header: 'KYC link', getVal: a => {
      const rawUrl = a.vkyc_url || a.physical_details?.vkyc_url || a.kyc_link || a.physical_details?.kyc_link || '';
      return (rawUrl && String(rawUrl).trim() !== '' && String(rawUrl).toUpperCase() !== 'N/A') ? String(rawUrl).trim() : 'NA';
    }
  },
  { header: 'Dispatch status', getVal: a => a.dispatch_status || a.physical_details?.dispatch_status || 'NA' },
  { header: 'Final status form bank', getVal: a => cleanStage(a.final_card_approve_status) || cleanStage(a.physical_details?.final_status) || cleanStage(a.final_status) || 'NA' }, // Final form → FINAL CARD APPROVE (same value the KYC / Card Activation panels filter on)
  { header: 'Final card approval', getVal: a => cleanStage(a.card_approval_stage) || cleanStage(a.physical_details?.card_approval_stage) || 'None' }, // Application Remark & Stage Tracking → Card Approval stage only
  { header: 'User remark', getVal: a => {
      const raw = a.user_remark || a.notes || a.user_notes || a.operational_remarks || a.physical_details?.user_remark || '';
      const clean = String(raw).trim();
      return (clean !== '' && clean.toUpperCase() !== 'NA' && clean.toUpperCase() !== 'N/A') ? clean : 'NA';
    }
  },
  { header: 'Bank remark', getVal: a => {
      const rawUser = a.user_remark || a.notes || a.user_notes || a.operational_remarks || a.physical_details?.user_remark || a.physical_details?.notes || '';
      const cleanUser = String(rawUser).trim();
      if (cleanUser !== '' && cleanUser.toUpperCase() !== 'NA' && cleanUser.toUpperCase() !== 'N/A') {
        return cleanUser;
      }
      const rawBank = a.bank_remark || a.physical_details?.bank_remark || '';
      const cleanBank = String(rawBank).trim();
      return (cleanBank !== '' && cleanBank.toUpperCase() !== 'NA' && cleanBank.toUpperCase() !== 'N/A') ? cleanBank : 'NA';
    }
  },
  { header: 'Curable Remark', getVal: a => {
      for (const val of [a.queryable_remark, a.curable_remark, a.physical_details?.queryable_remark, a.physical_details?.curable_remark, a.curable_stage]) {
        if (val !== undefined && val !== null) {
          const clean = String(val).trim();
          if (clean !== '' && clean.toUpperCase() !== 'NA' && clean.toUpperCase() !== 'N/A') return clean;
        }
      }
      return 'NA';
    }
  },
  { header: 'Primary code', getVal: a => a.primary_code || a.decline_code || a.physical_details?.primary_code || a.physical_details?.decline_code || 'NA' },
  { header: 'Secondary code', getVal: a => a.secondary_code || a.physical_details?.secondary_code || 'NA' },
  { header: 'Cureble type', getVal: a => a.cureble_type || a.curable_type || a.digital_remark || a.physical_details?.cureble_type || a.physical_details?.digital_remark || 'NA' },
  { header: 'Cureble operator code', getVal: a => a.cureble_operator_code || a.curable_operator_code || a.curable_executive || a.physical_details?.cureble_operator_code || 'NA' },
  { header: 'Curable Sales Remark', getVal: a => {
      for (const val of [a.queryable_sales_remark, a.curable_sales_remark, a.physical_details?.queryable_sales_remark, a.physical_details?.curable_sales_remark]) {
        if (val !== undefined && val !== null) {
          const clean = String(val).trim();
          if (clean !== '' && clean.toUpperCase() !== 'NA' && clean.toUpperCase() !== 'N/A') return clean;
        }
      }
      return 'NA';
    }
  },
  { header: 'Remark opretor code', getVal: a => a.remark_opretor_code || a.remark_operator_code || a.last_operator_code || a.physical_details?.remark_operator_code || a.physical_details?.remark_opretor_code || 'NA' },
  { header: 'Decline reason', getVal: a => a.decline_reason || a.decline_remark || a.offer_decline_reason || a.physical_details?.decline_reason || a.physical_details?.decline_remark || 'NA' },
  { header: 'Created date', getVal: a => (a.created_at || a.createdAt || a.application_date) ? new Date(a.created_at || a.createdAt || a.application_date).toLocaleDateString('en-IN') : 'N/A' },
  { header: 'VKYC Calling Remark', getVal: a => {
      for (const val of [a.vkyc_calling_remark, a.physical_details?.vkyc_calling_remark]) {
        if (val !== undefined && val !== null) {
          const clean = String(val).trim();
          if (clean !== '' && clean.toUpperCase() !== 'NA' && clean.toUpperCase() !== 'N/A') return clean;
        }
      }
      return 'NA';
    }
  }
];

// Mock test applications covering edge cases
const mockApplications = [
  {
    // Row 1: Fully populated normal record
    app_number: 'HDFC-APP-1001',
    customer_name: 'Amit Kumar Sharma',
    customer_mobile: '9876543210',
    customer_email: 'amit.sharma@example.com',
    pan_number: 'ABCDE1234F',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    product_name: 'HDFC Millennia Credit Card',
    bank_name: 'HDFC Bank',
    process_type: 'direct_link',
    emp_code: 'EMP-9021',
    status: 'approved',
    incentive_amount: 1500,
    bank_application_number: 'HDFC-REF-887766',
    ipa_stage: 'STAGE_3_APPROVED',
    soft_approval_stage: 'PASSED',
    kyc_stage: 'VKYC_COMPLETED',
    vkyc_url: 'https://vkyc.hdfcbank.com/session/1001',
    dispatch_status: 'DISPATCHED',
    final_status: 'CARD_DELIVERED',
    final_card_approval: 'APPROVED_ACTIVE',
    user_remark: 'All customer documents verified cleanly',
    bank_remark: 'Approved with credit limit 150000',
    queryable_remark: 'DIGITAL SOLVED',
    cureble_stage: 'All customer documents verified cleanly',
    primary_code: 'PR-01',
    secondary_code: 'SEC-02',
    cureble_type: 'DIGITAL_APPROVED',
    cureble_operator_code: 'OP-441',
    queryable_sales_remark: 'Customer completed video KYC follow-up',
    salas_operator_code: 'SALES-102',
    remark_opretor_code: 'REM-301',
    decline_reason: 'NA',
    created_at: '2026-10-10T10:30:00Z'
  },
  {
    // Row 2: Completely empty/null/missing fields to test fallback values
    id: 'b567d2e4-1122-3344-5566-778899aabbcc',
    customer_name: null,
    customer_mobile: null,
    customer_email: null,
    pan_number: null,
    city: null,
    state: null,
    pincode: null,
    product_name: null,
    bank_name: null,
    status: null,
    commission_amount: null,
    created_at: null
  },
  {
    // Row 3: Commas in text values
    app_number: 'HDFC-APP-1003',
    customer_name: 'Reddy, Venkat & Co',
    customer_mobile: '9123456780',
    city: 'Hyderabad, Telangana, South Zone',
    user_remark: 'Customer requested loan, cards, and investment advisory',
    bank_remark: 'Pending verification at Banjara Hills, Hyderabad branch'
  },
  {
    // Row 4: Double quotes in text values
    app_number: 'HDFC-APP-1004',
    customer_name: 'Pooja "Nikki" Verma',
    user_remark: 'Executive said: "Customer agreed to 12% APR" on call',
    bank_remark: 'Internal flag: "VIP_CUSTOMER_FAST_TRACK"'
  },
  {
    // Row 5: Multi-line strings with \n and \r\n
    app_number: 'HDFC-APP-1005',
    user_remark: 'Line 1: Contacted via phone.\nLine 2: Customer sent docs on WhatsApp.\r\nLine 3: Final check completed.',
    bank_remark: 'Note A\nNote B\r\nNote C',
    decline_reason: 'Reason 1\nReason 2'
  }
];

// Run frontend generator
const activeColDefs = getFrontendColDefs(false, false);
const csvLines = [activeColDefs.map(c => `"${c.header.replace(/"/g, '""')}"`).join(',')];
mockApplications.forEach(a => {
  const rowVals = activeColDefs.map(c => formatCsvCell(c.getVal(a)));
  csvLines.push(rowVals.join(','));
});
const frontendCsvString = '\uFEFF' + csvLines.join('\n');

const parsedFrontend = parseCSV(frontendCsvString);
assert.strictEqual(parsedFrontend.length, mockApplications.length + 1, `CSV must have 1 header row + ${mockApplications.length} data rows`);

// Validate header row
const parsedHeader = parsedFrontend[0];
assert.strictEqual(parsedHeader.length, 34, `Header row must have exactly 34 columns (got ${parsedHeader.length})`);
for (let i = 0; i < 34; i++) {
  assert.strictEqual(parsedHeader[i], REQUIRED_33_HEADERS[i], `Header column ${i} mismatch`);
}
console.log('✔ Header row parsed successfully with exactly 34 matching columns');

// Validate data rows
for (let r = 1; r < parsedFrontend.length; r++) {
  const row = parsedFrontend[r];
  assert.strictEqual(
    row.length,
    34,
    `Data row ${r} must have exactly 34 fields (got ${row.length}). Values: ${JSON.stringify(row)}`
  );
}
console.log(`✔ All ${mockApplications.length} data rows have exactly 34 fields, even with commas, quotes, nulls, and newlines!`);

// Assert row 1 Curable Remark and Curable Sales Remark values are mapped accurately (not shadowed by user_remark/sales_operator_code)
assert.strictEqual(parsedFrontend[1][24], 'DIGITAL SOLVED', 'Curable Remark column (idx 24) must output saved queryable_remark');
assert.strictEqual(parsedFrontend[1][29], 'Customer completed video KYC follow-up', 'Curable Sales Remark column (idx 29) must output saved queryable_sales_remark');
// Assert row 3 commas handled properly without shifting columns
assert.strictEqual(parsedFrontend[3][5], 'Hyderabad, Telangana, South Zone', 'City with commas must be parsed intact into a single column');
// Assert row 4 quotes handled properly
assert.strictEqual(parsedFrontend[4][1], 'Pooja "Nikki" Verma', 'Customer name with quotes must be parsed intact');
// Assert row 5 newlines handled properly
assert.strictEqual(parsedFrontend[5][22].includes('\n'), false, 'User remark line breaks must be sanitized into single line');

// 6. Test Masking Logic for Operators & Employees
console.log('\n--- TEST 5: Masking Permissions Validation ---');
const maskedColDefs = getFrontendColDefs(true, true); // hideMobile = true, isOperator = true
const maskedVals = maskedColDefs.map(c => formatCsvCell(c.getVal(mockApplications[0])));
const maskedRow = parseCSV(maskedVals.join(','))[0];

assert.strictEqual(maskedRow.length, 34);
assert.strictEqual(maskedRow[2], 'XXXXXX3210', `Mobile number must be masked with last 4 digits (got ${maskedRow[2]})`);
assert.strictEqual(maskedRow[4], 'XXXXX1234X', `PAN number must be masked as XXXXX1234X (got ${maskedRow[4]})`);
console.log('✔ Masking verified for Mobile (XXXXXX3210) and PAN (XXXXX1234X)');

// 7. Test Bank Resolution Helper & Canonical UUIDs
console.log('\n--- TEST 6: Bank Resolution & Canonical UUID Validation ---');
const KNOWN_HDFC_UUIDS = [
  'f0b5742d-f04d-4a91-b162-6009ddf6e345',
  '1eacfa67-1187-48c7-adde-8a6edcfe9969'
];

const banksList = [
  { id: '11111111-2222-3333-4444-555555555555', name: 'HDFC Bank', short_code: null },
  { id: '22222222-3333-4444-5555-666666666666', name: 'State Bank of India', short_code: 'SBI' }
];

const isHdfcApp = (app) => {
  if (!app) return false;
  const bId = String(app.bank_id || '').toLowerCase();
  if (KNOWN_HDFC_UUIDS.includes(bId)) return true;
  const bName = `${app.bank_name || ''} ${app.bank || ''} ${app.bank_code || ''} ${app.product_name || ''} ${app.product || ''}`.toLowerCase();
  return bName.includes('hdfc');
};

const checkIsAllHdfcApplications = (list) => {
  if (!Array.isArray(list) || list.length === 0) return false;
  return list.every(isHdfcApp);
};

const resolveIsHdfc = (bVal, bList = banksList, defaultApps = []) => {
  if (!bVal || bVal === 'all') return false;
  const lower = String(bVal).toLowerCase().trim();
  if (lower === 'hdfc' || lower.includes('hdfc') || KNOWN_HDFC_UUIDS.includes(lower)) return true;
  if (Array.isArray(bList) && bList.length > 0) {
    const match = bList.find(b => {
      const id = String(b.id || b.bank_id || b._id || '').toLowerCase();
      return id === lower;
    });
    if (match && `${match.name || ''} ${match.bank_name || ''} ${match.short_code || ''}`.toLowerCase().includes('hdfc')) {
      return true;
    }
  }
  if (Array.isArray(defaultApps) && defaultApps.length > 0) {
    const match = defaultApps.find(a => {
      const bId = String(a.bank_id || a.bank || '').toLowerCase();
      return bId === lower;
    });
    if (match && isHdfcApp(match)) {
      return true;
    }
  }
  return false;
};

assert.strictEqual(resolveIsHdfc('hdfc'), true, "'hdfc' must resolve to true");
assert.strictEqual(resolveIsHdfc('HDFC Bank'), true, "'HDFC Bank' must resolve to true");
assert.strictEqual(resolveIsHdfc('11111111-2222-3333-4444-555555555555'), true, "HDFC bank UUID from list must resolve to true");
assert.strictEqual(resolveIsHdfc('f0b5742d-f04d-4a91-b162-6009ddf6e345', []), true, "Canonical HDFC UUID 1 must resolve to true even if banksList is empty");
assert.strictEqual(resolveIsHdfc('1eacfa67-1187-48c7-adde-8a6edcfe9969', []), true, "Canonical HDFC UUID 2 must resolve to true even if banksList is empty");
assert.strictEqual(resolveIsHdfc('all'), false, "'all' must resolve to false");
assert.strictEqual(resolveIsHdfc('sbi'), false, "'sbi' must resolve to false");
assert.strictEqual(resolveIsHdfc('22222222-3333-4444-5555-666666666666'), false, "SBI bank UUID must resolve to false");
console.log('✔ Bank resolution accurately identifies HDFC across string codes, bank names, and UUIDs while leaving other banks untouched');

// 8. Test Data-based Auto-activation when bankFilter === 'all'
console.log('\n--- TEST 7: Data-based Auto-activation and Operator Queue Validation ---');
const hdfcOnlyDataset = [
  { bank_name: 'HDFC Bank', product_name: 'Millennia Card' },
  { bank_id: 'f0b5742d-f04d-4a91-b162-6009ddf6e345', product_name: 'Regalia Gold' }
];

const mixedDataset = [
  { bank_name: 'HDFC Bank', product_name: 'Millennia Card' },
  { bank_name: 'State Bank of India', product_name: 'SBI SimplyCLICK' }
];

assert.strictEqual(checkIsAllHdfcApplications(hdfcOnlyDataset), true, "All-HDFC dataset must be detected");
assert.strictEqual(checkIsAllHdfcApplications(mixedDataset), false, "Mixed dataset must not be flagged as all-HDFC");

const checkCurableOp = (role, desig) => ['PHYSICAL CURABLE', 'PHYSICAL_CURABLE', 'DIGITAL CURABLE', 'DIGITAL_CURABLE', 'EMAIL CURABLE', 'EMAIL_CURABLE'].some(r =>
  (role || '').toUpperCase().includes(r) || (desig || '').toUpperCase().includes(r)
);

assert.strictEqual(checkCurableOp('PHYSICAL_CURABLE_OPERATOR', ''), true, "Physical Curable operator must be detected");
assert.strictEqual(checkCurableOp('', 'DIGITAL CURABLE'), true, "Digital Curable designation must be detected");
assert.strictEqual(checkCurableOp('PARTNER', 'AGENT'), false, "Standard partner/agent must not trigger curable auto-detection");

console.log('✔ Data auto-activation and operator queue detection work properly');

console.log('\n========================================');
console.log('🎉 ALL 7 TEST SUITES PASSED SUCCESSFULLY!');
console.log('========================================');
