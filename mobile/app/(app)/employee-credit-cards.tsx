import React from 'react';
import EmployeeCategoryOverview from '../../components/EmployeeCategoryOverview';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function EmployeeCreditCardsScreen() {
  useTranslation(); // subscribe to language changes
  return <EmployeeCategoryOverview category="credit_card" />;
}
