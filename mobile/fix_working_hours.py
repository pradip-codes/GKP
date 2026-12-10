import re

# Read the file
with open(r'D:\Internship\yohesa\mobile\app\(app)\super-admin\working-hours.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

# Fix 1: Add useMemo to imports
content = content.replace(
    "import React, { useState, useEffect, useCallback } from 'react';",
    "import React, { useState, useEffect, useCallback, useMemo } from 'react';"
)

# Fix 2: Move styles inside the component and wrap in useMemo
# Find the styles object
styles_start = content.find('const styles = StyleSheet.create({')
styles_end = content.find('});', styles_start) + 3  # Include the closing }); and )

styles_content = content[styles_start:styles_end]

# Remove the styles from outside the component
content_before_styles = content[:styles_start]
content_after_styles = content[styles_end:]

# Find where to insert the styles inside the component
# Look for "return (" inside the component
component_start = content.find('export default function AdminWorkingHoursScreen() {')
return_start = content.find('return (\n    <SafeAreaView', component_start)

# Extract the inner content of StyleSheet.create (without the outer wrapper)
inner_start = styles_start + len('const styles = StyleSheet.create({')
inner_end = styles_end - len('});')
inner_content = content[inner_start:inner_end]

# Create the new styles with useMemo
styles_with_usememo = '''  const styles = useMemo(() => StyleSheet.create({''' + inner_content + '''
  }), [isDark, colors]);

'''

# Reconstruct the content
new_content = content_before_styles + content_after_styles

# Now insert the styles inside the component
insert_point = return_start
new_content = new_content[:insert_point] + styles_with_usememo + '\n\n' + new_content[insert_point:]

# Write the fixed content
with open(r'D:\Internship\yohesa\mobile\app\(app)\super-admin\working-hours.tsx', 'w', encoding='utf-8') as f:
    f.write(new_content)

print("File fixed successfully!")
