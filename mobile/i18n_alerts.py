import re, glob

# Wrap Alert.alert('Title', 'Message', ...) first two literal args with i18n.t
# Only in files that already import i18n (from prior pass) or add the import.
count_files = 0
total = 0

for f in glob.glob('app/**/*.tsx', recursive=True) + glob.glob('app/**/*.js', recursive=True) + glob.glob('components/**/*.tsx', recursive=True) + glob.glob('components/**/*.js', recursive=True):
    s = open(f, encoding='utf-8').read()
    if 'Alert.alert(' not in s:
        continue
    orig = s

    # ensure i18n import
    if "from '" not in s or 'i18n' not in s.split('Alert.alert')[0]:
        # compute relative path to i18n dir
        parts = f.replace('\\', '/').split('/')
        # find index of 'app' or 'components' top dir; i18n is at mobile/i18n
        # file is under app/... or components/... both depth>=2 from mobile root? components/x.tsx -> ../i18n ; components/sub/x -> ../../i18n
        if parts[0] == 'app':
            depth = len(parts) - 2  # app/(grp)/file -> 1? app/(app)/x.tsx parts=3 -> need ../../i18n => depth=2? let's compute: dir of file
            dirparts = parts[:-1]
            # rel from dir to mobile root: mobile/app/(app) -> need ../../ ; mobile/app/(app)/sub -> ../../../
            ups = len(dirparts) - 1  # app/(app) -> 2? no: dirparts=['app','(app)'] -> ups=1? wrong
            ups = len(dirparts)  # ['app','(app)'] -> 2 ups -> ../../i18n ; ['app','(app)','sub'] -> 3
            rel = '../' * ups + 'i18n'
        else:  # components
            dirparts = parts[:-1]
            ups = len(dirparts)
            rel = '../' * ups + 'i18n'
        if f"from '{rel}'" not in s:
            lines = s.split('\n')
            imp = [i for i, l in enumerate(lines) if l.startswith('import ')]
            if imp:
                lines.insert(max(imp) + 1, f"import i18n from '{rel}';")
                s = '\n'.join(lines)

    base = re.sub(r'[^a-z0-9]+', '_', f.split('/')[-1].split('.')[0].lower()).strip('_')[:30]

    def wrap_arg(m):
        nonlocal_total = None
        return m.group(0)

    # wrap first two string-literal args of Alert.alert(...)
    def repl(m):
        nonlocal_count[0] += 1
        title = m.group(1)
        msg = m.group(2)
        return "Alert.alert(i18n.t('" + base + ".alert_" + re.sub(r'[^a-z0-9]+','_',title.lower()).strip('_')[:30] + "','" + title.replace("'","\\'") + "'), i18n.t('" + base + ".alertmsg_" + re.sub(r'[^a-z0-9]+','_',msg[:30].lower()).strip('_')[:30] + "','" + msg.replace("'","\\'") + "')"

    nonlocal_count = [0]
    s = re.sub(r"Alert\.alert\('((?:[^'\\]|\\.){2,60})',\s*'((?:[^'\\]|\\.){2,120})'", repl, s)
    total += nonlocal_count[0]
    if s != orig:
        open(f, 'w', encoding='utf-8').write(s)
        count_files += 1

print(count_files, 'files,', total, 'alerts wrapped')
