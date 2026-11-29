import re

SCREENS = [
 'components/LoanCalculator.tsx',
 'app/(app)/admin-dashboard.tsx',
 'components/CardComparison.tsx',
 'components/operations/OperationalQueueCard.tsx',
 'components/CardEligibilityChecker.tsx',
 'app/(app)/card-comparison.tsx',
 'app/(app)/dashboard.tsx',
 'app/(app)/finance-buddy.tsx',
 'components/operations/QueueFilterSheet.tsx',
 'components/Chatbot.tsx',
 'components/EmployeeTopBar.tsx',
 'components/PartnerTopBar.tsx',
 'components/ProductReviews.tsx',
 'components/operations/QueueHeader.tsx',
 'components/EmployeeCategoryOverview.tsx',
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
    if re.fullmatch(r'[\d\s.,%₹+\-/:;()\[\]#]+', t): return False
    return True

def esc(t):
    return t.replace('\\', '\\\\').replace("'", "\\'")

for path in SCREENS:
    s = open(path, encoding='utf-8').read()
    orig = s
    base = re.sub(r'[^a-z0-9]+', '_', path.split('/')[-1].split('.')[0].lower()).strip('_')[:40]
    parts = path.split('/')[:-1]
    rel = '../' * len(parts) + 'i18n'

    if f"from '{rel}'" not in s:
        lines = s.split('\n')
        imp_idx = [i for i, l in enumerate(lines) if l.startswith('import ')]
        if imp_idx:
            lines.insert(max(imp_idx) + 1, f"import i18n from '{rel}';")
            s = '\n'.join(lines)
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
        print(f'{path}: {count[0]} wrapped')
    else:
        print(f'{path}: no change')
