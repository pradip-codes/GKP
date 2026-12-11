# Read the file
with open(r'D:\Internship\yohesa\mobile\app\(app)\super-admin\working-hours.tsx', 'r', encoding='utf-8') as f:
    lines = f.readlines()

# Find the styles useMemo line
styles_start_idx = None
for i, line in enumerate(lines):
    if 'const styles = useMemo(() => StyleSheet.create({' in line:
        styles_start_idx = i
        break

if styles_start_idx is None:
    print("Could not find styles start")
    exit(1)

# Find the useMemo closing line
styles_end_idx = None
for i in range(styles_start_idx, len(lines)):
    if '}), [isDark, colors]);' in lines[i]:
        styles_end_idx = i
        break

if styles_end_idx is None:
    print("Could not find styles end")
    exit(1)

# Fix the const styles line indentation
lines[styles_start_idx] = '  ' + lines[styles_start_idx].lstrip()

# Fix indentation for styles content (add 4 spaces to each line between start and end)
for i in range(styles_start_idx + 1, styles_end_idx):
    # Remove existing indentation and add proper 4-space indent (2 for component + 2 for styles object)
    lines[i] = '    ' + lines[i].lstrip()

# Fix the useMemo closing line indentation
lines[styles_end_idx] = '  ' + lines[styles_end_idx].lstrip()

# Fix the return statement indentation
for i in range(styles_end_idx + 1, len(lines)):
    if lines[i].strip().startswith('return ('):
        lines[i] = '  ' + lines[i].lstrip()
        break

# Write the fixed content
with open(r'D:\Internship\yohesa\mobile\app\(app)\super-admin\working-hours.tsx', 'w', encoding='utf-8') as f:
    f.writelines(lines)

print("Indentation fixed successfully!")
