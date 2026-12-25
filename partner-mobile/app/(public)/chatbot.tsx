import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import Chatbot from '../../components/Chatbot';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function ChatbotScreen() {
  useTranslation(); // subscribe to language changes
  const { colors } = useTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <Chatbot />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
