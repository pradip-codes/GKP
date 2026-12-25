// Company policies shown in the app. Keep them in line with the policy pages on the website
// (frontend/src/modules/home) and with what the product really does.

export type PolicyClause = string | { text: string; points: string[] };

export interface Policy {
  key: string;
  label: string;
  title: string;
  preamble: string;
  sections: { title: string; clauses: PolicyClause[] }[];
}

export const POLICY_UPDATED = '25 December 2026';

export const POLICY_CONTACT: { label: string; value: string; url?: string }[] = [
  { label: 'Company', value: 'GharKaPaisa Technologies' },
  { label: 'Address', value: 'Rajnandini Tower Dighi, Pune, Maharashtra 411015, India' },
  { label: 'Grievance email', value: 'grievance@gharkapaisa.in', url: 'mailto:grievance@gharkapaisa.in' },
  { label: 'Support email', value: 'support@gharkapaisa.in', url: 'mailto:support@gharkapaisa.in' },
  { label: 'Helpline', value: '+91 9270319438', url: 'tel:+919270319438' },
];

export const POLICIES: Policy[] = [
  {
    key: 'privacy',
    label: 'Privacy Policy',
    title: 'Privacy and Personal Data Protection Policy',
    preamble:
      'This Policy explains how GharKaPaisa Technologies ("GharKaPaisa", "we", "us") collects, uses, stores, shares and protects personal data on its website, mobile application and partner, employee and customer portals (together, the "Platform"). It is framed with reference to the Digital Personal Data Protection Act, 2023 ("DPDP Act"), the Information Technology Act, 2000 and the rules made under them.',
    sections: [
      {
        title: 'Definitions',
        clauses: [
          '"Personal data" means any data about an individual who can be identified by or in relation to that data.',
          '"Data Principal" means the individual to whom the personal data relates, that is, you.',
          '"Data Fiduciary" means the person who decides the purpose and means of processing personal data. GharKaPaisa acts as a Data Fiduciary for data processed through the Platform.',
          '"Lender" means a bank or Non-Banking Financial Company (NBFC) to which an application is sent at your request.',
        ],
      },
      {
        title: 'Personal Data We Collect',
        clauses: [
          { text: 'Identity and contact data:', points: ['name, father\'s or spouse\'s name, gender, date of birth and marital status;', 'mobile number and email address;', 'current and permanent address with PIN code.'] },
          { text: 'KYC and financial data:', points: ['Permanent Account Number (PAN);', 'Aadhaar details, and passport, voter identity card or driving licence where you provide them;', 'bank account number, account holder name and IFSC;', 'salary slips, bank statements, Form 16 and income tax returns where a product requires them;', 'credit information reports, obtained with your consent.'] },
          { text: 'Employment data:', points: ['employment type, employer name and office address;', 'work email address, experience, and monthly income or annual turnover.'] },
          { text: 'Device data:', points: ['IP address, device and operating system details;', 'session times and approximate location, used to prevent fraud.'] },
          'Data of our own employees: in addition to the above, we process the employee\'s photograph, face data and location when the employee starts or ends work, in order to record attendance.',
        ],
      },
      {
        title: 'Purposes of Processing',
        clauses: [
          { text: 'We process personal data only for the following purposes:', points: ['to create and secure your account;', 'to verify your identity and eligibility;', 'to send your application to the Lender you select and to report its status;', 'to calculate and pay partner commission and incentives;', 'to manage employment, attendance and payroll of our employees;', 'to prevent fraud and to comply with law.'] },
          'We do not use personal data for a new purpose that is not connected with the above without giving you notice and, where required, taking your consent.',
        ],
      },
      {
        title: 'Consent and One-Time Passwords (OTP)',
        clauses: [
          'Where processing is based on consent, we ask for it at the time the data is collected. You may withdraw consent at any time by writing to the Grievance Officer. Withdrawal does not affect processing already carried out.',
          'OTPs are used to confirm logins, ownership of contact details, consent for applications and withdrawal requests. An OTP is valid for a maximum of 10 minutes.',
          'GharKaPaisa, its employees and its partners will never ask you to disclose an OTP by phone call, chat or email.',
        ],
      },
      {
        title: 'Calls, Messages and Email',
        clauses: [
          'We use your mobile number and email address to send OTPs, application updates, verification appointments, statements and security alerts.',
          'By submitting your mobile number you agree to be contacted about your application by GharKaPaisa and the Lender concerned, to the extent permitted by the regulations of the Telecom Regulatory Authority of India.',
          'You may stop promotional messages at any time by writing to support@gharkapaisa.in. Messages needed to operate your account will continue while the account is active.',
        ],
      },
      {
        title: 'PAN, Aadhaar and Credit Information',
        clauses: [
          'PAN is used to verify identity, to assess eligibility with Lenders and to report tax deducted at source.',
          'Aadhaar details are used only for identity verification and are handled in accordance with the applicable directions of the Unique Identification Authority of India (UIDAI).',
          'Credit information is requested from credit information companies only with your consent and is used only to assess eligibility for the product you requested.',
        ],
      },
      {
        title: 'Payment Data',
        clauses: [
          'Payments are processed by authorised payment aggregators. We do not store card CVV, ATM PIN or net banking passwords.',
          'Partner bank account details are verified before payout and are used only for settlement and statutory records.',
        ],
      },
      {
        title: 'Sharing of Personal Data',
        clauses: [
          { text: 'We share personal data only as far as necessary with:', points: ['the Lender or other financial institution to which you apply;', 'credit information companies, with your consent;', 'service providers for hosting, messaging, verification and payments, who act on our behalf;', 'courts, regulators and government authorities, where the law requires it.'] },
          'We do not sell or rent personal data to telemarketers or advertisers.',
        ],
      },
      {
        title: 'Security and Retention',
        clauses: [
          'We protect personal data with encryption in transit, controlled storage, and access limited by role.',
          'KYC records, application files and transaction records are kept for 5 to 8 years from the date of the transaction or the end of the relationship, or for any longer period that the law requires. After that, the data is deleted securely.',
          'If a personal data breach occurs, we will inform the Data Protection Board of India and the affected persons as required by the DPDP Act.',
        ],
      },
      {
        title: 'Your Rights',
        clauses: [
          { text: 'As a Data Principal you have the right:', points: ['to obtain a summary of your personal data and how it is processed;', 'to have inaccurate or incomplete data corrected or updated;', 'to have data erased when it is no longer needed, unless the law requires us to keep it;', 'to have your grievance addressed;', 'to nominate another person to exercise these rights in the event of your death or incapacity.'] },
          'Requests may be sent to the Grievance Officer. We acknowledge requests within 24 to 48 hours and resolve them within 15 business days.',
          'If you are not satisfied with our response, you may complain to the Data Protection Board of India.',
        ],
      },
      {
        title: 'Children and Changes to this Policy',
        clauses: [
          'The Platform is meant for persons aged 18 years or above. We do not knowingly collect personal data of children.',
          'We may revise this Policy. The revised Policy takes effect when it is published on the Platform with a new date.',
        ],
      },
    ],
  },
  {
    key: 'terms',
    label: 'Terms & Conditions',
    title: 'Terms and Conditions of Use',
    preamble:
      'These Terms and Conditions are an electronic record under the Information Technology Act, 2000 and form a binding agreement between you and GharKaPaisa Technologies ("GharKaPaisa", "we", "us") for the use of its website, mobile application and portals (the "Platform"). If you do not agree to them, please do not use the Platform.',
    sections: [
      {
        title: 'Nature of the Platform',
        clauses: [
          'GharKaPaisa is a technology platform and Direct Selling Agent (DSA) that connects customers with banks and NBFCs for credit cards, loans and related financial products.',
          'GharKaPaisa is not a bank or an NBFC. It does not itself grant loans or issue credit cards.',
          'Approval, credit limit, loan amount, interest rate and charges are decided only by the bank or NBFC concerned.',
        ],
      },
      {
        title: 'Eligibility and Registration',
        clauses: [
          { text: 'By registering, you confirm that:', points: ['you are at least 18 years old and competent to contract under the Indian Contract Act, 1872;', 'you are an Indian citizen or a tax resident of India;', 'all details and documents given by you are your own, true and up to date.'] },
          'You are responsible for keeping your login details confidential and must inform us at once of any unauthorised use.',
          'A partner account may be used fully only after it has been verified and activated by GharKaPaisa.',
        ],
      },
      {
        title: 'Electronic Consent',
        clauses: [
          { text: 'Entering an OTP sent to your registered mobile number or email records your consent:', points: ['to submit the application to the selected bank or NBFC;', 'to verify your identity and obtain your credit information report;', 'to confirm that the information submitted is true.'] },
          'Do not share an OTP with anyone. You are responsible for actions taken with an OTP that you have shared.',
        ],
      },
      {
        title: 'KYC and Credit Checks',
        clauses: [
          'A valid PAN is required to process applications and to pay partner commission.',
          'You authorise GharKaPaisa, its verification partners and the bank or NBFC concerned to verify your details and to obtain your credit information report for your application.',
          'Several credit enquiries made with different lenders in a short period may affect your credit score.',
        ],
      },
      {
        title: 'Fees and Payments',
        clauses: [
          'We do not charge retail customers for browsing, comparing or submitting standard credit card and loan applications.',
          'If an optional service is chargeable, its price and applicable GST are shown before you pay.',
          'Processing fees, stamp duty and card charges of a bank or NBFC are collected by that institution under its own terms.',
        ],
      },
      {
        title: 'Prohibited Conduct',
        clauses: [
          { text: 'You must not:', points: ['submit forged, altered or misleading documents or information;', 'impersonate any person or apply for a product without that person\'s written authority;', 'use bots, scrapers or scripts to collect data from the Platform;', 'attempt to bypass login, OTP or other security controls;', 'abuse or threaten our staff, partners or bank officials;', 'copy, resell or reverse engineer any part of the Platform.'] },
          'We may suspend or close an account that breaches these Terms and may report unlawful conduct to the authorities.',
        ],
      },
      {
        title: 'Limitation of Liability',
        clauses: [
          'The Platform is provided on an "as is" and "as available" basis, to the extent permitted by law.',
          'We are not liable for a decision, delay or system failure of a bank, NBFC, telecom operator or other third party, or for indirect or consequential loss.',
          'Our total liability for a proven claim is limited to the fees paid by you to GharKaPaisa in the three months before the claim. Nothing in these Terms excludes liability that cannot be excluded by law.',
        ],
      },
      {
        title: 'Governing Law and Disputes',
        clauses: [
          'These Terms are governed by the laws of India.',
          'The parties will first try to settle a dispute through good-faith discussion. If it is not settled, it will be referred to arbitration under the Arbitration and Conciliation Act, 1996 before a sole arbitrator appointed by GharKaPaisa. The seat is Pune, Maharashtra, and the language is English.',
          'Subject to arbitration, the courts at Pune, Maharashtra have exclusive jurisdiction. This does not affect any right you have before a consumer authority.',
        ],
      },
    ],
  },
  {
    key: 'refund',
    label: 'Refund & Cancellation',
    title: 'Cancellation and Refund Policy',
    preamble:
      'This Policy states when an application submitted through GharKaPaisa may be cancelled and when an amount paid directly to GharKaPaisa will be refunded.',
    sections: [
      {
        title: 'Scope',
        clauses: [
          'Standard credit card and loan applications are free of charge for retail customers. This Policy therefore applies mainly to optional paid services.',
          'Fees charged by a bank or NBFC are governed by the terms of that institution.',
        ],
      },
      {
        title: 'Cancellation of an Application',
        clauses: [
          'Before the application is sent to the bank or NBFC, you may cancel it by contacting support with your application number.',
          'After it is sent, we will record your request, but final cancellation depends on the process of that bank or NBFC.',
          'If you do not wish to continue with a sanctioned product, you may choose not to complete the Video KYC or physical verification of the bank.',
        ],
      },
      {
        title: 'When a Refund is Given',
        clauses: [
          { text: 'A refund is given where:', points: ['you were charged more than once for the same transaction;', 'the paid service was not delivered because of a failure on our side;', 'money was deducted but the transaction failed and no order was created.'] },
        ],
      },
      {
        title: 'When a Refund is Not Given',
        clauses: [
          { text: 'A refund is not given where:', points: ['the bank or NBFC rejects the application;', 'the sanctioned amount or credit limit is lower than requested;', 'you did not submit the required documents or complete verification;', 'you withdraw after the bank has completed its credit checks.'] },
        ],
      },
      {
        title: 'Time and Mode of Refund',
        clauses: [
          'An approved refund is initiated within 24 to 48 hours of verification and is normally credited within 5 to 7 business days, depending on the bank or payment network.',
          'An amount deducted for a failed transaction is normally reversed within 3 to 7 banking days.',
          'Refunds are made only to the original payment source. Cash refunds are not given.',
          'Payment gateway charges may not be refundable unless the refund is caused by our error.',
        ],
      },
      {
        title: 'How to Claim',
        clauses: [
          { text: 'Write to support@gharkapaisa.in with:', points: ['your full name and registered mobile number;', 'the application number or transaction reference;', 'the date of payment and a short description of the issue.'] },
        ],
      },
    ],
  },
  {
    key: 'shipping',
    label: 'Shipping & Delivery',
    title: 'Shipping and Delivery Policy',
    preamble:
      'GharKaPaisa provides digital services and helps customers apply for financial products. It does not normally sell or ship physical goods.',
    sections: [
      {
        title: 'Delivery of Our Services',
        clauses: [
          { text: 'Our services are delivered digitally through:', points: ['the website and mobile application;', 'online application forms and links;', 'SMS and email;', 'online application tracking.'] },
        ],
      },
      {
        title: 'Delivery of Financial Products',
        clauses: [
          'Credit cards, loans, insurance and other products are provided by the bank, NBFC or insurer concerned.',
          'A physical credit card, where applicable, is delivered by the issuing bank under its own process. We do not control that timeline.',
        ],
      },
      {
        title: 'Processing Time',
        clauses: [
          { text: 'Processing time depends on:', points: ['the product and its provider;', 'your eligibility and documents;', 'completion of KYC or Video KYC;', 'any further information requested by the provider.'] },
        ],
      },
      {
        title: 'Physical Applications',
        clauses: ['For applications made through the physical process, documents may be collected or moved by authorised personnel, partners or courier services.'],
      },
      {
        title: 'Delays',
        clauses: ['We are not responsible for delays caused by banks, NBFCs, courier companies, government verification systems, KYC providers, network failures or other external service providers.'],
      },
    ],
  },
  {
    key: 'incentive',
    label: 'Incentive & Commission',
    title: 'Partner Incentive and Commission Policy',
    preamble:
      'This Policy governs commission and incentives payable to registered partners, Direct Selling Agents and other persons who are eligible to earn through the Platform.',
    sections: [
      {
        title: 'When Commission is Earned',
        clauses: [
          'Commission is earned only when a loan is disbursed, or a credit card is issued and activated, and this is confirmed in the official report of the bank or NBFC.',
          'Creating a lead, submitting an application or uploading documents does not by itself give a right to commission.',
        ],
      },
      {
        title: 'Rates',
        clauses: ['Rates, slabs and bonuses depend on the product and on our agreements with banks and NBFCs. They may be revised from time to time.'],
      },
      {
        title: 'Tax Deduction',
        clauses: [
          'Tax is deducted at source at the rate prescribed under the income-tax law in force. A higher rate may apply if a valid PAN is not provided.',
          'Tax deduction certificates are issued as required by law.',
        ],
      },
      {
        title: 'Reversal of Commission',
        clauses: [
          { text: 'We may withhold, reverse or adjust commission against the wallet balance or future payments where:', points: ['documents were forged or identity was misused;', 'the loan was closed or the card was cancelled within the period set by the bank, usually 30 to 90 days;', 'the bank reports fraud, early default, dispute or rejection after audit.'] },
          'Fraud may also lead to closure of the account and legal action.',
        ],
      },
    ],
  },
  {
    key: 'withdrawal',
    label: 'Wallet & Withdrawal',
    title: 'Wallet and Withdrawal Policy',
    preamble: 'This Policy governs withdrawal of approved earnings from a wallet on the Platform.',
    sections: [
      {
        title: 'Bank Account',
        clauses: [
          'Withdrawals are paid only to a verified savings or current account with a bank in India.',
          'The name of the account holder must match the name on the verified PAN. Withdrawals to the account of another person are not allowed.',
        ],
      },
      {
        title: 'Minimum Amount and Time',
        clauses: [
          'The minimum withdrawal is ₹500 (Rupees Five Hundred only).',
          'Requests are normally processed within 2 to 5 business days, excluding weekends and bank holidays, through NEFT, IMPS, RTGS or UPI.',
        ],
      },
      {
        title: 'Hold on Withdrawals',
        clauses: [
          { text: 'A withdrawal may be placed on hold until review is complete where:', points: ['KYC is pending or details do not match;', 'duplicate or unusual applications are found;', 'commission is under dispute or audit.'] },
        ],
      },
    ],
  },
  {
    key: 'grievance',
    label: 'Grievance Redressal',
    title: 'Grievance Redressal Policy',
    preamble:
      'This Policy explains how to raise a complaint about the services of GharKaPaisa or about the handling of your personal data.',
    sections: [
      {
        title: 'How to Raise a Complaint',
        clauses: [
          'Complaints may be sent to the Grievance Officer by email or made through the helpline. The details are given below.',
          { text: 'Please include:', points: ['your full name and registered mobile number;', 'the application number or transaction reference, if any;', 'a short description of the complaint, with any supporting documents.'] },
        ],
      },
      {
        title: 'Time for Resolution',
        clauses: ['Complaints are acknowledged within 24 to 48 working hours and resolved within 15 working days.'],
      },
      {
        title: 'Further Remedies',
        clauses: [
          'A complaint about a decision, charge or service of a bank or NBFC should be made to that institution. If it is not resolved, you may use the ombudsman scheme of the Reserve Bank of India, where it applies.',
          'A complaint about personal data that is not resolved by us may be made to the Data Protection Board of India.',
        ],
      },
    ],
  },
];
