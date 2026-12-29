import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import { AadhaarVerify } from '../../components/AadhaarVerify';
import { fetchEmployeeOnboardingStatus, fetchEmployeeVerificationStatus, submitOnboardingStep } from '../../services/employee.service';
import { getEnrollmentStatus } from '../../services/attendance.service';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

type OnboardingStep = 'JOINING_FORM' | 'TERMS' | 'KYC' | 'VERIFICATION' | 'COMPLETED';

const BRANCH_JOINING_TERMS: Record<'PUNE' | 'PATNA', { id: string; title: string; text: string }[]> = {
  PUNE: [
    { id: 'login_time', title: 'Login Time', text: 'Login time is 9:30 AM sharp. Login after 9:30 AM will be marked late. ₹50 deduction per late mark, subject to applicable law.' },
    { id: 'notice_period', title: 'Notice Period', text: 'A 30-day notice period is mandatory before resignation.' },
    { id: 'sandwich_leave', title: 'Sandwich Leave', text: 'Leave taken before and after a weekly off may result in deduction for both days, as per company policy and applicable law.' },
    { id: 'salary_date', title: 'Salary Date', text: 'Monthly salary for the 1st to 30th/31st will be credited on the 15th of the following month.' },
    { id: 'unplanned_leave', title: 'Unplanned Leave', text: 'Unplanned leave without prior approval may attract a ₹500 penalty, subject to applicable law.' },
    { id: 'policy_acceptance', title: 'Policy Acceptance', text: 'All employees must follow company rules and HR policies. Acceptance of these terms is mandatory at the time of joining.' },
  ],
  PATNA: [
    { id: 'working_hours', title: 'Working Hours', text: 'Office working hours are from 10:00 AM to 7:00 PM. All employees are required to follow the designated login and logout timings.' },
    { id: 'training_period', title: 'Training Period', text: 'Initial 7 days of training are unpaid. If an employee generates a card during training, a bonus of ₹400 per card is applicable, subject to company verification and approval.' },
    { id: 'late_login_policy', title: 'Late Login Policy', text: 'Login after 10:00 AM: TC ₹50 per late login; TL/Manager ₹100 per late login.' },
    { id: 'salary_cycle', title: 'Salary Cycle', text: 'Salary for the period 1st to 30th/31st will be credited on the 15th of the following month.' },
    { id: 'notice_period', title: 'Notice Period', text: 'A mandatory 30-day notice period applies before resignation, as per policy and applicable terms.' },
    { id: 'leave_policy', title: 'Leave Policy', text: 'Sandwich leave applies when leave is taken on both Saturday and Sunday, subject to policy and law. Unplanned leave without prior approval may attract a ₹500 penalty, subject to applicable law and policy.' },
    { id: 'fraud_misconduct', title: 'Fraud & Misconduct', text: 'If fraud detected and verified by Internal Back Office is attributable to an employee, disciplinary action and recovery of losses where legally justified may apply. A ₹5,000 penalty may apply subject to applicable law. The company may initiate FIR/legal proceedings where warranted.' },
    { id: 'performance_termination', title: 'Performance & Termination', text: 'Employees must meet assigned targets and maintain satisfactory performance. Consistent underperformance may lead to review, corrective action, or termination in accordance with law and company policy.' },
    { id: 'policy_acceptance', title: 'Policy Acceptance', text: 'Employees must read, understand and comply with company rules, regulations and HR policies. Acceptance is mandatory at joining.' },
  ],
};

export default function EmployeeOnboardingScreen() {
  useTranslation(); // subscribe to language changes
  const { isDark,  colors  } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [currentStep, setCurrentStep] = useState<OnboardingStep>('JOINING_FORM');
  const [loading, setLoading] = useState(false);
  const [onboardingStatus, setOnboardingStatus] = useState<any>(null);
  const [branchCode, setBranchCode] = useState<'PUNE' | 'PATNA'>('PUNE');
  const [checkedTermIds, setCheckedTermIds] = useState<string[]>([]);

  // Form state
  const [formData, setFormData] = useState({
    // Joining Form
    fullName: '',
    dateOfBirth: '',
    gender: '',
    fatherName: '',
    motherName: '',
    maritalStatus: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    emergencyContact: '',
    emergencyRelation: '',
    education: '',
    workExperience: '',
    languages: '',
    
    // Terms
    termsAccepted: false,
    
    // KYC
    panNumber: '',
    aadhaarNumber: '',
    bankAccountHolderName: '',
    bankAccountNumber: '',
    ifscCode: '',
    panDocumentUri: '',
    panDocumentName: '',
    panDocumentType: '',
    aadhaarDocumentUri: '',
    aadhaarDocumentName: '',
    aadhaarDocumentType: '',
    bankDocumentUri: '',
    bankDocumentName: '',
    bankDocumentType: '',
  });

  useEffect(() => {
    loadOnboardingStatus();
  }, []);

  const loadOnboardingStatus = async () => {
    try {
      setLoading(true);
      const [status, verStatus] = await Promise.all([
        fetchEmployeeOnboardingStatus(),
        fetchEmployeeVerificationStatus().catch(() => null),
      ]);
      setOnboardingStatus(status);

      const rawBranch = String(
        verStatus?.branch_code || (status as any)?.branch_code || ''
      ).toUpperCase();
      const resolvedBranch: 'PUNE' | 'PATNA' = rawBranch.includes('PATNA') ? 'PATNA' : 'PUNE';
      setBranchCode(resolvedBranch);
      if (Array.isArray(verStatus?.joining_terms_checked_items)) {
        setCheckedTermIds(verStatus.joining_terms_checked_items);
      }
      
      // Resume at the first incomplete step based on the onboarding checklist
      if (status?.kyc_verified) {
        setCurrentStep('COMPLETED');
      } else if (status?.kyc_submitted) {
        setCurrentStep('VERIFICATION');
      } else if (status?.terms_completed && verStatus?.joining_terms_accepted !== false) {
        setCurrentStep('KYC');
      } else if (status?.joining_form_completed) {
        setCurrentStep('TERMS');
      }
    } catch (err: any) {
      console.error('Failed to load onboarding status:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleStepSubmit = async () => {
    try {
      if (currentStep === 'TERMS') {
        const expected = BRANCH_JOINING_TERMS[branchCode] || BRANCH_JOINING_TERMS.PUNE;
        const missing = expected.some((item) => !checkedTermIds.includes(item.id));
        if (missing || !formData.termsAccepted) {
          Alert.alert('Joining Terms Required', `Please acknowledge every ${branchCode} branch joining term before continuing.`);
          return;
        }
      }
      setLoading(true);
      
      const stepData = {
        step: currentStep,
        data: {
          ...formData,
          joiningTermsCheckedItems: (BRANCH_JOINING_TERMS[branchCode] || []).map((t) => t.id),
        },
      };

      await submitOnboardingStep(stepData);
      
      // Move to next step
      const stepOrder: OnboardingStep[] = ['JOINING_FORM', 'TERMS', 'KYC', 'VERIFICATION', 'COMPLETED'];
      const currentIndex = stepOrder.indexOf(currentStep);
      if (currentIndex < stepOrder.length - 1) {
        setCurrentStep(stepOrder[currentIndex + 1]);
      }
      
      Alert.alert(i18n.t('app_app_employee_onboarding.alert_success','Success'), i18n.t('app_app_employee_onboarding.alertmsg_step_completed_successfully','Step completed successfully!'));
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to submit step');
    } finally {
      setLoading(false);
    }
  };

  // Pick a KYC document (PAN / Aadhaar) and stash it for the multipart
  // upload performed by submitOnboardingStep's KYC branch.
  const handlePickKycDocument = async (docType: 'pan' | 'aadhaar' | 'bank') => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'image/jpg', 'application/pdf'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];

      if (docType === 'pan') {
        setFormData((prev) => ({
          ...prev,
          panDocumentUri: asset.uri,
          panDocumentName: asset.name || 'pan_card.jpg',
          panDocumentType: asset.mimeType || 'image/jpeg',
        }));
      } else if (docType === 'aadhaar') {
        setFormData((prev) => ({
          ...prev,
          aadhaarDocumentUri: asset.uri,
          aadhaarDocumentName: asset.name || 'aadhaar_card.jpg',
          aadhaarDocumentType: asset.mimeType || 'image/jpeg',
        }));
      } else {
        setFormData((prev) => ({
          ...prev,
          bankDocumentUri: asset.uri,
          bankDocumentName: asset.name || 'bank_proof.jpg',
          bankDocumentType: asset.mimeType || 'image/jpeg',
        }));
      }
    } catch (err: any) {
      Alert.alert(i18n.t('app_app_employee_onboarding.alert_error','Error'), i18n.t('app_app_employee_onboarding.alertmsg_could_not_select_the_document','Could not select the document.'));
    }
  };

  // Face enrollment is verified through the attendance module, not an
  // onboarding endpoint — the pipeline only opens once the face is enrolled.
  const handleCompleteVerification = async () => {
    try {
      setLoading(true);
      const enrollment = await getEnrollmentStatus();
      if (enrollment?.is_enrolled) {
        setCurrentStep('COMPLETED');
        Alert.alert(i18n.t('app_app_employee_onboarding.alert_success','Success'), i18n.t('app_app_employee_onboarding.alertmsg_face_enrollment_verified_onbo','Face enrollment verified. Onboarding complete!'));
      } else {
        Alert.alert(
          'Face Enrollment Pending',
          'Your face is not enrolled yet. Please complete face enrollment from the Attendance section, then return here.'
        );
      }
    } catch (err: any) {
      Alert.alert(i18n.t('app_app_employee_onboarding.alert_error','Error'), i18n.t('app_app_employee_onboarding.alertmsg_could_not_verify_face_enrollme','Could not verify face enrollment status.'));
    } finally {
      setLoading(false);
    }
  };

  const renderJoiningForm = () => (
    <Card style={styles.card}>
      <Text style={styles.cardTitle}>{i18n.t('employee_onboarding.joining_form','Joining Form')} </Text>
      <Text style={styles.cardSubtitle}>{i18n.t('employee_onboarding.please_fill_in_your_personal_details','Please fill in your personal details')} </Text>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.full_name','Full Name *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.fullName}
          onChangeText={(text) => setFormData({ ...formData, fullName: text })}
          placeholder={i18n.t('employee_onboarding.enter_your_full_name','Enter your full name')}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.date_of_birth','Date of Birth *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.dateOfBirth}
          onChangeText={(text) => setFormData({ ...formData, dateOfBirth: text })}
          placeholder={i18n.t('employee_onboarding.dd_mm_yyyy','DD/MM/YYYY')}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.gender','Gender *')} </Text>
        <View style={styles.buttonGroup}>
          {['Male', 'Female', 'Other'].map((gender) => (
            <TouchableOpacity
              key={gender}
              style={[
                styles.optionButton,
                formData.gender === gender && styles.optionButtonActive,
              ]}
              onPress={() => setFormData({ ...formData, gender })}
            >
              <Text
                style={[
                  styles.optionButtonText,
                  formData.gender === gender && styles.optionButtonTextActive,
                ]}
              >
                {gender}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.father_s_name','Father\'s Name *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.fatherName}
          onChangeText={(text) => setFormData({ ...formData, fatherName: text })}
          placeholder={i18n.t('employee_onboarding.enter_father_s_name','Enter father\'s name')}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.mother_s_name','Mother\'s Name *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.motherName}
          onChangeText={(text) => setFormData({ ...formData, motherName: text })}
          placeholder={i18n.t('employee_onboarding.enter_mother_s_name','Enter mother\'s name')}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.address','Address *')} </Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholderTextColor={colors.textLight}
          value={formData.address}
          onChangeText={(text) => setFormData({ ...formData, address: text })}
          placeholder={i18n.t('employee_onboarding.enter_your_full_address','Enter your full address')}
          multiline
          numberOfLines={3}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.city','City *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.city}
          onChangeText={(text) => setFormData({ ...formData, city: text })}
          placeholder={i18n.t('employee_onboarding.enter_city','Enter city')}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.state','State *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.state}
          onChangeText={(text) => setFormData({ ...formData, state: text })}
          placeholder={i18n.t('employee_onboarding.enter_state','Enter state')}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.pincode','Pincode *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.pincode}
          onChangeText={(text) => setFormData({ ...formData, pincode: text })}
          placeholder={i18n.t('employee_onboarding.enter_pincode','Enter pincode')}
          keyboardType="numeric"
          maxLength={6}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.emergency_contact','Emergency Contact *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.emergencyContact}
          onChangeText={(text) => setFormData({ ...formData, emergencyContact: text })}
          placeholder={i18n.t('employee_onboarding.enter_emergency_contact_number','Enter emergency contact number')}
          keyboardType="phone-pad"
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.emergency_relation','Emergency Relation *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.emergencyRelation}
          onChangeText={(text) => setFormData({ ...formData, emergencyRelation: text })}
          placeholder={i18n.t('employee_onboarding.e_g_father_spouse_sibling','e.g., Father, Spouse, Sibling')}
        />
      </View>

      <Button
        title={i18n.t('employee_onboarding.next_terms_conditions','Next: Terms & Conditions')}
        onPress={handleStepSubmit}
        loading={loading}
        style={{ marginTop: spacing.md }}
      />
    </Card>
  );

  const renderTerms = () => {
    const branchTerms = BRANCH_JOINING_TERMS[branchCode] || BRANCH_JOINING_TERMS.PUNE;
    const allBranchChecked = branchTerms.every((item) => checkedTermIds.includes(item.id));
    const toggleTermClause = (id: string) => {
      setCheckedTermIds((prev) =>
        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
      );
    };

    return (
      <Card style={styles.card}>
        <Text style={styles.cardTitle}>Joining Terms & Conditions ({branchCode} Branch)</Text>
        <Text style={styles.cardSubtitle}>
          Please acknowledge every {branchCode} branch clause ({checkedTermIds.filter((id) => branchTerms.some((t) => t.id === id)).length}/{branchTerms.length} accepted)
        </Text>

        <View style={{ gap: 10, marginVertical: spacing.sm }}>
          {branchTerms.map((term, idx) => {
            const isChecked = checkedTermIds.includes(term.id);
            return (
              <TouchableOpacity
                key={term.id}
                onPress={() => toggleTermClause(term.id)}
                activeOpacity={0.8}
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: isChecked ? colors.primary : colors.border,
                  backgroundColor: isChecked ? `${colors.primary}12` : (isDark ? colors.bg : '#F8FAFC'),
                }}
              >
                <View style={[styles.checkbox, isChecked && styles.checkboxChecked, { marginTop: 2 }]}>
                  {isChecked && <Icon name="check" size={14} color="#fff" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                    {idx + 1}. {term.title}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.textLight, marginTop: 3, lineHeight: 17 }}>
                    {term.text}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity
          style={styles.checkboxRow}
          onPress={() => setFormData({ ...formData, termsAccepted: !formData.termsAccepted })}
        >
          <View style={[styles.checkbox, formData.termsAccepted && styles.checkboxChecked]}>
            {formData.termsAccepted && <Icon name="check" size={14} color="#fff" />}
          </View>
          <Text style={styles.checkboxLabel}>{i18n.t('employee_onboarding.i_accept_the_terms_conditions','I accept all Joining Terms & Conditions above')} </Text>
        </TouchableOpacity>

        <Button
          title={i18n.t('employee_onboarding.next_kyc_verification','Next: KYC Verification')}
          onPress={handleStepSubmit}
          loading={loading}
          disabled={!formData.termsAccepted || !allBranchChecked}
          style={{ marginTop: spacing.md }}
        />
      </Card>
    );
  };

  const renderKYC = () => (
    <Card style={styles.card}>
      <Text style={styles.cardTitle}>{i18n.t('employee_onboarding.kyc_verification','KYC Verification')} </Text>
      <Text style={styles.cardSubtitle}>{i18n.t('employee_onboarding.upload_your_kyc_documents','Upload your KYC documents')} </Text>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.pan_number','PAN Number *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.panNumber}
          onChangeText={(text) => setFormData({ ...formData, panNumber: text.toUpperCase() })}
          placeholder={i18n.t('employee_onboarding.enter_pan_number','Enter PAN number')}
          autoCapitalize="characters"
          maxLength={10}
        />
      </View>

      <TouchableOpacity style={styles.uploadBox} onPress={() => handlePickKycDocument('pan')}>
        <Icon name="upload-cloud" size={32} color={colors.primaryLight} />
        <Text style={styles.uploadText}>
          {formData.panDocumentName ? `${formData.panDocumentName} ✓` : 'Upload PAN Card'}
        </Text>
      </TouchableOpacity>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.aadhaar_number','Aadhaar Number *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.aadhaarNumber}
          onChangeText={(text) => setFormData({ ...formData, aadhaarNumber: text })}
          placeholder={i18n.t('employee_onboarding.enter_aadhaar_number','Enter Aadhaar number')}
          keyboardType="numeric"
          maxLength={12}
        />
        <AadhaarVerify key={formData.aadhaarNumber} aadhaar={formData.aadhaarNumber} />
      </View>

      <TouchableOpacity style={styles.uploadBox} onPress={() => handlePickKycDocument('aadhaar')}>
        <Icon name="upload-cloud" size={32} color={colors.primaryLight} />
        <Text style={styles.uploadText}>
          {formData.aadhaarDocumentName ? `${formData.aadhaarDocumentName} ✓` : 'Upload Aadhaar Card'}
        </Text>
      </TouchableOpacity>

      <Text style={styles.cardSubtitle}>{i18n.t('employee_onboarding.bank_account_details','Bank Account Details')} </Text>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.account_holder_name','Account Holder Name *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.bankAccountHolderName}
          onChangeText={(text) => setFormData({ ...formData, bankAccountHolderName: text })}
          placeholder={i18n.t('employee_onboarding.name_as_per_bank_account','Name as per bank account')}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.account_number','Account Number *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.bankAccountNumber}
          onChangeText={(text) => setFormData({ ...formData, bankAccountNumber: text.replace(/\D/g, '') })}
          placeholder={i18n.t('employee_onboarding.bank_account_number','Bank account number')}
          keyboardType="numeric"
          maxLength={18}
        />
      </View>

      <View style={styles.formGroup}>
        <Text style={styles.label}>{i18n.t('employee_onboarding.ifsc_code','IFSC Code *')} </Text>
        <TextInput
          style={styles.input}
          placeholderTextColor={colors.textLight}
          value={formData.ifscCode}
          onChangeText={(text) => setFormData({ ...formData, ifscCode: text.toUpperCase() })}
          placeholder={i18n.t('employee_onboarding.e_g_hdfc0001234','e.g. HDFC0001234')}
          autoCapitalize="characters"
          maxLength={11}
        />
      </View>

      <TouchableOpacity style={styles.uploadBox} onPress={() => handlePickKycDocument('bank')}>
        <Icon name="upload-cloud" size={32} color={colors.primaryLight} />
        <Text style={styles.uploadText}>
          {formData.bankDocumentName ? `${formData.bankDocumentName} ✓` : 'Upload Bank Proof (Passbook / Cancelled Cheque)'}
        </Text>
      </TouchableOpacity>

      <Button
        title={i18n.t('employee_onboarding.next_face_verification','Next: Face Verification')}
        onPress={handleStepSubmit}
        loading={loading}
        disabled={!formData.panNumber || !formData.aadhaarNumber || !formData.bankAccountHolderName || !formData.bankAccountNumber || !formData.ifscCode}
        style={{ marginTop: spacing.md }}
      />
    </Card>
  );

  const renderVerification = () => (
    <Card style={styles.card}>
      <Text style={styles.cardTitle}>{i18n.t('employee_onboarding.face_verification','Face Verification')} </Text>
      <Text style={styles.cardSubtitle}>{i18n.t('employee_onboarding.complete_face_enrollment_for_attendance','Complete face enrollment for attendance')} </Text>

      <View style={styles.verificationBox}>
        <Icon name="user" size={64} color={colors.textLight} />
        <Text style={styles.verificationText}>
          Complete your face enrollment in the Attendance section to finish onboarding.
        </Text>
      </View>

      <Button
        title={i18n.t('employee_onboarding.go_to_face_enrollment','Go to Face Enrollment')}
        onPress={() => router.push('/(app)/attendance')}
        style={{ marginTop: spacing.md }}
      />

      <Button
        title={i18n.t('employee_onboarding.i_ve_enrolled_check_status','I\'ve Enrolled — Check Status')}
        onPress={handleCompleteVerification}
        loading={loading}
        style={{ marginTop: spacing.sm }}
      />
    </Card>
  );

  const renderCompleted = () => (
    <Card style={styles.card}>
      <View style={styles.completedContainer}>
        <Icon name="check-circle" size={80} color={colors.success} />
        <Text style={styles.completedTitle}>{i18n.t('employee_onboarding.onboarding_complete','Onboarding Complete!')} </Text>
        <Text style={styles.completedText}>
          Your onboarding has been completed successfully. You can now start using the employee app.
        </Text>
        <Button
          title={i18n.t('employee_onboarding.go_to_dashboard','Go to Dashboard')}
          onPress={() => router.push('/(app)/dashboard')}
          style={{ marginTop: spacing.lg }}
        />
      </View>
    </Card>
  );

  const renderStepIndicator = () => {
    const steps = [
      { key: 'JOINING_FORM', label: 'Joining Form' },
      { key: 'TERMS', label: 'Terms' },
      { key: 'KYC', label: 'KYC' },
      { key: 'VERIFICATION', label: 'Verification' },
    ];

    const stepOrder: OnboardingStep[] = ['JOINING_FORM', 'TERMS', 'KYC', 'VERIFICATION'];
    const currentIndex = stepOrder.indexOf(currentStep);

    return (
      <View style={styles.stepIndicator}>
        {steps.map((step, index) => {
          const isCompleted = index < currentIndex;
          const isCurrent = step.key === currentStep;
          
          return (
            <View key={step.key} style={styles.stepItem}>
              {index < steps.length - 1 && <View style={styles.stepLine} />}
              <View
                style={[
                  styles.stepCircle,
                  isCompleted && styles.stepCircleCompleted,
                  isCurrent && styles.stepCircleCurrent,
                ]}
              >
                {isCompleted ? (
                  <Icon name="check" size={12} color="#fff" />
                ) : (
                  <Text style={[styles.stepNumber, isCurrent && { color: '#fff' }]}>{index + 1}</Text>
                )}
              </View>
              <Text
                style={[
                  styles.stepLabel,
                  isCompleted && styles.stepLabelCompleted,
                  isCurrent && styles.stepLabelCurrent,
                ]}
              >
                {step.label}
              </Text>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <SafeAreaView edges={['left', 'right']} style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Icon name="chevron-left" size={24} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: spacing.sm }}>
            <Text style={styles.headerSubtitle}>{i18n.t('employee_onboarding.employee_onboarding','EMPLOYEE ONBOARDING')} </Text>
            <Text style={styles.headerTitle}>{i18n.t('employee_onboarding.complete_your_profile','Complete Your Profile')} </Text>
            <Text style={styles.headerDesc}>{i18n.t('employee_onboarding.join_gharkapaisa_in_4_simple_steps','Join Yohesa in 4 simple steps')} </Text>
          </View>
        </View>

        {/* Step Indicator */}
        {currentStep !== 'COMPLETED' && renderStepIndicator()}

        {/* Content */}
        {currentStep === 'JOINING_FORM' && renderJoiningForm()}
        {currentStep === 'TERMS' && renderTerms()}
        {currentStep === 'KYC' && renderKYC()}
        {currentStep === 'VERIFICATION' && renderVerification()}
        {currentStep === 'COMPLETED' && renderCompleted()}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scrollContent: {
    padding: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 0,
    paddingBottom: spacing.md,
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textLight,
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  headerDesc: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
  },
  stepIndicator: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  stepItem: {
    flex: 1,
    alignItems: 'center',
  },
  stepCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  stepCircleCompleted: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  stepCircleCurrent: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  stepNumber: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textLight,
  },
  stepLabel: {
    fontSize: 10,
    color: colors.textLight,
    textAlign: 'center',
  },
  stepLabelCompleted: {
    color: colors.success,
    fontWeight: '700',
  },
  stepLabelCurrent: {
    color: colors.primary,
    fontWeight: '700',
  },
  stepLine: {
    position: 'absolute',
    top: 16,
    left: '50%',
    width: '100%',
    height: 2,
    backgroundColor: colors.border,
  },
  card: {
    padding: spacing.lg,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 12,
    color: colors.textLight,
    marginBottom: spacing.lg,
  },
  formGroup: {
    marginBottom: spacing.md,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  input: {
    backgroundColor: isDark ? colors.bg : colors.inputBg,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 10,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 13,
    color: colors.text,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  buttonGroup: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  optionButton: {
    flex: 1,
    padding: spacing.sm,
    borderRadius: 8,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  optionButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  optionButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textLight,
  },
  optionButtonTextActive: {
    color: '#fff',
    fontWeight: '700',
  },
  termsContent: {
    maxHeight: 200,
    backgroundColor: colors.bg,
    borderRadius: 10,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  termsText: {
    fontSize: 11,
    color: colors.textLight,
    lineHeight: 18,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: spacing.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  checkboxLabel: {
    fontSize: 12,
    color: colors.text,
  },
  uploadBox: {
    backgroundColor: colors.bg,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  uploadText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.xs,
  },
  verificationBox: {
    backgroundColor: colors.bg,
    borderRadius: 12,
    padding: spacing.xl,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  verificationText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.md,
    textAlign: 'center',
  },
  completedContainer: {
    alignItems: 'center',
    padding: spacing.xl,
  },
  completedTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.success,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  completedText: {
    fontSize: 14,
    color: colors.textLight,
    textAlign: 'center',
    lineHeight: 20,
  },
});
