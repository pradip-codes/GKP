import React from 'react';
import { View } from 'react-native';
import { AttendancePanel } from '../../../components/attendance/AttendancePanel';
import { ScreenHeader } from '../../../components/ScreenKit';
import { useTheme } from '../../../contexts/ThemeContext';

export default function SuperAdminAttendanceScreen() {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="Attendance" />
      <AttendancePanel />
    </View>
  );
}
