import React from 'react';
import OperationalQueueScreen from '../../op-queue';
import i18n from '../../../../i18n';
import { useTranslation } from 'react-i18next';

export default function DigitalCurableOperatorQueue() {
  useTranslation(); // subscribe to language changes
  return <OperationalQueueScreen />;
}
