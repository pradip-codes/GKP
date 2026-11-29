import re, os

SCREENS = [
 'app/(app)/attendance/index.tsx',
 'app/(app)/super-admin/announcements.tsx',
 'app/(app)/super-admin/applications.tsx',
 'app/(app)/super-admin/attendance.tsx',
 'app/(app)/super-admin/audit-logs.tsx',
 'app/(app)/super-admin/banks.tsx',
 'app/(app)/super-admin/banners.tsx',
 'app/(app)/super-admin/commissions.tsx',
 'app/(app)/super-admin/contests.tsx',
 'app/(app)/super-admin/dashboard.tsx',
 'app/(app)/super-admin/employees.tsx',
 'app/(app)/super-admin/incentives.tsx',
 'app/(app)/super-admin/index.tsx',
 'app/(app)/super-admin/leads.tsx',
 'app/(app)/super-admin/links.tsx',
 'app/(app)/super-admin/overview.tsx',
 'app/(app)/super-admin/partners.tsx',
 'app/(app)/super-admin/penalty-settings.tsx',
 'app/(app)/super-admin/reports.tsx',
 'app/(app)/super-admin/sections.tsx',
 'app/(app)/super-admin/services.tsx',
 'app/(app)/super-admin/settings.tsx',
 'app/(app)/super-admin/support.tsx',
 'app/(app)/super-admin/wallet.tsx',
 'app/(app)/super-admin/working-hours.tsx',
 'app/(app)/work/digital-curable-operator/index.tsx',
 'app/(app)/work/email-curable-operator/index.tsx',
 'app/(app)/work/final-status/index.tsx',
 'app/(app)/work/index.tsx',
 'app/(app)/work/kyc-operator/index.tsx',
 'app/(app)/work/pan-checker/index.tsx',
 'app/(app)/work/physical-curable-operator/index.tsx',
 'app/(app)/work/qd-operator/index.tsx',
 'app/(app)/work/remark-operator/index.tsx',
 'app/(auth)/_layout.tsx',
 'app/(auth)/bank-cards.tsx',
 'app/(auth)/home.tsx',
 'app/(auth)/login.tsx',
 'app/(auth)/ltf-cards.tsx',
 'app/(auth)/product-detail.tsx',
 'app/(auth)/products.tsx',
 'app/(auth)/register.tsx',
 'app/(auth)/reset-password.tsx',
 'app/(auth)/verify-email.tsx',
 'app/(public)/_layout.tsx',
 'app/(public)/apply.tsx',
 'app/(public)/bank-cards.tsx',
 'app/(public)/car-insurance.tsx',
 'app/(public)/card-benefits.tsx',
 'app/(public)/careers.tsx',
 'app/(public)/chatbot.tsx',
 'app/(public)/contact.tsx',
 'app/(public)/customer-upload.tsx',
 'app/(public)/faq.tsx',
 'app/(public)/guides.tsx',
 'app/(public)/health-insurance.tsx',
 'app/(public)/insurance.tsx',
 'app/(public)/legal.tsx',
 'app/(public)/life-insurance.tsx',
 'app/(public)/money-transfer.tsx',
 'app/(public)/policy.tsx',
 'app/(public)/services.tsx',
 'app/(public)/track-application.tsx',
 'app/(public)/travel-booking.tsx',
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
