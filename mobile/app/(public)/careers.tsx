import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  FlatList,
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import { FloatingInput } from '../../components/FloatingInput';
import apiClient from '../../services/api';
import { INDIAN_STATES, getDistrictsForState } from '../../data/indianStatesDistricts';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

const JOB_OPENINGS = [
  {
    id: '1',
    role: 'Telecaller / Sales Associate (TC)',
    department: 'Sales & Telecalling Support',
    location: 'Pune / Patna',
    type: 'Full-Time',
    openings: 12,
  },
  {
    id: '2',
    role: 'Team Leader (TL)',
    department: 'Sales & Team Management',
    location: 'Pune / Patna',
    type: 'Full-Time',
    openings: 4,
  },
  {
    id: '3',
    role: 'Operations & KYC Specialist',
    department: 'Verification & Banking Operations',
    location: 'Pune / Patna',
    type: 'Full-Time',
    openings: 5,
  },
];

// Option lists mirror the website InterviewRegistration form exactly
// ({ label, value } pairs where the website shows a descriptive label but stores a code)
// Shown until the live list loads; the server accepts these names
const DEFAULT_BRANCHES = ['PUNE - MAHARASHTRA', 'PATNA - BIHAR'];
const INDIAN_LANGUAGES = [
  'Hindi', 'English', 'Bengali', 'Telugu', 'Marathi', 'Tamil', 'Gujarati', 'Urdu',
  'Kannada', 'Odia', 'Malayalam', 'Punjabi', 'Assamese', 'Maithili', 'Santali',
  'Kashmiri', 'Nepali', 'Sindhi', 'Dogri', 'Konkani', 'Bodo', 'Manipur (Meitei)',
  'Dzongkha', 'Sanskrit', 'Konkani (Goan)', 'Tulu', 'Kodava', 'Mizo', 'Garo', 'Hmar',
];
const SOURCE_OPTIONS = ['Employee Reference', 'WhatsApp', 'Instagram', 'WorkIndia / Job Portal', 'College Reference', 'Other'];
const EXPERIENCE_OPTIONS = ['Fresher', 'Experienced'];
const QUALIFICATION_OPTIONS = ['12th', 'ITI', 'Diploma', 'Graduate', 'Post Graduate', 'Pursuing'];
const TWELFTH_STREAMS = ['Commerce', 'Science', 'Arts', 'Other'];
const UG_DEGREES = [
  { label: 'BA (Bachelor of Arts)', value: 'BA' },
  { label: 'BCom (Bachelor of Commerce)', value: 'BCom' },
  { label: 'BSc (Bachelor of Science)', value: 'BSc' },
  { label: 'BBA (Bachelor of Business Administration)', value: 'BBA' },
  { label: 'BCA (Bachelor of Computer Applications)', value: 'BCA' },
  { label: 'BCS (Bachelor of Computer Science)', value: 'BCS' },
  { label: 'BTech (Bachelor of Technology)', value: 'BTech' },
  { label: 'BE (Bachelor of Engineering)', value: 'BE' },
  { label: 'Other', value: 'Other' },
];
const PG_DEGREES = [
  { label: 'MA (Master of Arts)', value: 'MA' },
  { label: 'MCom (Master of Commerce)', value: 'MCom' },
  { label: 'MSc (Master of Science)', value: 'MSc' },
  { label: 'MCA (Master of Computer Applications)', value: 'MCA' },
  { label: 'MCS (Master of Computer Science)', value: 'MCS' },
  { label: 'MBA (Master of Business Administration)', value: 'MBA' },
  { label: 'MTech (Master of Technology)', value: 'MTech' },
  { label: 'ME (Master of Engineering)', value: 'ME' },
  { label: 'Other', value: 'Other' },
];
const DIPLOMA_TYPES = [
  'Diploma in Mechanical Engineering',
  'Diploma in Civil Engineering',
  'Diploma in Electrical Engineering',
  'Diploma in Computer / IT',
  'Diploma in Electronics & Telecommunication',
  'Diploma in Computer Applications (DCA)',
  'Diploma in Business Management',
  'Diploma in Pharmacy (D.Pharm)',
  'Other',
];
const PURSUING_YEARS = ['First Year', 'Second Year', 'Third Year', 'Fourth Year'];
const IMMEDIATE_JOINING_OPTIONS = [
  { label: 'Yes - Immediate Joining', value: 'Yes' },
  { label: 'No - Needs Notice Period', value: 'No' },
];
const LOCATION_OPTIONS = [
  { label: 'Yes - Comfortable with location', value: 'Yes' },
  { label: 'No - Prefers Remote / Other', value: 'No' },
];
const RELEVANT_EXPERIENCE_OPTIONS = [
  { label: 'Yes - Direct Financial / Domain Experience', value: 'Yes' },
  { label: 'No - Related / Fresh Experience', value: 'No' },
];
const TARGET_ROLE_OPTIONS = [
  'Financial Sales Executive',
  'Credit Card Specialist',
  'Sales Manager',
  'Branch Head',
  'Assistant Manager',
  'Manager',
  'Senior Manager',
  'Product Manager',
  'HR Executive',
  'HR Manager',
  'Senior HR Manager',
  'Recruiter',
  'Trainee Developer',
  'Junior Developer',
  'Senior Developer',
  'Frontend Developer',
  'Backend Developer',
  'Full Stack Developer',
  'Full Stack React / Node Developer',
  'Team Leader',
  'Telecaller',
  'Customer Support & Verification',
  'Partner Relationship Manager',
  'Operations Associate',
];

const calculateAge = (dob: string): number | null => {
  if (!dob) return null;
  const d = new Date(dob);
  if (isNaN(d.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - d.getFullYear();
  const m = today.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < d.getDate())) age--;
  return age;
};

type SelectOption = string | { label: string; value: string };

// Simple dropdown select built on Modal (no external picker dependency)
function FormSelect({
  label,
  value,
  options,
  onSelect,
  placeholder = 'Select',
  required,
  disabled,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onSelect: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [open, setOpen] = useState(false);
  const normalized = options.map((o) => (typeof o === 'string' ? { label: o, value: o } : o));
  const selectedLabel = normalized.find((o) => o.value === value)?.label;
  return (
    <View>
      <Text style={styles.inputLabel}>
        {label}
        {required ? ' *' : ''}
      </Text>
      <TouchableOpacity
        style={[styles.selectBox, disabled && { opacity: 0.6 }]}
        onPress={() => !disabled && setOpen(true)}
        disabled={disabled}
      >
        <Text style={[styles.selectText, !value && { color: colors.textLight }]}>
          {selectedLabel || value || placeholder}
        </Text>
        <Icon name="chevron-down" size={16} color={colors.textLight} />
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setOpen(false)}>
          <View style={styles.modalCard}>
            <FlatList
              data={normalized}
              keyExtractor={(o) => o.value}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.modalOption}
                  onPress={() => {
                    onSelect(item.value);
                    setOpen(false);
                  }}
                >
                  <Text style={styles.modalOptionText}>{item.label}</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

export default function CareersScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const params = useLocalSearchParams();
  const [activeTab, setActiveTab] = useState<'openings' | 'apply' | 'status'>(params.tab === 'apply' ? 'apply' : 'openings');

  // Application Form State (mirrors website InterviewRegistration formData)
  const [form, setForm] = useState({
    first_name: '',
    middle_name: '',
    last_name: '',
    date_of_birth: '',
    mobile_number: '',
    email_id: '',
    address_flat_no: '',
    address_society: '',
    address_area: '',
    address_state: '',
    address_district: '',
    address_city: '',
    pincode: '',
    highest_qualification: '',
    twelfth_stream: '',
    twelfth_stream_other: '',
    degree_type: '',
    degree_other: '',
    diploma_type: '',
    diploma_other: '',
    pursuing_year: '',
    passing_year: '',
    target_role: 'Financial Sales Executive',
    experience_type: 'Fresher',
    total_experience_years: '0',
    current_company: '',
    current_designation: '',
    last_salary_ctc: '',
    previous_salary: '',
    immediate_joining: 'Yes',
    notice_period_days: '0',
    comfortable_with_location: 'Yes',
    relevant_experience: 'Yes',
    branch_office: '',
    selected_hr: '',
    hr_id: '',
    hr_name: '',
    how_did_you_hear: 'WorkIndia / Job Portal',
  });
  const setField = (key: keyof typeof form, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const [languages, setLanguages] = useState<string[]>([]);
  const [branches, setBranches] = useState<string[]>(DEFAULT_BRANCHES);
  const [hrList, setHrList] = useState<{ id: string; full_name: string }[]>([]);
  const [hrLoading, setHrLoading] = useState(false);

  useEffect(() => {
    apiClient.get('/public/careers/branches').then((res) => {
      const names = (res.data?.data || []).map((b: any) => b.name).filter(Boolean);
      if (names.length) setBranches(names);
    }).catch(() => {});
  }, []);

  // Each branch has its own HR team
  useEffect(() => {
    setHrList([]);
    if (!form.branch_office) return;
    let cancelled = false;
    setHrLoading(true);
    apiClient.get('/public/careers/hr-list', { params: { branch: form.branch_office } })
      .then((res) => { if (!cancelled && Array.isArray(res.data?.data)) setHrList(res.data.data); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setHrLoading(false); });
    return () => { cancelled = true; };
  }, [form.branch_office]);

  const [submitting, setSubmitting] = useState(false);
  const [successRefCode, setSuccessRefCode] = useState<string | null>(null);

  // Mobile OTP state
  const [mobileOtpSent, setMobileOtpSent] = useState(false);
  const [mobileOtp, setMobileOtp] = useState('');
  const [mobileVerified, setMobileVerified] = useState(false);
  const [mobileOtpLoading, setMobileOtpLoading] = useState(false);

  // Email OTP state
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtp, setEmailOtp] = useState('');
  const [emailVerified, setEmailVerified] = useState(false);
  const [emailOtpLoading, setEmailOtpLoading] = useState(false);

  // Status Search State
  const [statusSearch, setStatusSearch] = useState('');
  const [candidateStatus, setCandidateStatus] = useState<any>(null);
  const [searchingStatus, setSearchingStatus] = useState(false);

  const candidateAge = useMemo(() => calculateAge(form.date_of_birth), [form.date_of_birth]);
  const dobIsFuture = !!form.date_of_birth && candidateAge !== null && candidateAge < 0;
  const ageInvalid = dobIsFuture || (candidateAge !== null && candidateAge < 18);

  const degreeOptions = form.highest_qualification === 'Post Graduate' ? PG_DEGREES : UG_DEGREES;
  const passingYearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    if (form.highest_qualification === 'Pursuing') {
      return Array.from({ length: 6 }, (_, i) => String(currentYear + i));
    }
    return Array.from({ length: currentYear - 1980 + 1 }, (_, i) => String(currentYear - i));
  }, [form.highest_qualification]);

  // Referral code from deep-link params — same keys the website reads (?ref, ?emp, ...)
  const referredByCode = useMemo(() => {
    const raw =
      params.ref || params.emp || params.employee_code || params.referral_code ||
      params.referral || params.referralCode || params.token || params.code;
    const v = Array.isArray(raw) ? raw[0] : raw;
    return typeof v === 'string' ? v : '';
  }, [params]);

  useEffect(() => {
    if (referredByCode) {
      setForm((prev) => ({ ...prev, how_did_you_hear: 'Employee Reference', hr_name: referredByCode }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [referredByCode]);

  const handleSendMobileOtp = async () => {
    const mob = form.mobile_number.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(mob)) {
      Alert.alert(i18n.t('app_public_careers.alert_invalid_mobile','Invalid Mobile'), i18n.t('app_public_careers.alertmsg_please_enter_a_valid_10_digit','Please enter a valid 10-digit mobile number'));
      return;
    }
    setMobileOtpLoading(true);
    try {
      await apiClient.post('/public/careers/verify-mobile', { mobile_number: mob });
      setMobileOtpSent(true);
      Alert.alert(i18n.t('app_public_careers.alert_otp_sent','OTP Sent'), i18n.t('app_public_careers.alertmsg_verification_otp_dispatched_to','Verification OTP dispatched to your mobile number'));
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to send OTP');
    } finally {
      setMobileOtpLoading(false);
    }
  };

  const handleVerifyMobileOtp = async () => {
    const code = mobileOtp.trim();
    if (code.length < 6) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_enter_the_6_digit_otp','Please enter the 6-digit OTP'));
      return;
    }
    setMobileOtpLoading(true);
    try {
      const mob = form.mobile_number.replace(/\D/g, '').slice(-10);
      await apiClient.post('/public/careers/verify-otp', {
        mobile_number: mob,
        mobile_otp: code,
        type: 'mobile',
      });
      setMobileVerified(true);
      setMobileOtpSent(false);
      Alert.alert(i18n.t('app_public_careers.alert_verified','Verified'), i18n.t('app_public_careers.alertmsg_mobile_number_verified_success','Mobile number verified successfully'));
    } catch (err: any) {
      Alert.alert('Invalid OTP', err.response?.data?.message || 'Incorrect OTP. Please try again.');
    } finally {
      setMobileOtpLoading(false);
    }
  };

  const handleSendEmailOtp = async () => {
    const em = form.email_id.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      Alert.alert(i18n.t('app_public_careers.alert_invalid_email','Invalid Email'), i18n.t('app_public_careers.alertmsg_please_enter_a_valid_email_add','Please enter a valid email address'));
      return;
    }
    setEmailOtpLoading(true);
    try {
      await apiClient.post('/public/careers/verify-email', { email_id: em });
      setEmailOtpSent(true);
      Alert.alert(i18n.t('app_public_careers.alert_otp_sent','OTP Sent'), i18n.t('app_public_careers.alertmsg_otp_sent_to_your_email_address','OTP sent to your email address'));
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to send OTP');
    } finally {
      setEmailOtpLoading(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    const code = emailOtp.trim();
    if (code.length < 6) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_enter_the_6_digit_otp','Please enter the 6-digit OTP'));
      return;
    }
    setEmailOtpLoading(true);
    try {
      await apiClient.post('/public/careers/verify-otp', {
        email_id: form.email_id.trim(),
        email_otp: code,
        type: 'email',
      });
      setEmailVerified(true);
      setEmailOtpSent(false);
      Alert.alert(i18n.t('app_public_careers.alert_verified','Verified'), i18n.t('app_public_careers.alertmsg_email_address_verified_success','Email address verified successfully'));
    } catch (err: any) {
      Alert.alert('Invalid OTP', err.response?.data?.message || 'Incorrect OTP. Please try again.');
    } finally {
      setEmailOtpLoading(false);
    }
  };

  const educationDetail =
    form.highest_qualification === '12th'
      ? form.twelfth_stream === 'Other' ? form.twelfth_stream_other : form.twelfth_stream
      : form.highest_qualification === 'Diploma'
        ? form.diploma_type === 'Other' ? form.diploma_other : form.diploma_type
        : form.degree_type === 'Other' ? form.degree_other : form.degree_type;

  const handleApply = async () => {
    const fullName = [form.first_name, form.middle_name, form.last_name]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');

    // ── Validation mirrors the website form exactly ──
    if (!form.first_name.trim() || !form.middle_name.trim() || !form.last_name.trim()) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_first_name_middle_name_and_l','First Name, Middle Name, and Last Name are all required.'));
      return;
    }
    if (!form.mobile_number || form.mobile_number.replace(/\D/g, '').length !== 10) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_enter_a_valid_10_digit','Please enter a valid 10-digit mobile number.'));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email_id.trim())) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_enter_a_valid_email_add','Please enter a valid Email address.'));
      return;
    }
    if (!mobileVerified) {
      Alert.alert(i18n.t('app_public_careers.alert_verification_required','Verification Required'), i18n.t('app_public_careers.alertmsg_please_verify_your_mobile_numb','Please verify your Mobile Number with OTP before submitting.'));
      return;
    }
    if (!emailVerified) {
      Alert.alert(i18n.t('app_public_careers.alert_verification_required','Verification Required'), i18n.t('app_public_careers.alertmsg_please_verify_your_email_addre','Please verify your Email Address with OTP before submitting.'));
      return;
    }
    if (!form.date_of_birth) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_date_of_birth_is_required','Date of Birth is required.'));
      return;
    }
    if (dobIsFuture) {
      Alert.alert(i18n.t('app_public_careers.alert_invalid_dob','Invalid DOB'), i18n.t('app_public_careers.alertmsg_date_of_birth_cannot_be_in_the','Date of Birth cannot be in the future.'));
      return;
    }
    if (candidateAge === null || candidateAge < 18) {
      Alert.alert(i18n.t('app_public_careers.alert_age_restriction','Age Restriction'), i18n.t('app_public_careers.alertmsg_candidate_must_be_at_least','⚠️ Candidate must be at least 18 years old to apply.'));
      return;
    }
    if (!form.address_flat_no.trim() || !form.address_society.trim() || !form.address_area.trim() ||
        !form.address_state || !form.address_district || !form.address_city.trim() || !form.pincode.trim()) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_complete_all_address_fi','Please complete all address fields (Flat No., Society, Area, State, District, City, Pincode).'));
      return;
    }
    if (!form.highest_qualification) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_your_highest_edu','Please select your Highest Educational Qualification.'));
      return;
    }
    if (form.highest_qualification === '12th') {
      if (!form.twelfth_stream) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_your_12th_stream','Please select your 12th Stream (Commerce, Science, Arts, Other).'));
        return;
      }
      if (form.twelfth_stream === 'Other' && !form.twelfth_stream_other.trim()) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_specify_your_12th_strea','Please specify your 12th Stream name.'));
        return;
      }
    }
    if (form.highest_qualification === 'Graduate') {
      if (!form.degree_type) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_your_graduate_de','Please select your Graduate Degree Type.'));
        return;
      }
      if (form.degree_type === 'Other' && !form.degree_other.trim()) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_specify_your_graduate_d','Please specify your Graduate Degree name.'));
        return;
      }
    }
    if (form.highest_qualification === 'Diploma') {
      if (!form.diploma_type) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_your_diploma_typ','Please select your Diploma Type.'));
        return;
      }
      if (form.diploma_type === 'Other' && !form.diploma_other.trim()) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_specify_your_diploma_na','Please specify your Diploma name.'));
        return;
      }
    }
    if (form.highest_qualification === 'Post Graduate') {
      if (!form.degree_type) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_your_post_gradua','Please select your Post Graduate Degree Type.'));
        return;
      }
      if (form.degree_type === 'Other' && !form.degree_other.trim()) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_specify_your_post_gradu','Please specify your Post Graduate Degree name.'));
        return;
      }
    }
    if (form.highest_qualification === 'Pursuing') {
      if (!form.degree_type) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_your_pursuing_de','Please select your Pursuing Degree Type.'));
        return;
      }
      if (form.degree_type === 'Other' && !form.degree_other.trim()) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_specify_your_pursuing_d','Please specify your Pursuing Degree name.'));
        return;
      }
      if (!form.pursuing_year) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_your_current_yea','Please select your Current Year of Study.'));
        return;
      }
    }
    if (!form.passing_year) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_your_passing_yea','Please select your Passing Year / Expected Passing Year.'));
      return;
    }
    if (form.experience_type === 'Experienced') {
      if (!form.total_experience_years.trim() || !form.current_company.trim() || !form.current_designation.trim()) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_complete_total_experien','Please complete Total Experience, Current / Last Company and Designation.'));
        return;
      }
      if (!form.previous_salary.trim()) {
        Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_enter_your_previous_sal','Please enter your Previous Salary (Monthly ₹).'));
        return;
      }
    }
    if (!form.immediate_joining) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_if_you_are_avail','Please select if you are available for Immediate Joining.'));
      return;
    }
    if (form.immediate_joining === 'No' && !form.notice_period_days.trim()) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_enter_your_notice_perio','Please enter your Notice Period (Days).'));
      return;
    }
    if (!form.comfortable_with_location) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_if_you_are_comfo','Please select if you are comfortable with the job location.'));
      return;
    }
    if (!form.relevant_experience) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_if_you_have_rele','Please select if you have relevant experience.'));
      return;
    }
    if (!form.branch_office) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), 'Please select a Branch Office.');
      return;
    }
    if (!form.selected_hr) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_select_an_hr_reference','Please select an HR reference.'));
      return;
    }
    const needsHrDetail =
      form.selected_hr === 'Other' || form.selected_hr === 'Other HR / Reference' ||
      form.how_did_you_hear === 'Employee Reference' || form.how_did_you_hear === 'Other';
    if (needsHrDetail && !form.hr_name.trim()) {
      Alert.alert('Required', form.how_did_you_hear === 'Employee Reference'
        ? 'Please enter Referring Employee Name or ID.'
        : 'Please enter the HR Name or Reference details.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.post('/public/careers/register', {
        full_name: fullName,
        first_name: form.first_name.trim(),
        middle_name: form.middle_name.trim(),
        last_name: form.last_name.trim(),
        age: candidateAge,
        mobile_number: form.mobile_number.replace(/\D/g, '').slice(-10),
        email_id: form.email_id.trim().toLowerCase(),
        date_of_birth: form.date_of_birth,
        current_address: `${form.address_flat_no.trim()}, ${form.address_society.trim()}, ${form.address_area.trim()}, ${form.address_city.trim()}, ${form.address_district}, ${form.address_state} - ${form.pincode.trim()}`,
        address_flat_no: form.address_flat_no.trim(),
        address_society: form.address_society.trim(),
        address_area: form.address_area.trim(),
        address_state: form.address_state,
        address_district: form.address_district,
        address_city: form.address_city.trim(),
        pincode: form.pincode.trim(),
        highest_qualification: form.highest_qualification,
        education_stream: form.highest_qualification === '12th' ? form.twelfth_stream : '',
        education_detail: educationDetail,
        pursuing_year: form.pursuing_year,
        passing_year: form.passing_year,
        experience_type: form.experience_type,
        total_experience_years: form.total_experience_years || '0',
        current_company: form.current_company.trim(),
        current_designation: form.current_designation.trim(),
        last_salary_ctc: form.last_salary_ctc,
        expected_salary: form.experience_type === 'Experienced' ? form.previous_salary : '',
        previous_salary: form.experience_type === 'Experienced' ? form.previous_salary : '',
        immediate_joining: form.immediate_joining === 'Yes',
        notice_period_days: form.immediate_joining === 'Yes' ? '0' : form.notice_period_days,
        comfortable_with_location: form.comfortable_with_location === 'Yes',
        relevant_experience: form.relevant_experience === 'Yes',
        how_did_you_hear: form.how_did_you_hear,
        branch_office: form.branch_office,
        selected_hr: form.selected_hr,
        hr_id: form.hr_id || null,
        fluent_languages: languages,
        hr_name: form.hr_name.trim(),
        hr_reference: form.hr_name.trim() || null,
        referred_by_employee_id: referredByCode || null,
        ref: referredByCode || null,
        target_role: form.target_role,
      });

      const ref = res?.data?.reference_code || res?.data?.data?.reference_code;
      setSuccessRefCode(ref || null);
      Alert.alert(
        'Application Submitted',
        ref
          ? `Your application has been received! Reference Code: ${ref}`
          : 'Your application has been received! Our HR team will reach out to you shortly.'
      );
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to submit job application');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckStatus = async () => {
    if (!statusSearch.trim()) {
      Alert.alert(i18n.t('app_public_careers.alert_required','Required'), i18n.t('app_public_careers.alertmsg_please_enter_candidate_referen','Please enter Candidate Reference Code or Mobile'));
      return;
    }
    setSearchingStatus(true);
    setCandidateStatus(null);
    try {
      const query = statusSearch.trim();
      const isMobile = /^\d{10}$/.test(query);
      const url = isMobile
        ? `/public/careers/reference-code/${query}`
        : `/public/careers/status/${query}`;
      const res = await apiClient.get(url);

      if (res?.data?.data) {
        setCandidateStatus(res.data.data);
      } else {
        Alert.alert(i18n.t('app_public_careers.alert_not_found','Not Found'), i18n.t('app_public_careers.alertmsg_no_application_found_with_the','No application found with the given reference code'));
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Could not fetch status');
    } finally {
      setSearchingStatus(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('careers.careers_hiring','CAREERS & HIRING')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('careers.join_gharkapaisa_team','Join GharKaPaisa Team')} </Text>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'openings' && styles.activeTabBtn]}
          onPress={() => setActiveTab('openings')}
        >
          <Text style={[styles.tabBtnText, activeTab === 'openings' && styles.activeTabBtnText]}>
            Open Positions
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'apply' && styles.activeTabBtn]}
          onPress={() => setActiveTab('apply')}
        >
          <Text style={[styles.tabBtnText, activeTab === 'apply' && styles.activeTabBtnText]}>
            Apply Online
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'status' && styles.activeTabBtn]}
          onPress={() => setActiveTab('status')}
        >
          <Text style={[styles.tabBtnText, activeTab === 'status' && styles.activeTabBtnText]}>
            Check Status
          </Text>
        </TouchableOpacity>
      </View>

      {/* TAB 1: Openings */}
      {activeTab === 'openings' && (
        <View style={{ gap: spacing.sm }}>
          {JOB_OPENINGS.map((job) => (
            <Card key={job.id} style={styles.jobCard}>
              <View style={styles.jobHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.jobRole}>{job.role}</Text>
                  <Text style={styles.jobDept}>{job.department}</Text>
                </View>
                <View style={styles.openingBadge}>
                  <Text style={styles.openingText}>{job.openings} Openings</Text>
                </View>
              </View>

              <View style={styles.jobMetaRow}>
                <Text style={styles.jobMeta}>📍 {job.location}</Text>
                <Text style={styles.jobMeta}>💼 {job.type}</Text>
              </View>

              <Button
                variant="teal"
                title={i18n.t('careers.apply_for_this_role','Apply for this Role')}
                onPress={() => {
                  const role = job.role;
                  setField('target_role', role.includes('TC') ? 'Telecaller' : role.includes('TL') ? 'Team Leader' : 'Operations Associate');
                  setActiveTab('apply');
                }}
                style={{ marginTop: spacing.sm }}
              />
            </Card>
          ))}
        </View>
      )}

      {/* TAB 2: Apply Form */}
      {activeTab === 'apply' && (
        <Card style={styles.card}>
          <Text style={styles.formTitle}>{i18n.t('careers.candidate_interview_registration','Candidate Interview Registration')} </Text>
          <Text style={styles.formSubtitle}>
            Submit your profile for instant review by our Talent Acquisition team.
          </Text>

          {/* 1. Personal Details */}
          <Text style={styles.sectionTitle}>{i18n.t('careers.1_personal_details_contact_verification','1. Personal Details & Contact Verification')} </Text>

          <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.first_name','First Name *')} icon="person" value={form.first_name} onChangeText={(v) => setField('first_name', v)} />
          <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.middle_name','Middle Name *')} icon="person" value={form.middle_name} onChangeText={(v) => setField('middle_name', v)} />
          <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.last_name','Last Name *')} icon="person" value={form.last_name} onChangeText={(v) => setField('last_name', v)} />

          <Text style={styles.inputLabel}>{i18n.t('careers.mobile_number','Mobile Number *')} </Text>
          <View style={styles.otpRow}>
            <TextInput
              style={[styles.textInput, styles.otpInput, mobileVerified && { opacity: 0.6 }]}
              placeholder={i18n.t('careers.10_digit_mobile_number','10 digit mobile number')}
              placeholderTextColor={colors.textLight}
              value={form.mobile_number}
              onChangeText={(v) => {
                setField('mobile_number', v);
                setMobileVerified(false);
                setMobileOtpSent(false);
                setMobileOtp('');
              }}
              keyboardType="phone-pad"
              maxLength={10}
              editable={!mobileVerified}
            />
            {!mobileVerified ? (
              <TouchableOpacity
                style={styles.otpBtn}
                onPress={mobileOtpSent ? handleVerifyMobileOtp : handleSendMobileOtp}
                disabled={mobileOtpLoading}
              >
                {mobileOtpLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.otpBtnText}>{mobileOtpSent ? 'Verify' : 'Send OTP'}</Text>
                )}
              </TouchableOpacity>
            ) : (
              <View style={styles.verifiedBadge}>
                <Icon name="check" size={14} color="#059669" />
                <Text style={styles.verifiedText}>{i18n.t('careers.verified','Verified')} </Text>
              </View>
            )}
          </View>
          {mobileOtpSent && !mobileVerified && (
            <>
              <TextInput
                style={styles.textInput}
                placeholder={i18n.t('careers.enter_6_digit_mobile_otp','Enter 6-digit Mobile OTP')}
                placeholderTextColor={colors.textLight}
                value={mobileOtp}
                onChangeText={setMobileOtp}
                keyboardType="number-pad"
                maxLength={6}
              />
              <TouchableOpacity
                style={styles.otpCancelRow}
                onPress={() => {
                  setMobileOtpSent(false);
                  setMobileOtp('');
                }}
              >
                <Icon name="close" size={12} color={colors.textLight} />
                <Text style={styles.otpCancelText}>{i18n.t('careers.cancel_verification','Cancel verification')} </Text>
              </TouchableOpacity>
            </>
          )}

          <Text style={styles.inputLabel}>{i18n.t('careers.email_address','Email Address *')} </Text>
          <View style={styles.otpRow}>
            <TextInput
              style={[styles.textInput, styles.otpInput, emailVerified && { opacity: 0.6 }]}
              placeholder={i18n.t('careers.name_example_com','name@example.com')}
              placeholderTextColor={colors.textLight}
              value={form.email_id}
              onChangeText={(v) => {
                setField('email_id', v);
                setEmailVerified(false);
                setEmailOtpSent(false);
                setEmailOtp('');
              }}
              autoCapitalize="none"
              keyboardType="email-address"
              editable={!emailVerified}
            />
            {!emailVerified ? (
              <TouchableOpacity
                style={styles.otpBtn}
                onPress={emailOtpSent ? handleVerifyEmailOtp : handleSendEmailOtp}
                disabled={emailOtpLoading}
              >
                {emailOtpLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.otpBtnText}>{emailOtpSent ? 'Verify' : 'Send OTP'}</Text>
                )}
              </TouchableOpacity>
            ) : (
              <View style={styles.verifiedBadge}>
                <Icon name="check" size={14} color="#059669" />
                <Text style={styles.verifiedText}>{i18n.t('careers.verified','Verified')} </Text>
              </View>
            )}
          </View>
          {emailOtpSent && !emailVerified && (
            <>
              <TextInput
                style={styles.textInput}
                placeholder={i18n.t('careers.enter_6_digit_email_otp','Enter 6-digit Email OTP')}
                placeholderTextColor={colors.textLight}
                value={emailOtp}
                onChangeText={setEmailOtp}
                keyboardType="number-pad"
                maxLength={6}
              />
              <TouchableOpacity
                style={styles.otpCancelRow}
                onPress={() => {
                  setEmailOtpSent(false);
                  setEmailOtp('');
                }}
              >
                <Icon name="close" size={12} color={colors.textLight} />
                <Text style={styles.otpCancelText}>{i18n.t('careers.cancel_verification','Cancel verification')} </Text>
              </TouchableOpacity>
            </>
          )}

          <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.date_of_birth','Date of Birth *')} icon="calendar" value={form.date_of_birth} onChangeText={(v) => setField('date_of_birth', v)} maxLength={10} />
          {dobIsFuture && (
            <Text style={styles.warnText}>{i18n.t('careers.date_of_birth_cannot_be_in_the_future','⚠️ Date of Birth cannot be in the future.')} </Text>
          )}
          {!dobIsFuture && candidateAge !== null && candidateAge < 18 && (
            <Text style={styles.warnText}>{i18n.t('careers.candidate_must_be_at_least_18_years_old_to_apply','⚠️ Candidate must be at least 18 years old to apply.')} </Text>
          )}
          {!dobIsFuture && candidateAge !== null && candidateAge >= 18 && (
            <View style={styles.ageBadge}>
              <Icon name="check" size={12} color="#059669" />
              <Text style={styles.ageBadgeText}>Age Verified: {candidateAge} years</Text>
            </View>
          )}

          {/* 2. Address */}
          <Text style={styles.sectionTitle}>{i18n.t('careers.2_current_residential_address','2. Current Residential Address')} </Text>
          <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.flat_no_house_no','Flat No. / House No. *')} icon="location" value={form.address_flat_no} onChangeText={(v) => setField('address_flat_no', v)} />
          <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.society_apartment_name','Society / Apartment Name *')} icon="location" value={form.address_society} onChangeText={(v) => setField('address_society', v)} />
          <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.area_landmark','Area / Landmark *')} icon="location" value={form.address_area} onChangeText={(v) => setField('address_area', v)} />
          <FormSelect
            label={i18n.t('careers.state','State')}
            value={form.address_state}
            options={INDIAN_STATES.map((s) => s.name)}
            onSelect={(v) => {
              setField('address_state', v);
              setField('address_district', '');
            }}
            placeholder={i18n.t('careers.select_state','Select State')}
            required
          />
          <FormSelect
            label={i18n.t('careers.district','District')}
            value={form.address_district}
            options={getDistrictsForState(form.address_state)}
            onSelect={(v) => setField('address_district', v)}
            placeholder={form.address_state ? 'Select District' : 'Select State first'}
            required
            disabled={!form.address_state}
          />
          <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.city_town','City / Town *')} icon="location" value={form.address_city} onChangeText={(v) => setField('address_city', v)} />
          <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.pincode','Pincode *')} icon="map" value={form.pincode} onChangeText={(v) => setField('pincode', v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} />

          {/* 3. Education */}
          <Text style={styles.sectionTitle}>{i18n.t('careers.3_education','3. Education')} </Text>
          <Text style={styles.minQualNote}>{i18n.t('careers.minimum_educational_qualification_required_12th_','Minimum educational qualification required: 12th Pass.')} </Text>
          <FormSelect
            label={i18n.t('careers.highest_qualification','Highest Qualification')}
            value={form.highest_qualification}
            options={QUALIFICATION_OPTIONS}
            onSelect={(v) => {
              setField('highest_qualification', v);
              setField('twelfth_stream', '');
              setField('twelfth_stream_other', '');
              setField('degree_type', '');
              setField('degree_other', '');
              setField('diploma_type', '');
              setField('diploma_other', '');
              setField('pursuing_year', '');
              setField('passing_year', '');
            }}
            required
          />
          {form.highest_qualification === '12th' && (
            <>
              <FormSelect label={i18n.t('careers.stream','Stream')} value={form.twelfth_stream} options={TWELFTH_STREAMS} onSelect={(v) => { setField('twelfth_stream', v); setField('twelfth_stream_other', ''); }} required />
              {form.twelfth_stream === 'Other' && (
                <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.specify_stream','Specify Stream')} icon="pricetag" value={form.twelfth_stream_other} onChangeText={(v) => setField('twelfth_stream_other', v)} />
              )}
            </>
          )}
          {(form.highest_qualification === 'Graduate' || form.highest_qualification === 'Pursuing') && (
            <>
              <FormSelect label={i18n.t('careers.degree_type','Degree Type')} value={form.degree_type} options={degreeOptions} onSelect={(v) => { setField('degree_type', v); setField('degree_other', ''); }} required />
              {form.degree_type === 'Other' && (
                <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.specify_degree','Specify Degree')} icon="pricetag" value={form.degree_other} onChangeText={(v) => setField('degree_other', v)} />
              )}
            </>
          )}
          {form.highest_qualification === 'Diploma' && (
            <>
              <FormSelect label={i18n.t('careers.diploma_type','Diploma Type')} value={form.diploma_type} options={DIPLOMA_TYPES} onSelect={(v) => { setField('diploma_type', v); setField('diploma_other', ''); }} required />
              {form.diploma_type === 'Other' && (
                <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.specify_diploma_name','Specify Diploma Name')} icon="pricetag" value={form.diploma_other} onChangeText={(v) => setField('diploma_other', v)} />
              )}
            </>
          )}
          {form.highest_qualification === 'Post Graduate' && (
            <>
              <FormSelect label={i18n.t('careers.degree_type','Degree Type')} value={form.degree_type} options={degreeOptions} onSelect={(v) => { setField('degree_type', v); setField('degree_other', ''); }} required />
              {form.degree_type === 'Other' && (
                <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.specify_degree','Specify Degree')} icon="pricetag" value={form.degree_other} onChangeText={(v) => setField('degree_other', v)} />
              )}
            </>
          )}
          {form.highest_qualification === 'Pursuing' && (
            <FormSelect label={i18n.t('careers.current_year_of_study','Current Year of Study')} value={form.pursuing_year} options={PURSUING_YEARS} onSelect={(v) => setField('pursuing_year', v)} required />
          )}
          <FormSelect
            label={form.highest_qualification === 'Pursuing' ? 'Expected Passing Year' : 'Passing Year'}
            value={form.passing_year}
            options={passingYearOptions}
            onSelect={(v) => setField('passing_year', v)}
            required
          />

          {/* 4. Experience */}
          <Text style={styles.sectionTitle}>{i18n.t('careers.4_experience_job_role','4. Experience & Job Role')} </Text>
          <FormSelect
            label={i18n.t('careers.target_job_role','Target Job Role')}
            value={form.target_role}
            options={TARGET_ROLE_OPTIONS}
            onSelect={(v) => setField('target_role', v)}
            required
          />
          <FormSelect
            label={i18n.t('careers.fresher_experienced','Fresher / Experienced')}
            value={form.experience_type}
            options={EXPERIENCE_OPTIONS}
            onSelect={(v) => {
              setField('experience_type', v);
              if (v === 'Fresher') setField('previous_salary', '');
            }}
            required
          />
          {form.experience_type === 'Experienced' && (
            <>
              <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.total_experience_years','Total Experience (Years) *')} icon="briefcase" value={form.total_experience_years} onChangeText={(v) => setField('total_experience_years', v)} keyboardType="decimal-pad" />
              <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.current_last_company','Current / Last Company *')} icon="storefront" value={form.current_company} onChangeText={(v) => setField('current_company', v)} />
              <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.current_last_designation','Current / Last Designation *')} icon="person" value={form.current_designation} onChangeText={(v) => setField('current_designation', v)} />
              <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.last_annual_ctc','Last Annual CTC (₹)')} icon="cash" value={form.last_salary_ctc} onChangeText={(v) => setField('last_salary_ctc', v)} keyboardType="numeric" />
            </>
          )}
          {/* Previous Salary (Monthly ₹) — required for Experienced, disabled for Freshers (same as website) */}
          <FloatingInput containerStyle={{ marginBottom: spacing.sm }}
            label={form.experience_type === 'Experienced' ? 'Previous Salary (Monthly ₹) *' : 'Previous Salary (Monthly ₹)'}
            icon="cash"
            value={form.experience_type === 'Fresher' ? '' : form.previous_salary}
            onChangeText={(v) => setField('previous_salary', v)}
            keyboardType="numeric"
            editable={form.experience_type !== 'Fresher'}
          />
          <FormSelect
            label={i18n.t('careers.available_for_immediate_joining','Available for Immediate Joining?')}
            value={form.immediate_joining}
            options={IMMEDIATE_JOINING_OPTIONS}
            onSelect={(v) => {
              setField('immediate_joining', v);
              if (v === 'Yes') setField('notice_period_days', '0');
            }}
            required
          />
          {form.immediate_joining === 'No' && (
            <>
              <FloatingInput containerStyle={{ marginBottom: spacing.sm }} label={i18n.t('careers.notice_period_days','Notice Period (Days) *')} icon="time" value={form.notice_period_days} onChangeText={(v) => setField('notice_period_days', v)} keyboardType="number-pad" />
            </>
          )}
          <FormSelect
            label={i18n.t('careers.comfortable_with_job_location','Comfortable with job location?')}
            value={form.comfortable_with_location}
            options={LOCATION_OPTIONS}
            onSelect={(v) => setField('comfortable_with_location', v)}
            required
          />
          <FormSelect
            label={i18n.t('careers.do_you_have_relevant_experience','Do you have relevant experience?')}
            value={form.relevant_experience}
            options={RELEVANT_EXPERIENCE_OPTIONS}
            onSelect={(v) => setField('relevant_experience', v)}
            required
          />

          <Text style={styles.inputLabel}>Fluent Languages{languages.length ? ` (${languages.length} selected)` : ''}</Text>
          <View style={styles.chipRow}>
            {INDIAN_LANGUAGES.map((lang) => {
              const on = languages.includes(lang);
              return (
                <TouchableOpacity
                  key={lang}
                  onPress={() => setLanguages((prev) => (on ? prev.filter((l) => l !== lang) : [...prev, lang]))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  style={[styles.chip, on && { backgroundColor: colors.teal, borderColor: colors.teal }]}
                >
                  <Text style={[styles.chipText, on && { color: '#fff' }]}>{lang}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* 5. HR & Source */}
          <Text style={styles.sectionTitle}>{i18n.t('careers.5_hr_source','5. HR & Source')} </Text>
          <FormSelect
            label="Branch Office"
            value={form.branch_office}
            options={branches}
            onSelect={(v) => setForm((prev) => ({ ...prev, branch_office: v, selected_hr: '', hr_id: '' }))}
            placeholder="Select Branch Office"
            required
          />
          <FormSelect
            label={i18n.t('careers.select_hr','Select HR')}
            value={form.hr_id || form.selected_hr}
            options={[...hrList.map((hr) => ({ label: hr.full_name, value: String(hr.id) })), 'Other']}
            onSelect={(v) => {
              const hr = hrList.find((h) => String(h.id) === v);
              setForm((prev) => ({
                ...prev,
                selected_hr: hr ? hr.full_name : 'Other',
                hr_id: hr ? v : '',
                // Keep the referring employee's name; it uses the same field
                hr_name: prev.how_did_you_hear === 'Employee Reference' ? prev.hr_name : '',
              }));
            }}
            placeholder={!form.branch_office ? 'Select Branch Office first' : hrLoading ? 'Loading HR list...' : 'Select an HR'}
            disabled={!form.branch_office || hrLoading}
            required
          />
          {(form.selected_hr === 'Other HR / Reference' || form.selected_hr === 'Other' || form.how_did_you_hear === 'Employee Reference' || form.how_did_you_hear === 'Other') && (
            <>
              <FloatingInput containerStyle={{ marginBottom: spacing.sm }}
                label={form.how_did_you_hear === 'Employee Reference' ? 'Referring Employee Name / Reference Details *' : 'HR Name / Reference Details *'}
                icon="person"
                value={form.hr_name}
                onChangeText={(v) => setField('hr_name', v)}
              />
            </>
          )}
          <FormSelect
            label={i18n.t('careers.how_did_you_hear_about_this_job','How did you hear about this job?')}
            value={form.how_did_you_hear}
            options={SOURCE_OPTIONS}
            onSelect={(v) => setField('how_did_you_hear', v)}
            required
          />

          <Button
            variant="teal"
            title={i18n.t('careers.complete_candidate_registration','Complete Candidate Registration')}
            onPress={handleApply}
            loading={submitting}
            disabled={ageInvalid}
            style={{ marginTop: spacing.md }}
          />
        </Card>
      )}

      {/* TAB 3: Status */}
      {activeTab === 'status' && (
        <Card style={styles.card}>
          <Text style={styles.formTitle}>{i18n.t('careers.track_candidate_application','Track Candidate Application')} </Text>
          <Text style={styles.formSubtitle}>
            Check your interview schedule and recruitment outcome.
          </Text>

          <Text style={styles.inputLabel}>{i18n.t('careers.candidate_reference_code_or_mobile','Candidate Reference Code or Mobile')} </Text>
          <View style={styles.searchBox}>
            <Icon name="search" size={18} color={colors.textLight} />
            <TextInput
              style={styles.searchInput}
              placeholder={i18n.t('careers.e_g_cand10072_or_9876543210','e.g. CAND10072 or 9876543210')}
              placeholderTextColor={colors.textLight}
              value={statusSearch}
              onChangeText={setStatusSearch}
              autoCapitalize="characters"
            />
          </View>

          <Button
            variant="teal"
            title={i18n.t('careers.search_candidate_record','Search Candidate Record')}
            onPress={handleCheckStatus}
            loading={searchingStatus}
            style={{ marginTop: spacing.md }}
          />

          {candidateStatus && (
            <View style={styles.statusResultCard}>
              <Text style={styles.candName}>{candidateStatus.full_name}</Text>
              <Text style={styles.candRef}>
                Ref: {candidateStatus.reference_code || candidateStatus.id} • Role: {candidateStatus.target_role || 'Staff'}
              </Text>
              <View style={styles.stagePill}>
                <Text style={styles.stagePillText}>
                  STATUS: {(candidateStatus.status || candidateStatus.interview_status || 'APPLICATION_RECEIVED').toUpperCase()}
                </Text>
              </View>
            </View>
          )}
        </Card>
      )}
    </ScrollView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: spacing.md,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.xl,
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
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: 4,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
  },
  activeTabBtn: {
    backgroundColor: colors.teal,
  },
  tabBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMid,
  },
  activeTabBtnText: {
    color: '#fff',
    fontWeight: '700',
  },
  card: {
    padding: spacing.lg,
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  formTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 4,
  },
  formSubtitle: {
    fontSize: 12,
    color: colors.textMid,
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.teal,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  minQualNote: {
    fontSize: 11,
    fontWeight: '600',
    color: '#B45309',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 8,
    borderRadius: 8,
    marginBottom: spacing.xs,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
    marginTop: spacing.xs,
  },
  textInput: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 13,
    color: colors.text,
    marginBottom: 4,
  },
  otpRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  otpInput: {
    flex: 1,
  },
  otpBtn: {
    backgroundColor: colors.teal,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 76,
  },
  otpBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  otpCancelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: -4,
    marginBottom: 8,
    paddingVertical: 4,
  },
  otpCancelText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textLight,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  verifiedText: {
    color: '#059669',
    fontSize: 12,
    fontWeight: '700',
  },
  warnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#DC2626',
    marginTop: 2,
    marginBottom: 4,
  },
  ageBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#6EE7B7',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 4,
  },
  ageBadgeText: {
    color: '#059669',
    fontSize: 11,
    fontWeight: '700',
  },
  selectBox: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  selectText: {
    fontSize: 13,
    color: colors.text,
    flex: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    maxHeight: '60%',
    paddingVertical: spacing.sm,
  },
  modalOption: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalOptionText: {
    fontSize: 14,
    color: colors.text,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: spacing.xs,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 99,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
    padding: 0,
  },
  jobCard: {
    padding: spacing.md,
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  jobHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  jobRole: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  jobDept: {
    fontSize: 11,
    color: colors.textMid,
    marginTop: 2,
  },
  openingBadge: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  openingText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.teal,
  },
  jobMetaRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  jobMeta: {
    fontSize: 11,
    color: colors.textMid,
  },
  statusResultCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: 8,
    padding: spacing.md,
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  candName: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  candRef: {
    fontSize: 11,
    color: colors.textMid,
    marginTop: 2,
  },
  stagePill: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: spacing.sm,
  },
  stagePillText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.teal,
  },
});
