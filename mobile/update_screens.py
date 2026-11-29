import glob, re

files = [f.replace('\\', '/') for f in glob.glob('app/(app)/super-admin/*.tsx')]
files += [f.replace('\\', '/') for f in glob.glob('app/(auth)/*.tsx')]
files += [f.replace('\\', '/') for f in glob.glob('app/(public)/*.tsx')]
files += [f.replace('\\', '/') for f in glob.glob('app/(app)/work/**/*.tsx', recursive=True)]
files += [f.replace('\\', '/') for f in glob.glob('app/(app)/attendance/*.tsx')]
files = sorted(set(files))

s = open('i18n_wrap.py', encoding='utf-8').read()
new = "SCREENS = [\n" + "\n".join(" '%s'," % f for f in files) + "\n]"
s = re.sub(r"SCREENS = \[.*?\]", new, s, count=1, flags=re.S)
open('i18n_wrap.py', 'w', encoding='utf-8').write(s)
print(len(files), 'files queued')
