import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import LoanCalculator from '../../components/LoanCalculator';

export default function LoanCalculatorScreen() {
  const { isDark,  colors  } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <LoanCalculator />
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
  },
});
