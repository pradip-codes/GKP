import re, os

SCREENS = [
 'app/(app)/partner-dashboard.tsx',
 'app/(app)/partner-referrals.tsx',
 'app/(app)/partner-kyc.tsx',
 'app/(app)/partner-settings.tsx',
 'app/(app)/wallet.tsx',
 'app/(app)/leads.tsx',
 'app/(app)/customers.tsx',
 'app/(app)/lead-details.tsx',
 'app/(app)/customer-details.tsx',
 'app/(app)/add-lead.tsx',
 'app/(app)/team.tsx',
 'app/(app)/team-dashboard.tsx',
 'app/(app)/reports.tsx',
 'app/(app)/share-tracking.tsx',
 'app/(app)/vault.tsx',
 'app/(app)/marketing.tsx',
 'app/(app)/training.tsx',
 'app/(app)/support.tsx',
 'app/(app)/notifications.tsx',
 'app/(app)/products.tsx',
 'app/(app)/travel-utilities.tsx',
 'app/(app)/hr-dashboard.tsx',
 'app/(app)/hr-candidates.tsx',
 'app/(app)/hr-payroll.tsx',
 'app/(app)/hr-attendance.tsx',
 'app/(app)/category-overview.tsx',
 'app/(app)/product-management.tsx',
 'app/(app)/product-links.tsx',
 'app/(app)/admin-partners.tsx',
 'app/(app)/admin-withdrawals.tsx',
 'app/(app)/admin-designation-rules.tsx',
 'app/(app)/manage-commissions.tsx',
 'app/(app)/commission-rules.tsx',
 'app/(app)/whatsapp.tsx',
 'app/(app)/bulk-sms-dashboard.tsx',
 'app/(app)/view-messages.tsx',
 'app/(app)/referral-analytics.tsx',
 'app/(app)/profile.tsx',
 'app/(app)/security.tsx',
 'app/(app)/more.tsx',
 'app/(app)/op-queue.tsx',
]

def slug(t):
    return re.sub(r'[^a-z0-9]+', '_', t.lower()).strip('_')[:48]

TEXT_RE = re.compile(r'>([^<>{}\n]*[A-Za-z][^<>{}\n]*)</')

def should_wrap(txt):
    t = txt.strip()
    if len(t) < 3 or len(t) > 90: return False
    if not re.search(r'[A-Za-z]', t): return False
    if any(c in t for c in '{}$`\\') or '=>' in t or '===' in t or '!==' in t: return False
    if t.startswith(('http', '/', '{', '}')): return False
    if re.fullmatch(r'[\d\s.,%₹+\-/:;()]+', t): return False
    return True

def esc(t):
    return t.replace('\\', '\\\\').replace("'", "\\'")

for path in SCREENS:
    if not os.path.exists(path):
        print('MISSING', path); continue
    s = open(path, encoding='utf-8').read()
    orig = s
    base = os.path.splitext(os.path.basename(path))[0].replace('-', '_')
    if base == 'index':
        base = os.path.basename(os.path.dirname(path))
    depth = path.count('/') - 1  # app/(app)/x -> ../../ ; app/(app)/sub/x -> ../../../
    rel = '../' * path.count('/') + 'i18n'

    # ensure i18n import
    if f"from '{rel}'" not in s:
        lines = s.split('\n')
        imp_idx = [i for i, l in enumerate(lines) if l.startswith('import ')]
        if imp_idx:
            lines.insert(max(imp_idx) + 1, f"import i18n from '{rel}';")
            s = '\n'.join(lines)

    # ensure useTranslation import + subscription hook in default export
    if 'react-i18next' not in s:
        s = s.replace(f"import i18n from '{rel}';",
                      f"import i18n from '{rel}';\nimport {{ useTranslation }} from 'react-i18next';", 1)
    if 'useTranslation()' not in s:
        m = re.search(r'export default function \w+\s*\([^)]*\)\s*\{', s)
        if m:
            s = s[:m.end()] + '\n  useTranslation(); // subscribe to language changes' + s[m.end():]

    count = [0]

    def repl2(m):
        txt = m.group(1)
        if not should_wrap(txt): return m.group(0)
        t = txt.strip()
        count[0] += 1
        return ">{i18n.t('" + base + '.' + slug(t) + "','" + esc(t) + "')} </"

    s = TEXT_RE.sub(repl2, s)

    def wrap_attr(mo):
        attr, val = mo.group(1), mo.group(2)
        if not should_wrap(val): return mo.group(0)
        t = val.strip()
        count[0] += 1
        return attr + "={i18n.t('" + base + '.' + slug(t) + "','" + esc(t) + "')}"

    s = re.sub(r'\b(placeholder|title|label)="([^"{}\n]{3,90})"', wrap_attr, s)

    if s != orig:
        open(path, 'w', encoding='utf-8').write(s)
        print(f'{path}: {count[0]} strings wrapped')
    else:
        print(f'{path}: no change')
