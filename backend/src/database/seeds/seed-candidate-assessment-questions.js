
const path = require('path');
require('dotenv').config({
  path: path.resolve(__dirname, '../../../.env')
});
const candidateHrQuestions = require('./candidate-hr-questions');
const { getClient } = require('../../config/database');

const QUESTIONS = [
  {
    role_category: 'BANKING',
    topic: 'Credit Card Basics',
    question_text: 'What does APR stand for?',
    options: { A: 'Annual Percentage Rate', B: 'Average Payment Ratio', C: 'Annual Payment Record', D: 'Account Processing Rate' },
    correct_option: 'A',
    explanation: 'APR represents the annualized cost of borrowing.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Basics',
    question_text: 'What is a credit card?',
    options: { A: 'A prepaid shopping voucher', B: 'A payment card that provides a revolving line of credit', C: 'A savings account', D: 'A debit-only payment instrument' },
    correct_option: 'B',
    explanation: 'A credit card lets an approved customer borrow up to a sanctioned limit for purchases.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Basics',
    question_text: 'What does CVV commonly stand for?',
    options: { A: 'Card Verification Value', B: 'Customer Validation Voucher', C: 'Credit Value Verification', D: 'Card Vendor Variable' },
    correct_option: 'A',
    explanation: 'CVV is a card security code used in card-not-present transactions.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Basics',
    question_text: 'What is a credit limit?',
    options: { A: 'The minimum amount payable every month', B: 'The maximum credit amount approved for a card account', C: 'The annual fee', D: 'The cash balance in a savings account' },
    correct_option: 'B',
    explanation: 'The credit limit is the maximum outstanding credit permitted on the card account.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Billing',
    question_text: 'What is the statement due date?',
    options: { A: 'The date the card is manufactured', B: 'The deadline for paying the statement amount', C: 'The date the credit limit resets permanently', D: 'The date of KYC registration' },
    correct_option: 'B',
    explanation: 'The due date is the payment deadline shown on the card statement.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Billing',
    question_text: 'Does paying only the minimum amount due necessarily prevent interest from being charged on the remaining balance?',
    options: { A: 'Yes, always', B: 'No, interest may be charged on the unpaid balance', C: 'Yes, for every transaction', D: 'Only for cash withdrawals' },
    correct_option: 'B',
    explanation: 'Paying only the minimum due can avoid certain late-payment consequences, but interest may continue on the unpaid balance.',
    difficulty: 'MEDIUM'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Billing',
    question_text: 'What is the minimum amount due?',
    options: { A: 'The entire credit limit', B: 'The minimum payment required by the issuer by the due date', C: 'The annual membership fee only', D: 'The amount of the last purchase' },
    correct_option: 'B',
    explanation: 'The minimum amount due is the minimum payment specified in the monthly statement.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Billing',
    question_text: 'What is a revolving credit balance?',
    options: { A: 'An unpaid balance carried forward on a credit account', B: 'A balance in a fixed deposit', C: 'A refunded transaction', D: 'A closed card account' },
    correct_option: 'A',
    explanation: 'A revolving balance is credit used but not fully repaid by the payment deadline.',
    difficulty: 'MEDIUM'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Fees',
    question_text: 'What is an annual fee on a credit card?',
    options: { A: 'A fee charged for maintaining the card account each year', B: 'A fee charged on every ATM balance enquiry', C: 'A tax on salary', D: 'A fee paid to the merchant for every purchase' },
    correct_option: 'A',
    explanation: 'An annual fee is a recurring card membership charge, subject to the product terms.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Fees',
    question_text: 'What is a late payment fee?',
    options: { A: 'A reward for early payment', B: 'A charge that may apply when the required payment is not made by the due date', C: 'A fee for increasing a savings balance', D: 'A merchant discount' },
    correct_option: 'B',
    explanation: 'Issuers may levy a late payment fee according to applicable rules and card terms.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Features',
    question_text: 'What is an add-on credit card?',
    options: { A: 'A supplementary card issued to an eligible family member under a primary card account', B: 'A second bank account', C: 'A prepaid travel card', D: 'A replacement for a PAN card' },
    correct_option: 'A',
    explanation: 'An add-on card is linked to a primary cardholder account and is subject to issuer terms.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Features',
    question_text: 'What is a secured credit card?',
    options: { A: 'A card backed by a security deposit or fixed deposit', B: 'A card with unlimited credit', C: 'A card that never requires KYC', D: 'A card used only at ATMs' },
    correct_option: 'A',
    explanation: 'A secured card is generally backed by collateral such as a fixed deposit.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Features',
    question_text: 'What is a reward point programme?',
    options: { A: 'A programme that awards points for eligible transactions under card terms', B: 'A mandatory tax collection scheme', C: 'A credit bureau report', D: 'A bank loan recovery process' },
    correct_option: 'A',
    explanation: 'Reward points are benefits earned on eligible spending according to programme rules.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Security',
    question_text: 'What is card tokenization?',
    options: { A: 'Replacing actual card details with a unique substitute token', B: 'Printing the cardholder name in bold', C: 'Increasing a card limit', D: 'Converting reward points into cash automatically' },
    correct_option: 'A',
    explanation: 'Tokenization reduces exposure of actual card details during supported transactions.',
    difficulty: 'MEDIUM'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Security',
    question_text: 'What should a customer do after noticing an unauthorized card transaction?',
    options: { A: 'Ignore it', B: 'Report it immediately to the card issuer through official channels', C: 'Share the OTP with the caller', D: 'Post the card number publicly' },
    correct_option: 'B',
    explanation: 'Prompt reporting through official channels helps the issuer investigate and take protective action.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Card Security',
    question_text: 'Should a customer share a card OTP with a telecaller claiming to verify a credit card application?',
    options: { A: 'Yes, if the caller knows the name', B: 'Yes, if the caller promises approval', C: 'No, OTPs must not be shared with callers', D: 'Only share it over messaging apps' },
    correct_option: 'C',
    explanation: 'Customers should never disclose OTPs or other authentication credentials to callers.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Scores',
    question_text: 'What does CIBIL stand for?',
    options: { A: 'Credit Information Bureau (India) Limited', B: 'Central Indian Bank Insurance League', C: 'Credit Interest Balance Information Ledger', D: 'Customer Identity Banking Index List' },
    correct_option: 'A',
    explanation: 'CIBIL is the former name of TransUnion CIBIL, a credit information company in India.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Scores',
    question_text: 'What does a credit score generally help a lender assess?',
    options: { A: "A borrower's credit history and creditworthiness", B: "A person's educational qualification", C: "A person's blood group", D: "A merchant's product inventory" },
    correct_option: 'A',
    explanation: 'Credit scores summarize information from credit history and can support lending decisions.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Credit Scores',
    question_text: 'Which behaviour can help maintain a healthy credit history?',
    options: { A: 'Frequently missing payment due dates', B: 'Paying credit obligations on time', C: 'Applying for every available loan at once', D: 'Ignoring credit statements' },
    correct_option: 'B',
    explanation: 'Timely repayment is an important factor in maintaining a positive credit history.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'KYC and Eligibility',
    question_text: 'What does KYC stand for?',
    options: { A: 'Know Your Customer', B: 'Keep Your Cash', C: 'Know Your Credit', D: 'Key Yield Calculation' },
    correct_option: 'A',
    explanation: 'KYC is the customer identity verification process used by regulated entities.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'KYC and Eligibility',
    question_text: 'Which document is commonly used as proof of identity in India?',
    options: { A: 'PAN card', B: 'Shopping receipt', C: 'Movie ticket', D: 'Restaurant menu' },
    correct_option: 'A',
    explanation: 'PAN is commonly used as an identity document in financial processes, subject to applicable KYC requirements.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'KYC and Eligibility',
    question_text: 'What is the main purpose of KYC?',
    options: { A: "To verify customer identity and help prevent financial misuse", B: 'To guarantee loan approval', C: "To increase the customer's salary", D: "To provide free insurance automatically" },
    correct_option: 'A',
    explanation: 'KYC supports identity verification and helps regulated entities manage financial crime risks.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'KYC and Eligibility',
    question_text: 'Does submitting a credit card application guarantee approval?',
    options: { A: 'Yes, always', B: 'No, the issuer evaluates eligibility and its approval criteria', C: 'Yes, if the applicant has a mobile phone', D: 'Only if the application is submitted online' },
    correct_option: 'B',
    explanation: 'The card issuer makes the final decision after reviewing eligibility and verification.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Banking Abbreviations',
    question_text: 'What does RBI stand for?',
    options: { A: 'Reserve Bank of India', B: 'Rural Banking Institute', C: 'Regional Bank of Investment', D: 'Revenue Bureau of India' },
    correct_option: 'A',
    explanation: "RBI is India's central bank.",
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Banking Abbreviations',
    question_text: 'What does UPI stand for?',
    options: { A: 'Unified Payments Interface', B: 'Universal Payment Insurance', C: 'United Personal Investment', D: 'Unique Processing Information' },
    correct_option: 'A',
    explanation: 'UPI is an instant payment system developed by NPCI.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Banking Abbreviations',
    question_text: 'What does NPCI stand for?',
    options: { A: 'National Payments Corporation of India', B: 'National Private Credit Institution', C: 'New Payment Council of India', D: 'National Processing Centre for Investments' },
    correct_option: 'A',
    explanation: 'NPCI operates and develops retail payment and settlement systems in India.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Banking Abbreviations',
    question_text: 'What does CASA commonly stand for in banking?',
    options: { A: 'Current Account Savings Account', B: 'Credit Approval Security Arrangement', C: 'Cash Account Settlement Application', D: 'Customer Account Service Authority' },
    correct_option: 'A',
    explanation: 'CASA refers to deposits held in current and savings accounts.',
    difficulty: 'MEDIUM'
  },
  {
    role_category: 'BANKING',
    topic: 'Banking Abbreviations',
    question_text: 'What does EMI stand for?',
    options: { A: 'Equated Monthly Instalment', B: 'Electronic Money Index', C: 'Estimated Monthly Interest', D: 'Equal Market Investment' },
    correct_option: 'A',
    explanation: 'EMI is the fixed periodic instalment used to repay a loan or eligible financed purchase.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Payment Systems',
    question_text: 'Which organization operates the UPI platform in India?',
    options: { A: 'NPCI', B: 'SEBI', C: 'IRDAI', D: 'NABARD' },
    correct_option: 'A',
    explanation: 'UPI is operated by the National Payments Corporation of India.',
    difficulty: 'MEDIUM'
  },
  {
    role_category: 'BANKING',
    topic: 'Payment Systems',
    question_text: 'What is a POS terminal used for?',
    options: { A: "Accepting electronic payments at a merchant location", B: "Printing a customer's passport", C: 'Calculating income tax', D: 'Opening a fixed deposit automatically' },
    correct_option: 'A',
    explanation: 'A Point of Sale terminal enables merchants to accept card and other supported electronic payments.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Payment Systems',
    question_text: 'What does NFC stand for in contactless payments?',
    options: { A: 'Near Field Communication', B: 'National Finance Code', C: 'Network Fund Clearance', D: 'New Financial Channel' },
    correct_option: 'A',
    explanation: 'NFC enables short-range wireless communication between compatible devices.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Payment Systems',
    question_text: 'Who is generally called the card issuer?',
    options: { A: 'The bank or financial institution that issues the card to the customer', B: 'The shop where the card is used', C: 'The courier delivering the card', D: 'The customer using the card' },
    correct_option: 'A',
    explanation: 'The issuer provides the payment card and manages the cardholder account.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Payment Systems',
    question_text: 'Who is the merchant in a card transaction?',
    options: { A: 'The business accepting payment for goods or services', B: 'The credit bureau', C: "The cardholder's employer", D: 'The central bank' },
    correct_option: 'A',
    explanation: 'A merchant is the seller or service provider accepting payment.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Banking Products',
    question_text: 'What is a fixed deposit?',
    options: { A: 'A deposit kept with a bank for a chosen tenure at an agreed interest rate', B: 'A credit card transaction', C: 'A daily cash withdrawal limit', D: 'An unsecured personal loan' },
    correct_option: 'A',
    explanation: 'A fixed deposit holds money for a specified period under agreed terms.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Banking Products',
    question_text: 'What is a savings account primarily designed for?',
    options: { A: 'Holding personal deposits and enabling routine banking transactions', B: 'Providing unlimited business credit', C: 'Replacing a credit bureau', D: 'Issuing insurance claims' },
    correct_option: 'A',
    explanation: 'Savings accounts allow customers to deposit money and access routine banking services.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Banking Products',
    question_text: 'What is a personal loan generally classified as?',
    options: { A: 'An unsecured loan', B: 'A secured loan against land in every case', C: 'A savings product', D: 'A payment network' },
    correct_option: 'A',
    explanation: 'A personal loan is generally unsecured, though product terms vary by lender.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Marketing and Customer Handling',
    question_text: 'What should a telecaller do before recommending a credit card?',
    options: { A: "Understand the customer's needs and explain relevant product features and charges", B: 'Promise approval without checking eligibility', C: 'Hide annual fees', D: 'Ask the customer to share an OTP' },
    correct_option: 'A',
    explanation: 'Responsible selling starts with understanding customer needs and providing clear, accurate information.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Marketing and Customer Handling',
    question_text: 'A customer asks whether a credit card has an annual fee. What should the telecaller do?',
    options: { A: 'Clearly disclose the applicable fee and waiver conditions', B: 'Avoid answering', C: 'Say every card is free', D: 'Change the topic to rewards' },
    correct_option: 'A',
    explanation: 'Fees and waiver conditions should be communicated accurately before the customer applies.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Marketing and Customer Handling',
    question_text: 'A customer is not eligible for a particular card. What is the correct response?',
    options: { A: 'Falsely promise approval', B: 'Explain that approval depends on issuer criteria and discuss suitable alternatives if available', C: 'Submit an application using false income details', D: "Ask the customer to share another person's documents" },
    correct_option: 'B',
    explanation: 'Sales staff must not misrepresent eligibility or submit false information.',
    difficulty: 'MEDIUM'
  },
  {
    role_category: 'BANKING',
    topic: 'Marketing and Customer Handling',
    question_text: 'Which is an example of mis-selling a financial product?',
    options: { A: 'Explaining all important fees', B: 'Recommending a product without understanding customer needs and hiding material charges', C: 'Explaining eligibility criteria', D: 'Providing official product terms' },
    correct_option: 'B',
    explanation: 'Mis-selling includes misleading customers or withholding material product information.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Marketing and Customer Handling',
    question_text: 'What is the best way to handle a customer who does not want a credit card?',
    options: { A: 'Continue calling repeatedly', B: "Respect the customer's decision and follow applicable contact preferences", C: 'Threaten the customer', D: 'Submit an application without consent' },
    correct_option: 'B',
    explanation: 'Customer consent and contact preferences must be respected.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Marketing and Customer Handling',
    question_text: "Which information should never be requested by a telecaller as a means of verifying a customer's card security?",
    options: { A: 'General product preference', B: 'OTP or card PIN', C: 'Preferred communication language', D: 'Whether the customer wants product information' },
    correct_option: 'B',
    explanation: 'Customers should never be asked to disclose OTPs or card PINs to callers.',
    difficulty: 'EASY'
  },
  {
    role_category: 'BANKING',
    topic: 'Marketing and Customer Handling',
    question_text: 'A customer asks whether rewards are available on every transaction. What should the telecaller explain?',
    options: { A: 'All transactions always earn identical rewards', B: "Reward eligibility and rates depend on the card's terms and exclusions", C: 'Rewards are guaranteed to be unlimited', D: 'Rewards are unrelated to card terms' },
    correct_option: 'B',
    explanation: 'Reward programmes have specific eligible categories, rates, limits and exclusions.',
    difficulty: 'MEDIUM'
  },

{
    role_category: "BANKING",
    topic: "Credit Card Interest",
    question_text: "When is credit card interest generally charged on outstanding purchases?",
    options: { A: "When the statement balance is not paid in full by the due date", B: "Whenever the card is swiped", C: "Only when rewards are redeemed", D: "Whenever the card is blocked" },
    correct_option: "A",
    explanation: "Interest may apply to unpaid balances according to the issuer's terms.",
    difficulty: "EASY"
},
  {
    role_category: "BANKING",
    topic: "Credit Card Interest",
    question_text: "What does finance charge mean on a credit card statement?",
    options: { A: "Interest or other applicable financing charges", B: "A reward bonus", C: "A cash deposit", D: "A credit limit increase" },
    correct_option: "A",
    explanation: "Finance charges are costs associated with carrying or using credit.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Interest",
    question_text: "A customer has an outstanding balance of Rs. 10,000. What happens if the customer pays only Rs. 2,000?",
    options: { A: "The remaining balance may attract interest", B: "The entire balance is automatically cancelled", C: "The credit card becomes permanently free", D: "The bank must increase the credit limit" },
    correct_option: "A",
    explanation: "The unpaid balance may continue to attract interest and applicable charges.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Interest",
    question_text: "Which information helps a customer understand the cost of borrowing on a credit card?",
    options: { A: "Applicable interest rate and charges", B: "Card colour only", C: "Merchant location only", D: "Customer's favourite shopping category" },
    correct_option: "A",
    explanation: "Interest rates and charges help customers understand the cost of credit.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Interest",
    question_text: "What is the main risk of repeatedly paying only the minimum amount due?",
    options: { A: "Outstanding debt can take longer to repay and cost more", B: "The entire debt disappears", C: "The card automatically becomes secured", D: "The customer earns guaranteed extra rewards" },
    correct_option: "A",
    explanation: "Minimum-only payments can prolong repayment and increase interest costs.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Calculations",
    question_text: "A card has a credit limit of Rs. 80,000 and an outstanding balance of Rs. 20,000. What is the available credit before other pending transactions?",
    options: { A: "Rs. 20,000", B: "Rs. 40,000", C: "Rs. 60,000", D: "Rs. 80,000" },
    correct_option: "C",
    explanation: "Available credit is the credit limit minus the outstanding amount.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Calculations",
    question_text: "A customer uses Rs. 15,000 from a Rs. 50,000 credit limit. What is the credit utilization ratio?",
    options: { A: "15%", B: "20%", C: "30%", D: "50%" },
    correct_option: "C",
    explanation: "Utilization is 15,000 divided by 50,000 multiplied by 100, which equals 30%.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Calculations",
    question_text: "A customer spends Rs. 12,500 and later receives a refund of Rs. 2,500. What is the net purchase amount after the refund?",
    options: { A: "Rs. 15,000", B: "Rs. 10,000", C: "Rs. 12,500", D: "Rs. 2,500" },
    correct_option: "B",
    explanation: "The net amount is Rs. 12,500 minus Rs. 2,500.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Calculations",
    question_text: "A customer has a credit limit of Rs. 1,00,000 and uses 40% of it. How much credit has been used?",
    options: { A: "Rs. 20,000", B: "Rs. 30,000", C: "Rs. 40,000", D: "Rs. 60,000" },
    correct_option: "C",
    explanation: "Forty percent of Rs. 1,00,000 is Rs. 40,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Calculations",
    question_text: "A purchase costs Rs. 24,000 and is divided into 6 equal principal instalments without considering interest or fees. What is each instalment?",
    options: { A: "Rs. 2,000", B: "Rs. 3,000", C: "Rs. 4,000", D: "Rs. 6,000" },
    correct_option: "C",
    explanation: "Rs. 24,000 divided by 6 equals Rs. 4,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Types",
    question_text: "Which type of credit card is generally designed for frequent air travellers?",
    options: { A: "Travel credit card", B: "Fuel-only debit card", C: "Basic savings passbook", D: "Cheque book" },
    correct_option: "A",
    explanation: "Travel cards may offer travel-related benefits subject to their terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Types",
    question_text: "Which credit card feature may benefit customers who frequently purchase fuel?",
    options: { A: "Fuel-related rewards or surcharge benefits", B: "Free property registration", C: "Guaranteed loan approval", D: "Unlimited cash withdrawals without charges" },
    correct_option: "A",
    explanation: "Some cards offer fuel-related benefits subject to eligibility and transaction conditions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Types",
    question_text: "What is a cashback credit card?",
    options: { A: "A card that returns a portion of eligible spending as cashback", B: "A card that provides unlimited borrowing", C: "A card that replaces a bank account", D: "A card that guarantees investment profits" },
    correct_option: "A",
    explanation: "Cashback cards provide a monetary benefit on eligible transactions under card terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Types",
    question_text: "What is a co-branded credit card?",
    options: { A: "A card issued through a partnership between a card issuer and another brand", B: "A card issued without an issuer", C: "A card that can only be used at ATMs", D: "A card without a credit limit" },
    correct_option: "A",
    explanation: "Co-branded cards combine an issuer's card services with partner-brand benefits.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Types",
    question_text: "What is a premium credit card commonly associated with?",
    options: { A: "Additional lifestyle or travel benefits subject to terms", B: "Guaranteed approval for every applicant", C: "No repayment obligation", D: "Unlimited free cash advances" },
    correct_option: "A",
    explanation: "Premium cards may offer enhanced benefits and may also have higher fees or eligibility requirements.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Application",
    question_text: "Who makes the final decision on a credit card application?",
    options: { A: "The card issuer after its assessment", B: "The telecaller", C: "The courier company", D: "The applicant's neighbour" },
    correct_option: "A",
    explanation: "The issuing bank or financial institution evaluates and decides the application.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Application",
    question_text: "Why might a card issuer request income information?",
    options: { A: "To assess repayment capacity and eligibility", B: "To determine the applicant's favourite colour", C: "To create a social media profile", D: "To guarantee a particular credit limit" },
    correct_option: "A",
    explanation: "Income information may be considered as part of the issuer's eligibility assessment.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Application",
    question_text: "What should an applicant do if their personal details are incorrect in an application?",
    options: { A: "Request correction through the official application process", B: "Ignore the error", C: "Submit another person's identity documents", D: "Share their OTP with the telecaller" },
    correct_option: "A",
    explanation: "Application details should be accurate and corrected through authorized channels.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Application",
    question_text: "What is the purpose of verifying an applicant's address?",
    options: { A: "To confirm address information as part of the verification process", B: "To calculate reward points", C: "To select the card colour", D: "To determine shopping preferences" },
    correct_option: "A",
    explanation: "Address verification can form part of customer due diligence and application checks.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Application",
    question_text: "Can a sales representative guarantee a specific credit limit before issuer approval?",
    options: { A: "Yes, in every case", B: "No, the issuer determines the approved limit", C: "Yes, if the applicant requests it", D: "Only during a phone call" },
    correct_option: "B",
    explanation: "The issuer determines the credit limit based on its assessment and policies.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "RBI and Banking Regulations",
    question_text: "What does a bank's customer grievance redressal process help with?",
    options: { A: "Recording and resolving customer complaints", B: "Guaranteeing investment returns", C: "Removing every loan obligation", D: "Increasing every customer's credit limit" },
    correct_option: "A",
    explanation: "Grievance redressal provides a formal route for customers to raise service complaints.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "RBI and Banking Regulations",
    question_text: "What should a customer do if an issue remains unresolved through the bank's complaint process?",
    options: { A: "Use the applicable RBI complaint escalation mechanism if eligible", B: "Share their PIN publicly", C: "Ignore all communication", D: "Send money to an unknown caller" },
    correct_option: "A",
    explanation: "Eligible unresolved complaints may be escalated through RBI's applicable complaint mechanism.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "RBI and Banking Regulations",
    question_text: "What is the purpose of customer consent in financial product applications?",
    options: { A: "To ensure the customer agrees to proceed with the application", B: "To allow staff to invent customer details", C: "To remove all issuer checks", D: "To guarantee product approval" },
    correct_option: "A",
    explanation: "Applications should be submitted only with informed customer consent.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "RBI and Banking Regulations",
    question_text: "Why should a financial sales representative provide accurate product information?",
    options: { A: "To support informed customer decisions and responsible selling", B: "To hide product conditions", C: "To avoid explaining fees", D: "To guarantee approval" },
    correct_option: "A",
    explanation: "Accurate disclosure helps customers understand product features, costs and conditions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Institutions",
    question_text: "What does PSU bank commonly mean in India?",
    options: { A: "Public Sector Undertaking bank", B: "Private Savings Utility bank", C: "Personal Security Unit bank", D: "Payment Service User bank" },
    correct_option: "A",
    explanation: "PSU banks are public sector banks in which the government has a significant ownership role.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Institutions",
    question_text: "What does NBFC stand for?",
    options: { A: "Non-Banking Financial Company", B: "National Bank Finance Corporation", C: "New Banking Fund Council", D: "National Branch Funding Centre" },
    correct_option: "A",
    explanation: "An NBFC is a financial company that provides specified financial services but is not a bank.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Institutions",
    question_text: "What is the main role of SEBI?",
    options: { A: "Regulating the securities market in India", B: "Issuing driving licences", C: "Managing UPI transactions directly", D: "Providing every customer with a credit card" },
    correct_option: "A",
    explanation: "SEBI regulates India's securities market and protects investors in that market.",
    difficulty: "EASY"
  },

  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is mobile banking?",
    options: { A: "Using a bank's mobile application or supported mobile channel for banking services", B: "Using a mobile phone only for photography", C: "A type of fixed deposit", D: "A physical cheque clearing method" },
    correct_option: "A",
    explanation: "Mobile banking provides access to supported banking services through mobile devices.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is a UPI PIN used for?",
    options: { A: "Authenticating certain UPI transactions", B: "Increasing a credit card limit", C: "Checking a credit score automatically", D: "Replacing a PAN number" },
    correct_option: "A",
    explanation: "A UPI PIN is used to authorize supported UPI transactions and must remain confidential.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "Should a customer enter a UPI PIN to receive money?",
    options: { A: "Yes, always", B: "No, receiving money does not normally require entering a UPI PIN", C: "Only when a caller requests it", D: "Only for salary payments" },
    correct_option: "B",
    explanation: "A UPI PIN is generally used to authorize payments, not to receive money.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What should a customer do before clicking a banking link received by SMS?",
    options: { A: "Verify the message and use official banking channels", B: "Click every link immediately", C: "Share their password with the sender", D: "Forward the message to strangers" },
    correct_option: "A",
    explanation: "Customers should verify links and avoid suspicious messages to reduce phishing risk.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Fraud Prevention",
    question_text: "A caller claims to be from a bank and asks for a card PIN. What should the customer do?",
    options: { A: "Share it after confirming the caller's name", B: "Refuse and contact the bank through official channels", C: "Send it through a messaging app", D: "Write it on a public website" },
    correct_option: "B",
    explanation: "A card PIN must remain confidential and should never be disclosed to callers.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Fraud Prevention",
    question_text: "What is identity theft in financial services?",
    options: { A: "Fraudulent use of another person's personal information", B: "A legitimate reward redemption", C: "A routine account statement", D: "A normal balance transfer" },
    correct_option: "A",
    explanation: "Identity theft involves using personal information without authorization, often to commit fraud.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Fraud Prevention",
    question_text: "What is social engineering fraud?",
    options: { A: "Manipulating people into revealing confidential information or taking unsafe actions", B: "A normal bank audit", C: "A fixed deposit renewal", D: "A legitimate interest calculation" },
    correct_option: "A",
    explanation: "Social engineering exploits trust or fear to obtain information or access.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Fraud Prevention",
    question_text: "What should a customer do after losing a credit card?",
    options: { A: "Report it promptly and request blocking through official issuer channels", B: "Wait several months", C: "Share the card number publicly", D: "Ignore all transactions" },
    correct_option: "A",
    explanation: "Prompt reporting helps the issuer block the card and reduce further unauthorized use.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Fraud Prevention",
    question_text: "Why should customers regularly review card statements?",
    options: { A: "To identify unfamiliar transactions and billing errors", B: "To automatically increase the credit limit", C: "To avoid all repayment obligations", D: "To receive guaranteed cashback" },
    correct_option: "A",
    explanation: "Statement reviews help customers identify suspicious or incorrect transactions promptly.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "A customer is angry about an unexpected card charge. What should the representative do first?",
    options: { A: "Listen carefully and understand the concern", B: "Argue with the customer", C: "Disconnect immediately", D: "Promise a refund without checking" },
    correct_option: "A",
    explanation: "Active listening helps identify the issue before explaining the next steps.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "A customer requests details about a card's charges. Which response is most appropriate?",
    options: { A: "Explain the applicable charges using official product information", B: "Guess the charges", C: "Say there are no charges without checking", D: "Avoid discussing fees" },
    correct_option: "A",
    explanation: "Representatives should use accurate and authorized product information.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "Why is it important to maintain customer confidentiality?",
    options: { A: "To protect personal and financial information", B: "To share customer data with friends", C: "To publish card details online", D: "To avoid recording consent" },
    correct_option: "A",
    explanation: "Customer confidentiality protects sensitive information from unauthorized disclosure.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Sales Ethics",
    question_text: "A customer asks whether a card is lifetime free. What should the telecaller do?",
    options: { A: "Confirm only after checking official terms and conditions", B: "Say yes to every customer", C: "Hide the annual fee", D: "Promise a refund without authorization" },
    correct_option: "A",
    explanation: "Lifetime-free claims must be accurate and supported by the official product terms.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Sales Ethics",
    question_text: "What is an ethical way to explain a credit card's benefits?",
    options: { A: "Explain benefits along with conditions, limits and exclusions", B: "Mention benefits but hide all conditions", C: "Guarantee savings for every customer", D: "Invent promotional offers" },
    correct_option: "A",
    explanation: "Balanced disclosure helps customers make informed decisions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Sales Ethics",
    question_text: "A customer declines an application after hearing the fees. What should the representative do?",
    options: { A: "Respect the decision", B: "Submit the application anyway", C: "Threaten the customer", D: "Use another person's consent" },
    correct_option: "A",
    explanation: "A customer must be free to decline a financial product.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Sales Ethics",
    question_text: "Which action is an example of unauthorized application submission?",
    options: { A: "Submitting an application without the customer's consent", B: "Explaining product features", C: "Answering a customer's question", D: "Sharing official eligibility requirements" },
    correct_option: "A",
    explanation: "An application must not be submitted without the customer's informed consent.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Sales Ethics",
    question_text: "Why should a telecaller avoid promising guaranteed credit card approval?",
    options: { A: "The final decision belongs to the issuer", B: "All applicants receive identical limits", C: "Telecallers control the credit bureau", D: "Approval does not require verification" },
    correct_option: "A",
    explanation: "Only the issuer can approve an application after its assessment.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is simple interest?",
    options: { A: "Interest calculated only on the original principal", B: "Interest calculated on all future interest", C: "A credit card annual fee", D: "A merchant discount rate" },
    correct_option: "A",
    explanation: "Simple interest is calculated on the original principal for the relevant period.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "A deposit of Rs. 10,000 earns simple interest at 5% per year for one year. What is the interest?",
    options: { A: "Rs. 100", B: "Rs. 250", C: "Rs. 500", D: "Rs. 1,000" },
    correct_option: "C",
    explanation: "Simple interest is Rs. 10,000 multiplied by 5% for one year, which equals Rs. 500.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is the main purpose of maintaining an emergency fund?",
    options: { A: "To cover unexpected expenses", B: "To increase credit card debt", C: "To guarantee investment profits", D: "To avoid all banking regulations" },
    correct_option: "A",
    explanation: "An emergency fund provides money for unexpected financial needs.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "What is a credit card statement?",
    options: { A: "A summary of transactions, payments, fees and outstanding amounts", B: "A salary certificate", C: "A fixed deposit receipt", D: "A loan approval letter" },
    correct_option: "A",
    explanation: "A statement summarizes account activity during a billing cycle.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "What does total amount due represent?",
    options: { A: "The total amount payable shown on the statement", B: "Only the annual fee", C: "The unused credit limit", D: "The customer's monthly salary" },
    correct_option: "A",
    explanation: "The total amount due is the statement balance payable under the issuer's terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "What is an unbilled transaction?",
    options: { A: "A transaction not yet included in a generated statement", B: "A transaction that is always fraudulent", C: "A cancelled bank account", D: "A payment made by cheque" },
    correct_option: "A",
    explanation: "Transactions made after a statement cut-off may appear in the next statement.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "What is a statement generation date?",
    options: { A: "The date on which the billing statement is created", B: "The date a card is manufactured", C: "The date a customer opens a savings account", D: "The date a merchant registers" },
    correct_option: "A",
    explanation: "The statement generation date marks the creation of the periodic card statement.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "What happens when a customer pays more than the total amount due?",
    options: { A: "The excess may appear as a credit balance, subject to issuer processing", B: "The payment is always lost", C: "The card is automatically cancelled", D: "The credit score is automatically set to zero" },
    correct_option: "A",
    explanation: "An excess payment may create a credit balance in the card account.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "What is an auto-debit facility for credit card payments?",
    options: { A: "An authorized automatic deduction from a linked bank account", B: "An automatic increase in credit limit", C: "A cash withdrawal from an ATM", D: "A merchant refund process" },
    correct_option: "A",
    explanation: "Auto-debit allows payment of specified card dues from a linked account with authorization.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "Why should customers maintain sufficient funds when an auto-debit payment is scheduled?",
    options: { A: "To help ensure the payment can be processed", B: "To earn unlimited reward points", C: "To increase the card's annual fee", D: "To avoid receiving statements" },
    correct_option: "A",
    explanation: "Insufficient funds may cause an automatic payment to fail and may lead to applicable charges.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "What is a disputed transaction?",
    options: { A: "A transaction the cardholder questions or does not recognize", B: "A payment that is always successful", C: "A routine salary deposit", D: "A fixed deposit renewal" },
    correct_option: "A",
    explanation: "A cardholder can raise a dispute about an unfamiliar, incorrect or problematic transaction.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "What should a customer do if a card payment is debited twice for one purchase?",
    options: { A: "Contact the issuer through official channels and raise a transaction dispute", B: "Share the PIN with the merchant", C: "Ignore both entries", D: "Apply for another card immediately" },
    correct_option: "A",
    explanation: "Duplicate debits should be reported for investigation and possible correction.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Billing",
    question_text: "What does a reversed transaction generally mean?",
    options: { A: "A previously processed transaction has been cancelled or credited back", B: "A credit limit has doubled", C: "A card has expired", D: "A new loan has been approved" },
    correct_option: "A",
    explanation: "A reversal returns or releases the amount associated with a transaction, subject to processing.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Fees",
    question_text: "What is a cash advance on a credit card?",
    options: { A: "Withdrawing cash using the card's cash facility", B: "Receiving cashback rewards", C: "Depositing money into a savings account", D: "Paying an electricity bill by UPI" },
    correct_option: "A",
    explanation: "A cash advance uses the credit card to obtain cash and may attract fees and interest.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Fees",
    question_text: "Why can credit card cash withdrawals be expensive?",
    options: { A: "They may attract cash advance fees and interest from the transaction date", B: "They always earn double rewards", C: "They are treated as fixed deposits", D: "They automatically reduce the outstanding balance" },
    correct_option: "A",
    explanation: "Cash advances commonly have separate charges and may not receive the usual purchase grace period.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Fees",
    question_text: "What is a foreign currency markup fee?",
    options: { A: "A charge that may apply to transactions in a foreign currency", B: "A fee for changing a card PIN", C: "A charge for receiving a salary", D: "A fixed deposit interest payment" },
    correct_option: "A",
    explanation: "Foreign currency transactions may attract a markup and other applicable charges.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Fees",
    question_text: "What is a card replacement fee?",
    options: { A: "A charge that may apply when a replacement card is issued", B: "A reward for using the card", C: "A loan repayment amount", D: "A bank deposit interest rate" },
    correct_option: "A",
    explanation: "Some issuers charge a fee for replacing a lost, damaged or expired card.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Fees",
    question_text: "What is a foreign transaction?",
    options: { A: "A card transaction processed in a foreign currency or outside the domestic market", B: "A cash deposit at a local branch", C: "A domestic salary transfer", D: "A card PIN change" },
    correct_option: "A",
    explanation: "Foreign transactions may be subject to currency conversion and applicable issuer charges.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a supplementary card?",
    options: { A: "An additional card linked to an eligible primary card account", B: "A separate savings account", C: "A debit card issued by a merchant", D: "A credit bureau report" },
    correct_option: "A",
    explanation: "A supplementary card allows an additional eligible user to access the primary account's card facility.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a credit limit enhancement?",
    options: { A: "An increase in the approved spending limit on a card account", B: "A reduction in the card validity period", C: "A cash refund", D: "A change in the customer's bank branch" },
    correct_option: "A",
    explanation: "An issuer may increase a card limit after assessing eligibility and account history.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a temporary credit limit?",
    options: { A: "A limit increase or adjustment available for a specified period", B: "A permanent savings account balance", C: "A reward point category", D: "A cash withdrawal receipt" },
    correct_option: "A",
    explanation: "A temporary limit adjustment is subject to issuer approval and specified conditions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What does card blocking mean?",
    options: { A: "Restricting further use of a card", B: "Increasing the card limit", C: "Adding reward points", D: "Changing the billing cycle automatically" },
    correct_option: "A",
    explanation: "Blocking prevents further card usage, often as a security measure.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is card renewal?",
    options: { A: "Issuing a replacement card when the existing card reaches expiry or requires renewal", B: "Opening a new savings account", C: "Changing a customer's employer", D: "Transferring money to a merchant" },
    correct_option: "A",
    explanation: "Card renewal allows continued card service through a replacement card under issuer terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a credit card supplementary spending limit?",
    options: { A: "A spending allowance assigned to an additional card under the primary account", B: "A separate personal loan", C: "A fixed deposit interest amount", D: "A bank branch identification number" },
    correct_option: "A",
    explanation: "Some issuers allow spending controls for supplementary cards within the primary account's overall limit.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a merchant offer on a credit card?",
    options: { A: "A promotional benefit available at participating merchants under stated conditions", B: "A guaranteed increase in credit score", C: "A compulsory loan", D: "A bank account closure notice" },
    correct_option: "A",
    explanation: "Merchant offers may provide discounts or benefits subject to campaign terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is airport lounge access on certain credit cards?",
    options: { A: "A travel benefit allowing eligible cardholders to use specified airport lounges", B: "A facility for unlimited flight tickets", C: "A guaranteed upgrade on every flight", D: "A cash withdrawal service" },
    correct_option: "A",
    explanation: "Lounge access is a card benefit that may have visit limits and eligibility conditions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a concierge service offered by some premium cards?",
    options: { A: "A support service that assists with certain lifestyle or travel requests", B: "A guaranteed personal loan", C: "A compulsory insurance premium", D: "A credit bureau enquiry" },
    correct_option: "A",
    explanation: "Concierge services may help eligible cardholders with specified requests.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Score and Reports",
    question_text: "What is a credit report?",
    options: { A: "A record of credit accounts and repayment information maintained by a credit bureau", B: "A salary slip", C: "A bank branch map", D: "A merchant sales receipt" },
    correct_option: "A",
    explanation: "Credit reports contain information about borrowing and repayment history.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Score and Reports",
    question_text: "Does checking your own credit report generally count as a lender's hard enquiry?",
    options: { A: "No, checking your own report is generally a soft enquiry", B: "Yes, every time", C: "It automatically reduces the score to zero", D: "It closes all active credit accounts" },
    correct_option: "A",
    explanation: "A personal credit report check is generally treated as a soft enquiry and does not reduce the score.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Score and Reports",
    question_text: "What is a hard enquiry on a credit report?",
    options: { A: "An enquiry generally made by a lender when assessing a credit application", B: "A customer checking their own report", C: "A routine cash deposit", D: "A debit card PIN reset" },
    correct_option: "A",
    explanation: "Hard enquiries can be recorded when lenders assess applications for credit.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Score and Reports",
    question_text: "What may happen if a customer frequently applies for several loans and cards within a short period?",
    options: { A: "Multiple hard enquiries may appear on the credit report", B: "All applications are automatically approved", C: "The credit report is deleted", D: "The customer receives unlimited credit" },
    correct_option: "A",
    explanation: "Multiple credit applications can result in several lender enquiries being recorded.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Score and Reports",
    question_text: "What should a customer do if their credit report contains an incorrect account?",
    options: { A: "Raise a dispute with the relevant credit bureau and lender", B: "Ignore it permanently", C: "Share their OTP with a caller", D: "Apply for more loans immediately" },
    correct_option: "A",
    explanation: "Incorrect credit report information should be disputed through the appropriate channels.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Score and Reports",
    question_text: "What does a written-off loan generally indicate?",
    options: { A: "The lender has written off the amount in its accounts, but the borrower's obligation may remain", B: "The borrower automatically receives a refund", C: "The debt is always forgiven", D: "The customer has received a new credit card" },
    correct_option: "A",
    explanation: "A write-off is an accounting treatment and does not automatically waive the borrower's liability.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Credit Score and Reports",
    question_text: "What does settlement of a loan usually mean in credit reporting?",
    options: { A: "The lender accepts an agreed amount that may be less than the full outstanding dues", B: "The customer pays every future loan instalment in advance", C: "The bank increases the loan amount", D: "The customer opens a fixed deposit" },
    correct_option: "A",
    explanation: "A settled account may be reported differently from a fully repaid account and can affect future credit assessments.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "KYC and Customer Verification",
    question_text: "What does OVD mean in KYC terminology?",
    options: { A: "Officially Valid Document", B: "Online Verification Deposit", C: "Original Value Declaration", D: "Official Vendor Details" },
    correct_option: "A",
    explanation: "OVD means Officially Valid Document under applicable KYC rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "KYC and Customer Verification",
    question_text: "What is video KYC?",
    options: { A: "A customer identity verification process conducted through an authorized video interaction", B: "A promotional product advertisement", C: "A normal video call with any stranger", D: "A credit card reward programme" },
    correct_option: "A",
    explanation: "Video-based customer identification is performed under prescribed requirements and controls.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "KYC and Customer Verification",
    question_text: "What is the purpose of a customer's PAN in many financial transactions?",
    options: { A: "Tax and financial identification", B: "Proof of vehicle insurance", C: "A bank account password", D: "A credit card PIN" },
    correct_option: "A",
    explanation: "PAN is used for tax-related and specified financial identification purposes.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "KYC and Customer Verification",
    question_text: "Why should a representative avoid collecting unnecessary customer documents?",
    options: { A: "To protect privacy and follow data minimization principles", B: "To increase paperwork", C: "To share more information with third parties", D: "To bypass verification" },
    correct_option: "A",
    explanation: "Only information required for the authorized purpose should be collected.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "KYC and Customer Verification",
    question_text: "What should a representative do if the name on an application differs from the identity document?",
    options: { A: "Follow the official correction and verification process", B: "Change the document without permission", C: "Ignore the mismatch", D: "Use another customer's details" },
    correct_option: "A",
    explanation: "Identity mismatches should be resolved through approved verification procedures.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "KYC and Customer Verification",
    question_text: "What is customer due diligence?",
    options: { A: "Understanding and verifying customer identity and relevant risk information", B: "Giving every applicant a loan", C: "Increasing every credit limit", D: "Offering a reward on every transaction" },
    correct_option: "A",
    explanation: "Customer due diligence helps regulated institutions understand who they serve and manage risks.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is a beneficiary in an electronic fund transfer?",
    options: { A: "The person or entity receiving the funds", B: "The person printing the statement", C: "The bank employee approving leave", D: "The merchant's card terminal" },
    correct_option: "A",
    explanation: "The beneficiary is the intended recipient of a transfer.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is a remitter in a bank transfer?",
    options: { A: "The person or entity sending the funds", B: "The person receiving the funds", C: "The card network", D: "The credit bureau" },
    correct_option: "A",
    explanation: "The remitter initiates or sends the funds to the beneficiary.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is a UPI ID also commonly called?",
    options: { A: "Virtual Payment Address", B: "Fixed Deposit Number", C: "Credit Bureau Code", D: "Cheque Serial Number" },
    correct_option: "A",
    explanation: "A UPI ID is a virtual payment address used to identify a UPI account.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What should a customer verify before approving a UPI collect request?",
    options: { A: "The requester and payment details, and whether the request is legitimate", B: "Only the requester's profile photo", C: "Nothing, because all requests are safe", D: "The colour of the payment application" },
    correct_option: "A",
    explanation: "Customers should verify payment requests before authorizing any debit.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is a payment gateway?",
    options: { A: "A technology service that securely facilitates online payment transactions", B: "A physical savings account", C: "A credit score report", D: "A bank's employee attendance system" },
    correct_option: "A",
    explanation: "Payment gateways facilitate the transfer of transaction information between merchants and payment processors.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a current account primarily used for?",
    options: { A: "Frequent business transactions", B: "Only long-term retirement savings", C: "Recording credit scores", D: "Issuing driving licences" },
    correct_option: "A",
    explanation: "Current accounts are commonly designed for businesses and frequent transactions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a term deposit?",
    options: { A: "Money deposited for a specified period under agreed conditions", B: "A daily credit card purchase", C: "A merchant discount", D: "A payment application password" },
    correct_option: "A",
    explanation: "Term deposits are held for an agreed tenure and may have early withdrawal conditions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a home loan generally used to finance?",
    options: { A: "Purchase or construction of residential property", B: "Routine grocery purchases", C: "Mobile recharge only", D: "Credit card reward redemption" },
    correct_option: "A",
    explanation: "Home loans are generally used for purchasing, constructing or improving residential property under lender terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a vehicle loan?",
    options: { A: "A loan used to finance the purchase of a vehicle", B: "A savings account", C: "A type of credit bureau enquiry", D: "A card security feature" },
    correct_option: "A",
    explanation: "Vehicle loans finance eligible vehicle purchases and are subject to repayment terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a gold loan?",
    options: { A: "A loan secured against pledged gold", B: "An unsecured credit card reward", C: "A foreign currency account", D: "A merchant cashback offer" },
    correct_option: "A",
    explanation: "A gold loan is generally secured by gold pledged as collateral.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is loan tenure?",
    options: { A: "The period over which a loan is scheduled to be repaid", B: "The customer's credit card colour", C: "The bank's branch code", D: "The date a debit card is printed" },
    correct_option: "A",
    explanation: "Loan tenure is the agreed repayment period.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "A customer borrows Rs. 60,000 and repays Rs. 5,000 of principal each month. How many months are needed to repay the principal, excluding interest?",
    options: { A: "6 months", B: "10 months", C: "12 months", D: "15 months" },
    correct_option: "A",
    explanation: "Rs. 60,000 divided by Rs. 5,000 equals 12 months.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What does the principal amount of a loan mean?",
    options: { A: "The original amount borrowed", B: "Only the interest charged", C: "The late payment fee", D: "The amount of reward points earned" },
    correct_option: "A",
    explanation: "Principal is the original borrowed amount before interest and charges.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What is the total repayment on a loan?",
    options: { A: "The amount paid towards principal, interest and applicable charges", B: "Only the original principal", C: "Only the processing fee", D: "The unused credit limit" },
    correct_option: "A",
    explanation: "Total repayment includes the principal and applicable interest and charges.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "A loan has an EMI of Rs. 4,000 for 12 months. What is the total of the instalments?",
    options: { A: "Rs. 24,000", B: "Rs. 36,000", C: "Rs. 48,000", D: "Rs. 60,000" },
    correct_option: "C",
    explanation: "Rs. 4,000 multiplied by 12 equals Rs. 48,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What generally happens to the outstanding principal when a borrower makes a regular loan repayment?",
    options: { A: "It reduces according to the repayment schedule", B: "It always doubles", C: "It becomes a reward balance", D: "It changes into a savings deposit" },
    correct_option: "A",
    explanation: "Loan repayments reduce the outstanding principal according to the amortization schedule.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What is a loan amortization schedule?",
    options: { A: "A schedule showing repayment instalments and the allocation towards principal and interest", B: "A list of bank holidays", C: "A credit card reward catalogue", D: "A merchant transaction receipt" },
    correct_option: "A",
    explanation: "An amortization schedule shows how loan repayments are allocated over time.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What is a loan processing fee?",
    options: { A: "A charge for processing a loan application", B: "A reward paid to the borrower", C: "A monthly savings deposit", D: "A credit score bonus" },
    correct_option: "A",
    explanation: "Lenders may charge a processing fee for handling a loan application.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What is prepayment of a loan?",
    options: { A: "Repaying some or all of the loan before the scheduled end date", B: "Missing an EMI", C: "Applying for a new debit card", D: "Increasing the loan tenure automatically" },
    correct_option: "A",
    explanation: "Prepayment means making repayment ahead of the original schedule, subject to loan terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What is foreclosure of a loan?",
    options: { A: "Closing the loan by paying the outstanding amount before the scheduled completion", B: "Opening a new loan account", C: "Skipping all repayments", D: "Increasing the credit card limit" },
    correct_option: "A",
    explanation: "Foreclosure involves full repayment and closure before the scheduled loan tenure ends.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What is a floating interest rate?",
    options: { A: "An interest rate that can change based on its benchmark or agreed terms", B: "An interest rate that is always zero", C: "A fixed processing fee", D: "A reward percentage" },
    correct_option: "A",
    explanation: "Floating rates may change during the loan tenure according to applicable terms.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What is a fixed interest rate?",
    options: { A: "An interest rate that remains unchanged for the specified fixed-rate period", B: "An interest rate that changes every day", C: "A payment gateway charge", D: "A card replacement fee" },
    correct_option: "A",
    explanation: "A fixed rate remains unchanged for the period defined in the loan agreement.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What is a loan moratorium?",
    options: { A: "A permitted period during which scheduled repayment may be deferred under specified terms", B: "A permanent waiver of every loan", C: "A credit card reward", D: "A bank account opening charge" },
    correct_option: "A",
    explanation: "A moratorium is a repayment deferment period and does not necessarily mean interest is waived.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "What does debt-to-income ratio compare?",
    options: { A: "A person's debt obligations with their income", B: "Credit card rewards with annual fees", C: "Savings with ATM withdrawals", D: "Bank branches with employees" },
    correct_option: "A",
    explanation: "Debt-to-income ratio helps assess how much income is committed to debt repayments.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Loan and EMI Calculations",
    question_text: "A customer earns Rs. 40,000 monthly and has monthly loan instalments of Rs. 10,000. What percentage of monthly income goes towards those instalments?",
    options: { A: "10%", B: "20%", C: "25%", D: "40%" },
    correct_option: "C",
    explanation: "Rs. 10,000 divided by Rs. 40,000 multiplied by 100 equals 25%.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does CRR stand for?",
    options: { A: "Cash Reserve Ratio", B: "Credit Repayment Record", C: "Customer Risk Register", D: "Cash Return Rate" },
    correct_option: "A",
    explanation: "CRR is the proportion of a bank's net demand and time liabilities that must be maintained as cash balance with RBI.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does SLR stand for?",
    options: { A: "Statutory Liquidity Ratio", B: "Savings Lending Rate", C: "Standard Loan Record", D: "Secure Liability Register" },
    correct_option: "A",
    explanation: "SLR refers to the prescribed proportion of liabilities banks maintain in specified liquid assets.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does MCLR stand for?",
    options: { A: "Marginal Cost of Funds Based Lending Rate", B: "Monthly Credit Limit Record", C: "Maximum Cash Lending Ratio", D: "Merchant Card Liability Report" },
    correct_option: "A",
    explanation: "MCLR is a benchmark lending rate framework used by banks for specified loans.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does CASA ratio indicate?",
    options: { A: "The proportion of current and savings deposits in total deposits", B: "The number of credit cards issued", C: "The percentage of failed ATM transactions", D: "The number of bank employees" },
    correct_option: "A",
    explanation: "CASA ratio measures current and savings account deposits as a share of total deposits.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does CTS stand for in cheque processing?",
    options: { A: "Cheque Truncation System", B: "Credit Transfer Service", C: "Cash Tracking Software", D: "Customer Transaction Security" },
    correct_option: "A",
    explanation: "CTS enables cheque clearing using electronic images and data instead of physical movement of cheques.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does DICGC stand for?",
    options: { A: "Deposit Insurance and Credit Guarantee Corporation", B: "Digital Indian Credit Guarantee Council", C: "Deposit Interest Calculation Group", D: "Domestic Investment Credit Guarantee" },
    correct_option: "A",
    explanation: "DICGC provides deposit insurance under the applicable framework in India.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does PAN stand for?",
    options: { A: "Permanent Account Number", B: "Personal Access Network", C: "Payment Approval Note", D: "Primary Account Name" },
    correct_option: "A",
    explanation: "PAN is a unique identification number issued by the Income Tax Department.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does GST stand for?",
    options: { A: "Goods and Services Tax", B: "General Savings Transfer", C: "Government Security Transaction", D: "Gross Salary Tax" },
    correct_option: "A",
    explanation: "GST is an indirect tax applied to supplies of goods and services under Indian law.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does TDS stand for?",
    options: { A: "Tax Deducted at Source", B: "Total Deposit Scheme", C: "Transaction Data Security", D: "Term Deposit Service" },
    correct_option: "A",
    explanation: "TDS is tax deducted at source on specified payments under applicable tax provisions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does IFSC help identify?",
    options: { A: "A specific bank branch for electronic transfers", B: "A customer's credit score", C: "A credit card reward category", D: "A loan's interest rate" },
    correct_option: "A",
    explanation: "IFSC identifies bank branches participating in specified electronic payment systems.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does SWIFT stand for in international banking communication?",
    options: { A: "Society for Worldwide Interbank Financial Telecommunication", B: "Secure Wallet and Investment Fund Transfer", C: "Standard World Interest Finance Transaction", D: "System for Withdrawing International Funds Today" },
    correct_option: "A",
    explanation: "SWIFT provides a secure messaging network used by financial institutions.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does BSBDA stand for?",
    options: { A: "Basic Savings Bank Deposit Account", B: "Bank Security Balance Deposit Arrangement", C: "Basic Salary Banking Data Account", D: "Business Savings Balance Deposit Authority" },
    correct_option: "A",
    explanation: "BSBDA refers to a basic savings bank deposit account.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is a share in a company?",
    options: { A: "A unit representing ownership in the company", B: "A fixed bank deposit", C: "A loan instalment", D: "A credit card transaction fee" },
    correct_option: "A",
    explanation: "A share represents a unit of ownership in a company.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is an SIP in mutual fund investing?",
    options: { A: "Systematic Investment Plan", B: "Savings Interest Payment", C: "Secure Insurance Policy", D: "Standard Instalment Process" },
    correct_option: "A",
    explanation: "An SIP allows an investor to invest a specified amount at regular intervals.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is a stock exchange?",
    options: { A: "A regulated marketplace for trading securities", B: "A credit card billing department", C: "A savings account product", D: "A loan recovery agency" },
    correct_option: "A",
    explanation: "Stock exchanges provide a marketplace for eligible securities trading.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What does IPO stand for?",
    options: { A: "Initial Public Offering", B: "International Payment Order", C: "Interest Protection Option", D: "Indian Personal Overdraft" },
    correct_option: "A",
    explanation: "An IPO is a company's first public offering of shares under the applicable process.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is market risk?",
    options: { A: "The possibility of investment losses due to movements in market prices", B: "The risk of forgetting a card PIN", C: "The risk of a cheque being printed incorrectly", D: "The risk of a bank branch changing its address" },
    correct_option: "A",
    explanation: "Market risk arises from changes in factors such as equity prices, interest rates and currency values.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is a dividend?",
    options: { A: "A distribution of company profits to shareholders when declared", B: "A credit card processing fee", C: "A compulsory loan repayment", D: "A bank account opening form" },
    correct_option: "A",
    explanation: "A dividend is a distribution made to shareholders under company decisions and applicable rules.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is the relationship between risk and potential return in investing?",
    options: { A: "Higher potential returns may involve higher risk", B: "Higher returns are always guaranteed", C: "Risk never affects investment outcomes", D: "Every investment has identical risk" },
    correct_option: "A",
    explanation: "Investments with higher potential returns often involve greater uncertainty and risk.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is a budget?",
    options: { A: "A plan for income, expenses and savings", B: "A credit card security code", C: "A bank branch identifier", D: "A loan foreclosure notice" },
    correct_option: "A",
    explanation: "A budget helps people plan and monitor how money is earned, spent and saved.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is disposable income?",
    options: { A: "Income remaining after direct taxes", B: "The total amount of credit card debt", C: "The total value of fixed deposits", D: "The amount of a loan processing fee" },
    correct_option: "A",
    explanation: "Disposable income is income available after direct taxes, before or after other personal expenses depending on context.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is net worth?",
    options: { A: "Total assets minus total liabilities", B: "Monthly salary multiplied by twelve only", C: "Credit limit minus annual fee", D: "Total expenses plus taxes" },
    correct_option: "A",
    explanation: "Net worth measures the value of assets after subtracting liabilities.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is an asset?",
    options: { A: "Something of value owned or controlled by a person or organization", B: "Only an unpaid loan", C: "A late payment penalty", D: "A card transaction dispute" },
    correct_option: "A",
    explanation: "Assets are resources with economic value owned or controlled by an individual or entity.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is a liability?",
    options: { A: "A financial obligation or amount owed", B: "A reward point balance", C: "An investment profit only", D: "A bank branch address" },
    correct_option: "A",
    explanation: "Liabilities are financial obligations that must be settled.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is the main benefit of saving regularly?",
    options: { A: "Building funds for future needs and emergencies", B: "Guaranteeing a higher credit limit", C: "Eliminating every financial risk", D: "Avoiding all tax obligations" },
    correct_option: "A",
    explanation: "Regular saving helps build financial reserves for planned and unexpected expenses.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is an opportunity cost?",
    options: { A: "The value of the next best alternative given up when making a choice", B: "A compulsory bank fee", C: "A credit card reward", D: "A fixed deposit receipt" },
    correct_option: "A",
    explanation: "Opportunity cost represents the benefit forgone from the next best alternative.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is the main purpose of insurance?",
    options: { A: "To provide financial protection against specified risks", B: "To guarantee profits from shares", C: "To increase credit card limits", D: "To replace all savings accounts" },
    correct_option: "A",
    explanation: "Insurance transfers specified financial risks to an insurer in exchange for a premium.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is an insurance premium?",
    options: { A: "The amount paid for insurance coverage", B: "The total value of a credit card limit", C: "A loan repayment holiday", D: "A bank account number" },
    correct_option: "A",
    explanation: "A premium is the payment made to maintain an insurance policy.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is an insurance claim?",
    options: { A: "A request made to an insurer for benefits under a policy", B: "A credit card balance transfer", C: "A savings account withdrawal", D: "A merchant discount offer" },
    correct_option: "A",
    explanation: "A claim is a formal request for payment or service under an insurance contract.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What does nominee mean in a bank account?",
    options: { A: "A person nominated to receive funds or benefits under applicable rules", B: "The bank's branch manager", C: "A person who sets the credit card interest rate", D: "The merchant accepting a card" },
    correct_option: "A",
    explanation: "A nominee is recorded to facilitate settlement under applicable laws and procedures.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is the purpose of a bank passbook?",
    options: { A: "Recording account transactions and balances", B: "Approving credit card applications", C: "Issuing insurance policies", D: "Setting loan interest rates" },
    correct_option: "A",
    explanation: "A passbook provides a record of transactions in a bank account.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Operations",
    question_text: "What is a stale cheque?",
    options: { A: "A cheque presented after its validity period", B: "A cheque with a future date", C: "A cheque signed by two people", D: "A cheque deposited on the same day" },
    correct_option: "A",
    explanation: "A cheque presented after its validity period is treated as stale and is generally not payable.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Operations",
    question_text: "What does crossing a cheque generally indicate?",
    options: { A: "It should be collected through a bank account rather than paid directly over the counter", B: "It must be paid only in cash", C: "It is automatically cancelled", D: "It has no monetary value" },
    correct_option: "A",
    explanation: "A crossed cheque is generally collected through a banking channel.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Operations",
    question_text: "What is a bearer cheque?",
    options: { A: "A cheque payable to the person who presents it, subject to applicable checks", B: "A cheque payable only to a named company", C: "A cheque that cannot be transferred", D: "A cheque used only for online payments" },
    correct_option: "A",
    explanation: "A bearer cheque is payable to the bearer presenting it, subject to banking verification and applicable law.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Operations",
    question_text: "What is a payee in a cheque?",
    options: { A: "The person or entity named to receive the payment", B: "The bank employee printing the cheque", C: "The person clearing the cheque", D: "The account auditor" },
    correct_option: "A",
    explanation: "The payee is the person or entity in whose favour the cheque is issued.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Operations",
    question_text: "What does cheque dishonour mean?",
    options: { A: "The bank refuses to pay the cheque", B: "The cheque is successfully cleared", C: "The cheque is converted into a debit card", D: "The cheque is automatically renewed" },
    correct_option: "A",
    explanation: "A cheque is dishonoured when the bank does not make payment for a valid reason.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Operations",
    question_text: "Which of these can be a reason for cheque return?",
    options: { A: "Insufficient funds", B: "A valid signature", C: "Correct account details", D: "Proper cheque date" },
    correct_option: "A",
    explanation: "Insufficient funds can result in a cheque being returned unpaid.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Operations",
    question_text: "What is the MICR code printed on a cheque primarily used for?",
    options: { A: "Supporting automated cheque processing and identification", B: "Showing the customer's credit score", C: "Displaying the account password", D: "Calculating loan interest" },
    correct_option: "A",
    explanation: "MICR characters help identify cheque-processing information through machine-readable printing.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Operations",
    question_text: "What is a self-cheque?",
    options: { A: "A cheque drawn by an account holder to withdraw money from their own account", B: "A cheque issued by a merchant to a customer", C: "A cheque without an account number", D: "A cheque used only for international transfers" },
    correct_option: "A",
    explanation: "A self-cheque is generally used by an account holder to withdraw funds from their own account.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Fund Transfers",
    question_text: "What is the main feature of NEFT?",
    options: { A: "Electronic transfer of funds between bank accounts through a deferred net settlement system", B: "Cash withdrawal without an account", C: "Payment using only physical cheques", D: "Transfer of reward points between merchants" },
    correct_option: "A",
    explanation: "NEFT transfers funds electronically through batches under the RBI-operated system.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Fund Transfers",
    question_text: "What is the main feature of RTGS?",
    options: { A: "Real-time gross settlement of eligible transactions", B: "Monthly settlement of credit card rewards", C: "Physical transfer of cash between branches", D: "Automatic renewal of fixed deposits" },
    correct_option: "A",
    explanation: "RTGS processes eligible transfers individually in real time on a gross basis.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Fund Transfers",
    question_text: "What does UTR number help identify?",
    options: { A: "A particular financial transaction", B: "A customer's home address", C: "A bank employee's attendance", D: "A credit card reward category" },
    correct_option: "A",
    explanation: "A UTR or transaction reference helps trace a particular fund transfer.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Fund Transfers",
    question_text: "What should a customer do if money is debited but the beneficiary does not receive the transfer?",
    options: { A: "Check the transaction status and raise a complaint with the bank using the reference number", B: "Share their OTP publicly", C: "Immediately repeat the transfer without checking", D: "Delete all banking messages" },
    correct_option: "A",
    explanation: "The customer should verify the transaction and contact the bank with its reference details.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Fund Transfers",
    question_text: "What is a standing instruction?",
    options: { A: "An instruction to execute specified transactions automatically at regular intervals or on set dates", B: "A request to block all account activity permanently", C: "A cheque cancellation receipt", D: "A one-time cash withdrawal slip" },
    correct_option: "A",
    explanation: "Standing instructions automate recurring transactions according to the customer's mandate.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Fund Transfers",
    question_text: "Why should a customer verify beneficiary account details before transferring money?",
    options: { A: "To reduce the risk of sending money to the wrong recipient", B: "To increase the transfer fee", C: "To change the bank's interest rate", D: "To create a new credit score" },
    correct_option: "A",
    explanation: "Correct beneficiary details help prevent misdirected transfers.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Fund Transfers",
    question_text: "What is a remittance?",
    options: { A: "A transfer of money from one person or place to another", B: "A bank's annual report", C: "A credit card billing cycle", D: "A type of fixed deposit" },
    correct_option: "A",
    explanation: "Remittance refers to money sent from one party or location to another.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Fund Transfers",
    question_text: "What is an inward remittance?",
    options: { A: "Money received from another location or country", B: "Money sent out from an account", C: "A cash deposit made at an ATM", D: "A debit card replacement" },
    correct_option: "A",
    explanation: "An inward remittance is money received by a person or organization from elsewhere.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Fund Transfers",
    question_text: "What is an outward remittance?",
    options: { A: "Money sent from an account to another person or location", B: "Money received from another bank", C: "Interest credited to a savings account", D: "A cancelled cheque" },
    correct_option: "A",
    explanation: "An outward remittance is money sent to another recipient or location.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Account Services",
    question_text: "What is a minimum balance requirement?",
    options: { A: "The minimum balance a customer must maintain under the account terms", B: "The maximum amount that can be deposited", C: "The minimum credit score needed for a debit card", D: "The monthly interest earned by every account" },
    correct_option: "A",
    explanation: "Some account types require a specified minimum balance, subject to their terms and applicable rules.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Account Services",
    question_text: "What does the operating mandate of a joint account specify?",
    options: { A: "How account holders are authorised to operate the account", B: "The bank's annual profit", C: "The credit score of each customer", D: "The interest rate of every loan" },
    correct_option: "A",
    explanation: "The mandate defines whether account holders can operate individually or jointly, according to the chosen instructions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Account Services",
    question_text: "What is a demand deposit?",
    options: { A: "A deposit that can generally be withdrawn on demand, subject to account terms", B: "A deposit locked for a fixed number of years", C: "A deposit that cannot be withdrawn", D: "A loan given to a merchant" },
    correct_option: "A",
    explanation: "Demand deposits include balances in accounts that are withdrawable on demand.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Account Services",
    question_text: "What is a cash credit facility commonly used for?",
    options: { A: "Meeting a business's working capital requirements", B: "Paying personal entertainment subscriptions only", C: "Replacing a debit card PIN", D: "Receiving mutual fund dividends" },
    correct_option: "A",
    explanation: "Cash credit is a working capital facility generally provided to businesses against eligible security.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What is card authorization?",
    options: { A: "The process of checking a card transaction and approving or declining it", B: "The process of printing a monthly bank statement", C: "The process of opening a savings account", D: "The process of issuing an insurance policy" },
    correct_option: "A",
    explanation: "Authorization checks whether a card transaction can proceed based on applicable controls and available funds or credit.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "Which institution generally issues a customer's credit card?",
    options: { A: "The card-issuing bank or financial institution", B: "The retail shop accepting the card", C: "The delivery company", D: "The internet service provider" },
    correct_option: "A",
    explanation: "The issuer provides the cardholder account and manages the credit relationship.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What is an acquiring bank?",
    options: { A: "A bank or institution that processes card payments for merchants", B: "A bank that only provides home loans", C: "A bank that issues passports", D: "A bank that manages employee attendance" },
    correct_option: "A",
    explanation: "The acquirer enables merchants to accept and process card payments.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What is a card payment gateway?",
    options: { A: "Technology that securely transmits payment information between a merchant and payment processors", B: "A physical bank locker", C: "A type of fixed deposit", D: "A credit card reward programme" },
    correct_option: "A",
    explanation: "A payment gateway facilitates secure transmission of payment information for online transactions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What is card settlement?",
    options: { A: "The process through which funds for approved transactions are transferred between relevant payment participants", B: "The process of changing a card PIN", C: "The process of issuing a new passbook", D: "The process of closing a savings account" },
    correct_option: "A",
    explanation: "Settlement completes the movement of funds associated with processed payment transactions.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What is a chargeback?",
    options: { A: "A reversal of a card transaction initiated through the card dispute process", B: "A reward added to a card", C: "A routine cash withdrawal", D: "A fixed deposit renewal" },
    correct_option: "A",
    explanation: "A chargeback is a dispute-related reversal process governed by applicable card network rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What is a refund on a card transaction?",
    options: { A: "A merchant-initiated return of money for an earlier purchase", B: "A new loan given to the customer", C: "An increase in the customer's credit limit", D: "A bank account closure" },
    correct_option: "A",
    explanation: "A refund returns all or part of a previous purchase amount through the payment channel.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What does a declined card transaction mean?",
    options: { A: "The transaction was not approved", B: "The transaction was fully settled", C: "The customer received a refund", D: "The card was automatically upgraded" },
    correct_option: "A",
    explanation: "A decline means the authorization request was not approved.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What is a POS terminal?",
    options: { A: "A device used by merchants to accept electronic payments", B: "A device used only to print salary slips", C: "A bank's loan approval register", D: "A machine used to issue passports" },
    correct_option: "A",
    explanation: "A point-of-sale terminal enables merchants to accept supported payment methods.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What is a merchant discount rate?",
    options: { A: "A fee or rate charged to a merchant for accepting and processing payments", B: "A discount given to every bank employee", C: "A reduction in a customer's loan principal", D: "A fixed deposit interest rate" },
    correct_option: "A",
    explanation: "The merchant discount rate represents payment acceptance charges under the applicable merchant agreement.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Card Transaction Processing",
    question_text: "What is a card network?",
    options: { A: "A payment network that facilitates communication and transaction routing between payment participants", B: "A network of retail clothing stores", C: "A group of bank employees", D: "A savings account category" },
    correct_option: "A",
    explanation: "Card networks provide rules and infrastructure for card transaction processing.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Service",
    question_text: "A customer says they do not recognise a card transaction. What should a representative do first?",
    options: { A: "Guide the customer to report it through the issuer's official dispute or fraud channel", B: "Ask the customer to ignore it", C: "Promise an immediate refund without verification", D: "Ask for the customer's PIN over the phone" },
    correct_option: "A",
    explanation: "Unrecognised transactions should be reported promptly through official bank channels for investigation.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Service",
    question_text: "What is the best way to explain a financial product's charges to a customer?",
    options: { A: "Clearly explain applicable fees, interest, conditions and exclusions", B: "Mention only the benefits", C: "Hide charges until after activation", D: "Guarantee that no charges will ever apply" },
    correct_option: "A",
    explanation: "Transparent disclosure helps customers make informed decisions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Service",
    question_text: "What should a telecaller do when a customer asks not to receive further promotional calls?",
    options: { A: "Respect the request and follow the applicable opt-out process", B: "Call repeatedly from different numbers", C: "Ignore the request", D: "Share the customer's number with other callers" },
    correct_option: "A",
    explanation: "Customer contact preferences and applicable communication rules must be respected.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Service",
    question_text: "What is a lead in banking sales?",
    options: { A: "A potential customer who may be interested in a product or service", B: "A confirmed loan repayment", C: "A bank's cash reserve", D: "A completed cheque return" },
    correct_option: "A",
    explanation: "A lead is a prospective customer who may be contacted for a suitable offering.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Service",
    question_text: "Which metric measures the percentage of leads that become customers?",
    options: { A: "Conversion rate", B: "Cheque return rate", C: "Interest coverage ratio", D: "Cash reserve ratio" },
    correct_option: "A",
    explanation: "Conversion rate measures the share of leads that complete the desired action.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Service",
    question_text: "A caller has 100 qualified leads and 20 complete applications. What is the application conversion rate?",
    options: { A: "10%", B: "15%", C: "20%", D: "25%" },
    correct_option: "C",
    explanation: "20 completed applications divided by 100 leads equals 20%.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Service",
    question_text: "What is a qualified lead?",
    options: { A: "A prospect who meets defined initial criteria and has a relevant potential need", B: "Any random phone number", C: "A customer whose loan is already closed", D: "A person who has refused all contact" },
    correct_option: "A",
    explanation: "Qualification checks whether a prospect is relevant to the product and outreach criteria.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Service",
    question_text: "What is the best response when a customer is unsure whether a financial product suits them?",
    options: { A: "Ask about their needs and explain relevant features and limitations without pressure", B: "Force them to apply immediately", C: "Guarantee approval", D: "Avoid explaining the product conditions" },
    correct_option: "A",
    explanation: "Needs-based communication supports informed and responsible product selection.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a lien on a bank account?",
    options: { A: "A restriction placed on funds or assets as security for an obligation", B: "A facility to increase savings interest", C: "A method of issuing a debit card", D: "A reward points transfer" },
    correct_option: "A",
    explanation: "A lien may restrict access to funds or assets to secure an outstanding obligation.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a banker's cheque?",
    options: { A: "A payment instrument issued by a bank on behalf of a customer", B: "A personal cheque signed by a customer", C: "A credit card statement", D: "A cash withdrawal receipt" },
    correct_option: "A",
    explanation: "A banker's cheque is issued by a bank and is generally used for payments.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a bank mandate?",
    options: { A: "An authorization specifying who can operate an account or perform transactions", B: "A customer's credit score", C: "A list of ATM locations", D: "A bank's annual profit statement" },
    correct_option: "A",
    explanation: "A mandate records authorized operating instructions for an account.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a reversal transaction?",
    options: { A: "A transaction that cancels or reverses an earlier transaction entry", B: "A transaction that increases a loan tenure", C: "A new fixed deposit", D: "A credit limit enhancement" },
    correct_option: "A",
    explanation: "A reversal corrects or cancels an earlier transaction according to the applicable process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a suspense account?",
    options: { A: "An account used temporarily to hold entries awaiting identification or resolution", B: "An account used only for salary payments", C: "A customer's credit card account", D: "A fixed deposit account for minors" },
    correct_option: "A",
    explanation: "Suspense accounts temporarily hold entries until their correct classification or destination is determined.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a cash deposit slip used for?",
    options: { A: "Recording details of cash deposited into a bank account", B: "Applying for a personal loan", C: "Reporting a credit card fraud", D: "Requesting a cheque book cancellation" },
    correct_option: "A",
    explanation: "A cash deposit slip records the amount and account details for a cash deposit.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What does a bank's available balance represent?",
    options: { A: "Funds currently available for withdrawal or transactions", B: "The total amount of every loan ever taken", C: "The original account opening deposit only", D: "The customer's annual salary" },
    correct_option: "A",
    explanation: "Available balance reflects funds available after considering applicable holds and restrictions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a debit freeze on a bank account?",
    options: { A: "A restriction preventing debit transactions", B: "An increase in the savings interest rate", C: "An automatic loan approval", D: "A transfer of funds to another bank" },
    correct_option: "A",
    explanation: "A debit freeze restricts outgoing transactions while permitted credits may still be possible.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is the purpose of a bank's internal audit?",
    options: { A: "To review controls, processes, compliance and operational risks", B: "To increase customer credit limits", C: "To advertise financial products", D: "To issue debit cards to employees" },
    correct_option: "A",
    explanation: "Internal audits help assess controls and identify operational or compliance weaknesses.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Business Banking",
    question_text: "What is an invoice?",
    options: { A: "A document requesting payment for goods or services supplied", B: "A bank account password", C: "A credit score report", D: "A cheque cancellation request" },
    correct_option: "A",
    explanation: "An invoice records a sale or service and the amount payable.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Business Banking",
    question_text: "What is accounts receivable?",
    options: { A: "Money owed to a business by its customers", B: "Money a business owes its suppliers", C: "Cash withdrawn by employees", D: "Interest paid on a fixed deposit" },
    correct_option: "A",
    explanation: "Accounts receivable represents amounts customers owe for goods or services provided on credit.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Business Banking",
    question_text: "What is accounts payable?",
    options: { A: "Money a business owes to suppliers or creditors", B: "Money customers owe the business", C: "The total value of company shares", D: "The bank's cash reserve" },
    correct_option: "A",
    explanation: "Accounts payable represents a business's outstanding obligations to suppliers and creditors.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Business Banking",
    question_text: "What does turnover generally refer to in a business?",
    options: { A: "Revenue generated from business operations during a period", B: "The number of bank accounts opened", C: "The total number of employees", D: "The amount of cash held in an ATM" },
    correct_option: "A",
    explanation: "Business turnover generally refers to revenue from sales or services over a period.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A customer deposits Rs. 20,000 and later withdraws Rs. 7,500. What is the remaining amount, assuming no other transactions?",
    options: { A: "Rs. 10,500", B: "Rs. 12,500", C: "Rs. 13,500", D: "Rs. 14,500" },
    correct_option: "B",
    explanation: "Rs. 20,000 minus Rs. 7,500 equals Rs. 12,500.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A product costs Rs. 8,000 and receives a 10% discount. What is the final price before taxes?",
    options: { A: "Rs. 7,000", B: "Rs. 7,100", C: "Rs. 7,200", D: "Rs. 7,500" },
    correct_option: "C",
    explanation: "Ten percent of Rs. 8,000 is Rs. 800, so the final price is Rs. 7,200.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A customer pays Rs. 2,400 towards a bill of Rs. 3,000. What percentage of the bill has been paid?",
    options: { A: "60%", B: "70%", C: "80%", D: "90%" },
    correct_option: "C",
    explanation: "Rs. 2,400 divided by Rs. 3,000 multiplied by 100 equals 80%.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A bank account earns simple interest of 5% per year on Rs. 10,000. How much interest is earned in one year?",
    options: { A: "Rs. 250", B: "Rs. 400", C: "Rs. 500", D: "Rs. 1,000" },
    correct_option: "C",
    explanation: "Simple interest is Rs. 10,000 multiplied by 5% for one year, which equals Rs. 500.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "A customer complains that an ATM dispensed less cash than the amount debited. What is the appropriate response?",
    options: { A: "Register a complaint with the bank and provide the transaction details", B: "Ask the customer to share their PIN", C: "Tell the customer that ATM disputes are never investigated", D: "Ask the customer to repeat the withdrawal immediately" },
    correct_option: "A",
    explanation: "The customer should raise a formal complaint using the transaction details so the bank can investigate.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is the primary role of the Banking Ombudsman framework now handled through RBI's Integrated Ombudsman Scheme?",
    options: { A: "To provide a mechanism for resolving eligible customer complaints against regulated entities", B: "To approve all personal loans", C: "To set individual credit card limits", D: "To sell banking products" },
    correct_option: "A",
    explanation: "The RBI Integrated Ombudsman Scheme provides a complaint redress mechanism for eligible complaints.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is the purpose of KYC periodic updation?",
    options: { A: "To keep customer identification and due diligence information current", B: "To automatically increase credit limits", C: "To waive all bank charges", D: "To replace transaction records" },
    correct_option: "A",
    explanation: "Periodic KYC updation helps maintain accurate customer information and supports regulatory compliance.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What does AML stand for?",
    options: { A: "Anti-Money Laundering", B: "Account Management Limit", C: "Automated Money Lending", D: "Annual Merchant Liability" },
    correct_option: "A",
    explanation: "AML refers to measures designed to prevent and detect money laundering.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is the purpose of a suspicious transaction report?",
    options: { A: "To report transactions that raise suspicion under applicable AML requirements", B: "To request a higher credit limit", C: "To confirm a fixed deposit maturity", D: "To advertise a banking product" },
    correct_option: "A",
    explanation: "Suspicious transaction reporting supports the detection of possible money laundering and related offences.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is beneficial ownership in customer due diligence?",
    options: { A: "Identifying the natural person who ultimately owns or controls a customer or entity", B: "Identifying the bank branch with the highest profit", C: "Identifying the customer service executive", D: "Identifying the card network" },
    correct_option: "A",
    explanation: "Beneficial ownership checks identify the natural person who ultimately owns or controls an entity.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What should a banking representative do if a customer asks how to bypass KYC checks?",
    options: { A: "Explain that required verification cannot be bypassed and direct the customer to official procedures", B: "Suggest using another person's identity", C: "Offer to alter the customer's records", D: "Ignore regulatory requirements" },
    correct_option: "A",
    explanation: "Customer verification requirements must be followed through approved procedures.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is a virtual payment address used for in UPI?",
    options: { A: "Identifying a UPI user for payment transactions", B: "Replacing a customer's PAN permanently", C: "Calculating loan interest", D: "Generating a physical cheque" },
    correct_option: "A",
    explanation: "A UPI ID or virtual payment address allows users to send and receive payments without sharing bank account details each time.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is a UPI collect request?",
    options: { A: "A request asking another user to approve a payment", B: "An automatic loan approval", C: "A request to close a bank account", D: "A request to issue a cheque book" },
    correct_option: "A",
    explanation: "A collect request asks the payer to authorize a payment through their UPI application.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What should a user do before approving a UPI collect request?",
    options: { A: "Verify the requester and amount before entering the UPI PIN", B: "Approve every request automatically", C: "Share the UPI PIN with the requester", D: "Disable all transaction alerts" },
    correct_option: "A",
    explanation: "Users should verify payment details because approving a collect request can authorize a debit.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is biometric authentication?",
    options: { A: "Verifying identity using physical or behavioural characteristics", B: "Verifying identity using only an account balance", C: "Approving a transaction without any check", D: "Checking a customer's loan tenure" },
    correct_option: "A",
    explanation: "Biometric authentication can use fingerprints, facial features or other biometric characteristics.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "Why should customers avoid using public Wi-Fi for sensitive banking transactions?",
    options: { A: "Unsecured networks can expose users to interception and other security risks", B: "Public Wi-Fi always increases account interest", C: "Banking applications cannot work on mobile networks", D: "It automatically closes bank accounts" },
    correct_option: "A",
    explanation: "Unsecured networks may expose sensitive data to attackers, so trusted secure connections are preferable.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk",
    question_text: "What is collateral in lending?",
    options: { A: "An asset pledged as security for a loan", B: "A reward for paying an EMI", C: "A bank statement", D: "A credit card billing date" },
    correct_option: "A",
    explanation: "Collateral is an asset pledged to secure a borrowing obligation.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk",
    question_text: "What is an unsecured loan?",
    options: { A: "A loan not backed by specific collateral", B: "A loan secured by a house", C: "A loan secured by gold", D: "A loan secured by a vehicle" },
    correct_option: "A",
    explanation: "An unsecured loan is granted without specific collateral, based on the lender's credit assessment.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk",
    question_text: "What is a guarantor in a loan agreement?",
    options: { A: "A person who agrees to meet specified repayment obligations if the borrower defaults", B: "A person who sets the bank's interest rate", C: "A merchant accepting credit cards", D: "A bank employee issuing statements" },
    correct_option: "A",
    explanation: "A guarantor undertakes a legal obligation under the guarantee terms if the borrower fails to meet obligations.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk",
    question_text: "What does loan-to-value ratio measure?",
    options: { A: "The loan amount compared with the value of the financed asset", B: "Monthly salary compared with monthly expenses", C: "Interest earned compared with bank deposits", D: "Credit card rewards compared with annual fees" },
    correct_option: "A",
    explanation: "Loan-to-value ratio compares the amount borrowed with the value of the asset securing the loan.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk",
    question_text: "Why is a borrower's repayment history important during loan assessment?",
    options: { A: "It provides information about past repayment behaviour", B: "It guarantees future income", C: "It determines the customer's preferred bank branch", D: "It replaces identity verification" },
    correct_option: "A",
    explanation: "Repayment history helps lenders assess how the borrower has managed previous credit obligations.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Credit Card Operations",
    question_text: "What is a credit card balance transfer?",
    options: { A: "Moving outstanding card debt from one card to another under an offered facility", B: "Transferring reward points to a bank account", C: "Converting a savings account into a loan", D: "Moving cash between two ATMs" },
    correct_option: "A",
    explanation: "A balance transfer moves eligible outstanding debt to another credit card, subject to fees and terms.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Operations",
    question_text: "What is a credit card overlimit transaction?",
    options: { A: "A transaction that takes the outstanding balance beyond the assigned credit limit", B: "A transaction below the minimum amount", C: "A transaction made using a debit card", D: "A transaction that earns no reward points" },
    correct_option: "A",
    explanation: "An overlimit transaction exceeds the assigned credit limit and is subject to issuer policy and applicable consent requirements.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Operations",
    question_text: "What is a supplementary credit card?",
    options: { A: "An additional card issued under a primary cardholder's account", B: "A card issued without any linked account", C: "A card used only by bank employees", D: "A card that has no transaction limit" },
    correct_option: "A",
    explanation: "A supplementary card allows an additional user to transact under the primary card account, subject to issuer terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Operations",
    question_text: "What is a credit card statement balance?",
    options: { A: "The total amount outstanding as shown on a particular billing statement", B: "The customer's total annual salary", C: "The amount of reward points earned", D: "The unused amount in a savings account" },
    correct_option: "A",
    explanation: "Statement balance is the amount billed for the statement period before subsequent payments or adjustments.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Operations",
    question_text: "What does a minimum amount due on a credit card represent?",
    options: { A: "The minimum payment required by the due date to avoid being treated as unpaid under the card terms", B: "The entire outstanding balance in every case", C: "The annual card fee only", D: "The maximum amount that can be spent" },
    correct_option: "A",
    explanation: "Paying only the minimum amount due may leave a balance that attracts interest and takes longer to repay.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Operations",
    question_text: "What is an EMI conversion on a credit card?",
    options: { A: "Converting an eligible purchase or balance into instalments", B: "Cancelling the card account automatically", C: "Converting reward points into a credit limit", D: "Changing a credit card into a debit card" },
    correct_option: "A",
    explanation: "Eligible card transactions may be converted into instalments subject to interest, fees and issuer terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Operations",
    question_text: "A customer spends Rs. 15,000 on a credit card and receives a refund of Rs. 4,000. What is the net purchase amount after the refund?",
    options: { A: "Rs. 9,000", B: "Rs. 10,000", C: "Rs. 11,000", D: "Rs. 12,000" },
    correct_option: "C",
    explanation: "Rs. 15,000 minus Rs. 4,000 equals Rs. 11,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Operations",
    question_text: "What should a customer do if a credit card is lost?",
    options: { A: "Immediately report it to the issuer and request blocking through an official channel", B: "Wait until the next billing statement", C: "Share the PIN with friends", D: "Continue using the lost card" },
    correct_option: "A",
    explanation: "Prompt reporting and blocking reduce the risk of unauthorized card usage.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is a contactless card payment?",
    options: { A: "A payment made by tapping a supported card near a compatible terminal", B: "A payment made only through a paper cheque", C: "A payment requiring the card to be mailed to the merchant", D: "A cash deposit into a fixed deposit" },
    correct_option: "A",
    explanation: "Contactless payments use near-field communication or another supported contactless technology.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What does NFC stand for?",
    options: { A: "Near Field Communication", B: "National Finance Council", C: "New Fund Collection", D: "Network Fee Calculation" },
    correct_option: "A",
    explanation: "NFC is a short-range wireless communication technology used in contactless payments.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is a QR code payment?",
    options: { A: "A payment initiated by scanning a machine-readable code containing payment information", B: "A payment made only through a cheque book", C: "A payment requiring a bank passbook", D: "A payment that automatically approves a loan" },
    correct_option: "A",
    explanation: "QR codes can carry payment details that a supported application reads to initiate a transaction.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is a payment aggregator?",
    options: { A: "A service provider that enables merchants to accept payments through multiple payment methods", B: "A company that issues driving licences", C: "A bank employee who approves leave", D: "A service that calculates employee salaries" },
    correct_option: "A",
    explanation: "Payment aggregators facilitate merchant payment acceptance through supported payment methods.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is a recurring payment mandate?",
    options: { A: "An authorization for eligible payments to be collected automatically according to agreed terms", B: "A one-time cash withdrawal receipt", C: "A request to cancel a bank account", D: "A credit card reward voucher" },
    correct_option: "A",
    explanation: "A recurring mandate authorizes payments at specified intervals or under specified conditions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is an e-mandate?",
    options: { A: "An electronic authorization for recurring payments or collections", B: "A physical cheque issued by a customer", C: "A bank's annual financial report", D: "A debit card replacement form" },
    correct_option: "A",
    explanation: "An e-mandate records authorization electronically for eligible recurring transactions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Customer Relationship Management",
    question_text: "What is customer segmentation?",
    options: { A: "Dividing customers into groups based on relevant characteristics or needs", B: "Giving every customer an identical product without assessment", C: "Closing accounts by customer age", D: "Randomly assigning bank charges" },
    correct_option: "A",
    explanation: "Segmentation helps organizations understand customer groups and communicate relevant offerings.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Customer Relationship Management",
    question_text: "What is customer lifetime value?",
    options: { A: "An estimate of the value a customer may generate over the relationship with a business", B: "The number of days a bank account remains open", C: "The customer's current credit card balance", D: "The amount of a single transaction" },
    correct_option: "A",
    explanation: "Customer lifetime value estimates the economic value of a customer relationship over time.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Customer Relationship Management",
    question_text: "What is a service-level agreement?",
    options: { A: "An agreement defining expected service standards and responsibilities", B: "A document showing a customer's credit score", C: "A bank's fixed deposit receipt", D: "A merchant's daily sales invoice" },
    correct_option: "A",
    explanation: "An SLA defines service expectations such as response times, availability or resolution targets.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Customer Relationship Management",
    question_text: "What is first-call resolution?",
    options: { A: "Resolving a customer's issue during the first interaction without requiring follow-up", B: "Transferring every call to another department", C: "Ending a call before understanding the issue", D: "Calling a customer for the first time in a sales campaign" },
    correct_option: "A",
    explanation: "First-call resolution measures how often customer issues are resolved in the initial contact.",
    difficulty: "MEDIUM"
  },
    {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a recurring deposit?",
    options: { A: "An account where a fixed amount is deposited at regular intervals for a specified tenure", B: "An account used only for cash withdrawals", C: "A credit card repayment facility", D: "A loan without repayment terms" },
    correct_option: "A",
    explanation: "A recurring deposit helps customers save regularly through periodic deposits.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a sweep-in facility?",
    options: { A: "A facility that transfers excess savings balance into a linked deposit under specified conditions", B: "A facility that automatically closes every account", C: "A method of withdrawing cash without a card", D: "A method of cancelling a loan" },
    correct_option: "A",
    explanation: "Sweep facilities link savings or current accounts with deposits to manage surplus funds according to product terms.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a tax-saving fixed deposit?",
    options: { A: "An eligible fixed deposit that may qualify for a tax deduction under applicable tax provisions", B: "A deposit that guarantees tax exemption on all income", C: "A deposit that can always be withdrawn immediately without conditions", D: "A deposit that has no lock-in period" },
    correct_option: "A",
    explanation: "Eligible tax-saving deposits may qualify for deductions subject to applicable tax rules and lock-in conditions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a recurring deposit maturity amount?",
    options: { A: "The principal deposited plus applicable interest at maturity", B: "Only the first monthly deposit", C: "The customer's annual salary", D: "The bank's total profit" },
    correct_option: "A",
    explanation: "The maturity amount generally includes accumulated deposits and interest according to the deposit terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a loan against a fixed deposit?",
    options: { A: "A borrowing facility secured by an existing fixed deposit", B: "A loan that automatically cancels the fixed deposit", C: "A credit card reward programme", D: "A loan given without any repayment obligation" },
    correct_option: "A",
    explanation: "Banks may provide credit against a fixed deposit while retaining it as security under agreed terms.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a home loan?",
    options: { A: "A loan generally used to purchase, construct or renovate residential property", B: "A loan used only to purchase shares", C: "A facility for transferring reward points", D: "A type of savings account" },
    correct_option: "A",
    explanation: "Home loans finance eligible residential property purchases, construction or related purposes.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is an education loan?",
    options: { A: "A loan intended to finance eligible education-related expenses", B: "A loan used only for buying commercial property", C: "A savings account for school employees", D: "A credit card reward scheme" },
    correct_option: "A",
    explanation: "Education loans may cover eligible tuition, living and other approved education expenses.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a personal loan?",
    options: { A: "A loan generally provided to an individual without specific asset collateral", B: "A loan secured only by commercial property", C: "A fixed deposit held jointly by two banks", D: "A business current account" },
    correct_option: "A",
    explanation: "Personal loans are generally unsecured and are assessed based on eligibility and repayment capacity.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a loan top-up?",
    options: { A: "Additional borrowing provided over an existing eligible loan", B: "A refund of all loan instalments", C: "A reduction in the original loan amount without repayment", D: "A new savings account" },
    correct_option: "A",
    explanation: "A top-up loan provides additional funds to an eligible existing borrower subject to lender assessment.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A customer invests Rs. 50,000 at a simple annual interest rate of 6%. What is the interest for two years?",
    options: { A: "Rs. 3,000", B: "Rs. 5,000", C: "Rs. 6,000", D: "Rs. 8,000" },
    correct_option: "C",
    explanation: "Simple interest equals Rs. 50,000 multiplied by 6% multiplied by 2 years, giving Rs. 6,000.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A customer has Rs. 80,000 in an account and spends Rs. 18,500. What is the remaining balance, assuming no other transactions?",
    options: { A: "Rs. 60,500", B: "Rs. 61,500", C: "Rs. 62,500", D: "Rs. 63,500" },
    correct_option: "B",
    explanation: "Rs. 80,000 minus Rs. 18,500 equals Rs. 61,500.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A customer pays 25% of a Rs. 40,000 outstanding amount. How much do they pay?",
    options: { A: "Rs. 5,000", B: "Rs. 8,000", C: "Rs. 10,000", D: "Rs. 12,000" },
    correct_option: "C",
    explanation: "Twenty-five percent of Rs. 40,000 is Rs. 10,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A merchant sells 40 products at Rs. 500 each. What is the total sales value?",
    options: { A: "Rs. 15,000", B: "Rs. 18,000", C: "Rs. 20,000", D: "Rs. 25,000" },
    correct_option: "C",
    explanation: "40 multiplied by Rs. 500 equals Rs. 20,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A sales executive converts 15 out of 60 leads. What is the conversion rate?",
    options: { A: "15%", B: "20%", C: "25%", D: "30%" },
    correct_option: "C",
    explanation: "15 divided by 60 multiplied by 100 equals 25%.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales",
    question_text: "What is a sales pipeline?",
    options: { A: "A structured view of prospects and their progress through sales stages", B: "A list of closed bank accounts", C: "A register of ATM withdrawals", D: "A list of employee leave balances" },
    correct_option: "A",
    explanation: "A sales pipeline tracks prospects from initial contact through conversion or closure.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales",
    question_text: "What is a follow-up call in banking sales?",
    options: { A: "A subsequent call to continue communication with a prospect or customer", B: "A call made only to collect a PIN", C: "A call to block every customer account", D: "A call made without recording customer preferences" },
    correct_option: "A",
    explanation: "Follow-up calls help answer questions and continue a sales or service conversation appropriately.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales",
    question_text: "What is a sales target?",
    options: { A: "A defined performance goal for sales activity or results", B: "A customer's bank account balance", C: "A fixed deposit maturity date", D: "A bank's statutory reserve" },
    correct_option: "A",
    explanation: "A sales target sets a measurable goal for an individual or team over a period.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales",
    question_text: "What should a sales executive do if a customer is not eligible for a financial product?",
    options: { A: "Explain the eligibility outcome honestly and avoid making false promises", B: "Promise approval regardless of policy", C: "Change the customer's documents", D: "Submit an application using another person's details" },
    correct_option: "A",
    explanation: "Sales staff must communicate eligibility honestly and never misrepresent customer information.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does IFSC stand for?",
    options: { A: "Indian Financial System Code", B: "International Fund Security Code", C: "Indian Finance Service Council", D: "Internal Financial Settlement Certificate" },
    correct_option: "A",
    explanation: "IFSC identifies bank branches participating in electronic fund transfer systems in India.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does MICR stand for?",
    options: { A: "Magnetic Ink Character Recognition", B: "Money Identification and Credit Record", C: "Monthly Interest Calculation Report", D: "Merchant Information and Customer Register" },
    correct_option: "A",
    explanation: "MICR technology uses magnetic ink characters to help process and identify cheques.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does ECS stand for in banking?",
    options: { A: "Electronic Clearing Service", B: "External Credit Security", C: "Electronic Customer Statement", D: "Emergency Cash System" },
    correct_option: "A",
    explanation: "ECS was an electronic payment and collection mechanism used for bulk and recurring transactions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does NACH stand for?",
    options: { A: "National Automated Clearing House", B: "National Account Credit Hub", C: "New Automated Cash Handling", D: "National Association of Credit Holders" },
    correct_option: "A",
    explanation: "NACH is an NPCI-operated system that supports bulk and recurring interbank transactions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does NEFT stand for?",
    options: { A: "National Electronic Funds Transfer", B: "National Exchange Finance Transaction", C: "New Electronic Fund Technology", D: "National Easy Financial Transfer" },
    correct_option: "A",
    explanation: "NEFT is an electronic system for transferring funds between participating bank accounts.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does RTGS stand for?",
    options: { A: "Real Time Gross Settlement", B: "Rapid Transfer Guarantee Service", C: "Retail Transaction Gateway System", D: "Real Transfer General Scheme" },
    correct_option: "A",
    explanation: "RTGS settles eligible fund transfers individually in real time on a gross basis.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does IMPS stand for?",
    options: { A: "Immediate Payment Service", B: "Indian Money Processing System", C: "Instant Merchant Protection Service", D: "International Mobile Payment Standard" },
    correct_option: "A",
    explanation: "IMPS enables immediate interbank electronic fund transfers through supported channels.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does POS stand for in card payments?",
    options: { A: "Point of Sale", B: "Payment of Savings", C: "Proof of Security", D: "Personal Online Statement" },
    correct_option: "A",
    explanation: "A POS terminal allows merchants to accept electronic payments at the point of sale.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does MDR stand for in merchant payments?",
    options: { A: "Merchant Discount Rate", B: "Monthly Deposit Return", C: "Money Distribution Record", D: "Merchant Data Register" },
    correct_option: "A",
    explanation: "MDR refers to a merchant discount rate or fee associated with certain payment transactions, subject to applicable rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does APR stand for in credit?",
    options: { A: "Annual Percentage Rate", B: "Account Payment Record", C: "Applied Principal Ratio", D: "Annual Processing Receipt" },
    correct_option: "A",
    explanation: "APR expresses the annualized cost of borrowing, subject to the applicable calculation method.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does DPD mean in loan repayment records?",
    options: { A: "Days Past Due", B: "Deposit Payment Date", C: "Daily Payment Details", D: "Direct Processing Document" },
    correct_option: "A",
    explanation: "DPD indicates how many days a payment has remained overdue.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does NPA stand for in banking?",
    options: { A: "Non-Performing Asset", B: "National Payment Account", C: "New Personal Advance", D: "Net Profit Allocation" },
    correct_option: "A",
    explanation: "NPA refers to a loan or advance classified as non-performing under applicable regulatory norms.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does CASA stand for?",
    options: { A: "Current Account Savings Account", B: "Credit Account Security Arrangement", C: "Cash Allocation and Settlement Authority", D: "Customer Account Service Agreement" },
    correct_option: "A",
    explanation: "CASA refers to current and savings account deposits held with a bank.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Abbreviations",
    question_text: "What does LTV stand for in lending?",
    options: { A: "Loan-to-Value", B: "Long-Term Verification", C: "Liability Transfer Value", D: "Loan Transaction Voucher" },
    correct_option: "A",
    explanation: "LTV compares the loan amount with the value of the asset used as security.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is the primary role of the Reserve Bank of India?",
    options: { A: "Regulating the monetary system and supervising specified financial institutions", B: "Issuing driving licences", C: "Managing all private company payrolls", D: "Setting prices for every retail product" },
    correct_option: "A",
    explanation: "The RBI is India's central bank and performs monetary, regulatory and supervisory functions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is a bank deposit insurance scheme in India?",
    options: { A: "Protection of eligible deposits up to the applicable insured limit under DICGC rules", B: "A guarantee that every investment will earn a profit", C: "Insurance for all credit card purchases without conditions", D: "A scheme that removes every loan obligation" },
    correct_option: "A",
    explanation: "DICGC insures eligible bank deposits up to the prescribed limit, subject to its rules and conditions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is the purpose of a bank's grievance redressal mechanism?",
    options: { A: "To receive, investigate and resolve customer complaints", B: "To increase every customer's credit limit", C: "To approve all loan applications automatically", D: "To prevent customers from contacting the bank" },
    correct_option: "A",
    explanation: "Grievance redressal provides a formal process for handling customer complaints and service issues.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is the purpose of the RBI Integrated Ombudsman Scheme?",
    options: { A: "To provide a complaint resolution mechanism for eligible complaints against regulated entities", B: "To issue credit cards directly to every citizen", C: "To guarantee approval of personal loans", D: "To replace all bank branches with ATMs" },
    correct_option: "A",
    explanation: "The scheme provides an integrated framework for resolving eligible customer complaints against covered regulated entities.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "Why should a bank employee never ask a customer to disclose their OTP?",
    options: { A: "An OTP is a confidential authentication factor that must not be shared", B: "An OTP is the customer's account number", C: "An OTP is publicly available information", D: "An OTP is used only to calculate interest" },
    correct_option: "A",
    explanation: "Customers should never disclose OTPs, PINs or passwords, including to people claiming to represent a bank.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is the main purpose of the Prevention of Money Laundering Act (PMLA)?",
    options: { A: "To prevent money laundering and provide for confiscation of property involved in it", B: "To regulate employee attendance", C: "To calculate credit card reward points", D: "To determine savings account interest rates" },
    correct_option: "A",
    explanation: "PMLA provides the legal framework for preventing money laundering and dealing with proceeds of crime.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is the purpose of customer due diligence (CDD)?",
    options: { A: "To identify and verify customers and understand the purpose of their relationship", B: "To guarantee loan approval", C: "To increase every customer's credit limit", D: "To issue reward points automatically" },
    correct_option: "A",
    explanation: "CDD helps regulated entities understand customer identity, risk and the nature of the business relationship.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is a politically exposed person (PEP) in banking compliance?",
    options: { A: "An individual entrusted with a prominent public function, as defined under applicable rules", B: "Any person who owns a credit card", C: "Any customer who uses internet banking", D: "A person employed by a private retail shop" },
    correct_option: "A",
    explanation: "PEPs may require enhanced due diligence because of the potential risks associated with their public positions.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "What is enhanced due diligence (EDD)?",
    options: { A: "Additional checks applied to customers or relationships presenting higher risk", B: "A process for increasing ATM withdrawal limits", C: "A method for issuing duplicate debit cards", D: "A process for calculating fixed deposit interest" },
    correct_option: "A",
    explanation: "EDD involves additional scrutiny and verification where the assessed risk requires it.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulations",
    question_text: "Why must customer KYC documents be handled securely?",
    options: { A: "They contain personal and financial information that must be protected", B: "They are public documents that anyone can distribute", C: "They are used only for advertising", D: "They do not contain confidential information" },
    correct_option: "A",
    explanation: "Secure handling protects customer privacy and reduces identity theft and data misuse risks.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking Security",
    question_text: "What is a phishing attack?",
    options: { A: "A fraudulent attempt to obtain sensitive information by pretending to be trustworthy", B: "A legitimate bank interest calculation", C: "A method of printing account statements", D: "A process for opening a fixed deposit" },
    correct_option: "A",
    explanation: "Phishing commonly uses fake messages, websites or calls to steal credentials and financial information.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking Security",
    question_text: "What is a SIM-swap fraud?",
    options: { A: "Fraud in which a criminal obtains control of a victim's mobile number through a replacement SIM", B: "A customer changing a mobile phone case", C: "A bank replacing an expired debit card", D: "A customer updating an email address" },
    correct_option: "A",
    explanation: "SIM-swap fraud can allow criminals to receive messages and authentication codes intended for the victim.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking Security",
    question_text: "What should a customer do after receiving an unexpected request to install a remote-access application from someone claiming to be bank staff?",
    options: { A: "Avoid installing it and verify the request through official bank channels", B: "Install it and share the access code", C: "Share banking passwords with the caller", D: "Disable all account alerts" },
    correct_option: "A",
    explanation: "Fraudsters may misuse remote-access applications to view or control a customer's device.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking Security",
    question_text: "What is two-factor authentication (2FA)?",
    options: { A: "Authentication using two different factors to verify identity", B: "Using two bank accounts for one payment", C: "Entering the same password twice", D: "Making two transactions at the same time" },
    correct_option: "A",
    explanation: "2FA combines two different authentication factors, such as something the user knows and something they possess.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking Security",
    question_text: "Why should customers enable transaction alerts?",
    options: { A: "To receive notifications and identify potentially unauthorized transactions promptly", B: "To automatically increase their credit score", C: "To avoid all transaction charges", D: "To guarantee loan approval" },
    correct_option: "A",
    explanation: "Transaction alerts help customers monitor account activity and report suspicious transactions quickly.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "Before recommending a credit card, what should a sales executive understand?",
    options: { A: "The customer's spending needs, eligibility and ability to manage repayments", B: "Only the customer's preferred card colour", C: "The customer's social media password", D: "Only the number of contacts in the customer's phone" },
    correct_option: "A",
    explanation: "Responsible product recommendations should consider customer needs, eligibility and repayment capacity.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "A customer asks whether a credit card has an annual fee. What should the executive do?",
    options: { A: "Explain the applicable fee, waiver conditions and terms accurately", B: "Say that every card is permanently free", C: "Avoid answering the question", D: "Promise a waiver without checking the offer" },
    correct_option: "A",
    explanation: "Fee information and waiver conditions should be communicated transparently using the applicable product terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "What is an objection in a sales conversation?",
    options: { A: "A concern or reason given by a prospect for hesitating to purchase", B: "A confirmed transaction receipt", C: "A customer's bank statement", D: "A mandatory KYC document" },
    correct_option: "A",
    explanation: "Sales objections are customer concerns that should be understood and addressed honestly.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "A prospect says they already have a credit card. What is the most appropriate response?",
    options: { A: "Understand their current needs and explain any genuinely relevant differences", B: "Tell them their existing card is invalid", C: "Submit a new application without permission", D: "Guarantee approval for another card" },
    correct_option: "A",
    explanation: "A responsible executive should understand the customer's needs rather than pressure them into another application.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "What is an eligible pre-approved credit card offer?",
    options: { A: "An offer based on an issuer's preliminary assessment that remains subject to applicable conditions and verification", B: "A guarantee that no verification will ever be required", C: "A card that has already been activated without customer consent", D: "An offer available to every person without eligibility checks" },
    correct_option: "A",
    explanation: "Pre-approved offers remain subject to the issuer's terms, verification and other applicable requirements.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is the difference between a debit card and a credit card?",
    options: { A: "A debit card generally uses funds from a linked account, while a credit card provides a borrowing facility", B: "Both cards always use the same source of funds", C: "A debit card is always a loan product", D: "A credit card can only be used at ATMs" },
    correct_option: "A",
    explanation: "Debit card transactions generally draw from available account funds, whereas credit card transactions use an approved credit facility.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is compound interest?",
    options: { A: "Interest calculated on principal and accumulated interest", B: "Interest calculated only on the original principal in every period", C: "A fixed bank service charge", D: "A penalty for delayed card payments" },
    correct_option: "A",
    explanation: "Compound interest allows interest earned in earlier periods to become part of the amount on which later interest is calculated.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What does liquidity mean in finance?",
    options: { A: "How easily an asset can be converted into cash without significant loss of value", B: "The total number of bank employees", C: "The annual fee charged on a credit card", D: "The number of transactions made through an ATM" },
    correct_option: "A",
    explanation: "Liquidity describes how readily an asset can be converted into cash.",
    difficulty: "MEDIUM"
  },
    {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is the difference between a secured loan and an unsecured loan?",
    options: { A: "A secured loan is backed by collateral, while an unsecured loan generally is not", B: "An unsecured loan always has a lower interest rate", C: "A secured loan never requires repayment", D: "Both terms mean exactly the same thing" },
    correct_option: "A",
    explanation: "Secured loans are backed by an asset or other accepted security, while unsecured loans generally rely on creditworthiness and repayment capacity.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is the principal amount of a loan?",
    options: { A: "The original amount borrowed, excluding interest and other charges", B: "Only the interest paid during the loan", C: "The late payment penalty", D: "The total annual income of the borrower" },
    correct_option: "A",
    explanation: "Principal is the amount initially borrowed or the remaining loan amount before interest and charges.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is an amortization schedule?",
    options: { A: "A schedule showing how loan repayments are allocated between principal and interest", B: "A list of credit card reward partners", C: "A record of ATM cash withdrawals only", D: "A schedule of bank employee holidays" },
    correct_option: "A",
    explanation: "An amortization schedule shows the repayment breakdown and outstanding loan balance over time.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What is a grace period on a credit card?",
    options: { A: "A period during which eligible purchases may avoid interest if the full statement balance is paid by the due date", B: "A period when every cash withdrawal is interest-free", C: "A period when the credit limit doubles", D: "A period when no repayment is ever required" },
    correct_option: "A",
    explanation: "The interest-free period generally depends on card terms and whether previous outstanding balances have been cleared.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Literacy",
    question_text: "What does debt-to-income ratio measure?",
    options: { A: "The relationship between a person's debt obligations and income", B: "The number of bank accounts owned by a person", C: "The amount of reward points earned annually", D: "The number of debit card transactions made monthly" },
    correct_option: "A",
    explanation: "Debt-to-income ratio helps assess how much of a person's income is committed to debt repayments.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A loan principal is Rs. 1,00,000 and the simple annual interest rate is 8%. What is the interest for one year?",
    options: { A: "Rs. 4,000", B: "Rs. 6,000", C: "Rs. 8,000", D: "Rs. 10,000" },
    correct_option: "C",
    explanation: "Rs. 1,00,000 multiplied by 8% equals Rs. 8,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A customer has a credit limit of Rs. 1,20,000 and has used Rs. 45,000. What is the available credit limit?",
    options: { A: "Rs. 65,000", B: "Rs. 70,000", C: "Rs. 75,000", D: "Rs. 85,000" },
    correct_option: "C",
    explanation: "Rs. 1,20,000 minus Rs. 45,000 equals Rs. 75,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A customer spends Rs. 24,000 and receives 5% cashback. How much cashback do they receive?",
    options: { A: "Rs. 800", B: "Rs. 1,000", C: "Rs. 1,200", D: "Rs. 1,500" },
    correct_option: "C",
    explanation: "Five percent of Rs. 24,000 is Rs. 1,200, assuming the full transaction qualifies.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A sales team has a monthly target of 200 applications and completes 150. What percentage of the target is achieved?",
    options: { A: "65%", B: "70%", C: "75%", D: "80%" },
    correct_option: "C",
    explanation: "150 divided by 200 multiplied by 100 equals 75%.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Calculations",
    question_text: "A product costs Rs. 2,000 and is offered at a 10% discount. What is the discounted price?",
    options: { A: "Rs. 1,700", B: "Rs. 1,750", C: "Rs. 1,800", D: "Rs. 1,900" },
    correct_option: "C",
    explanation: "Ten percent of Rs. 2,000 is Rs. 200. The discounted price is Rs. 1,800.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "What should an executive do when a customer reports an unauthorized transaction?",
    options: { A: "Guide the customer to immediately report it through official channels and follow the bank's dispute process", B: "Ignore the complaint", C: "Ask the customer to share their OTP", D: "Promise a refund without registering the complaint" },
    correct_option: "A",
    explanation: "Prompt reporting through official channels helps initiate the applicable fraud reporting and dispute process.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "What is active listening in customer service?",
    options: { A: "Paying attention, understanding the customer's concern and responding appropriately", B: "Interrupting the customer repeatedly", C: "Reading a sales script without listening", D: "Ending the conversation quickly" },
    correct_option: "A",
    explanation: "Active listening helps identify the customer's actual concern and provide an appropriate response.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "A customer is angry about an incorrect charge. What is the best initial response?",
    options: { A: "Listen calmly, acknowledge the concern and explain the complaint resolution process", B: "Argue with the customer", C: "Disconnect the call immediately", D: "Blame another department without checking" },
    correct_option: "A",
    explanation: "A calm and empathetic response helps establish trust while the issue is investigated.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "Why is it important to record customer complaints accurately?",
    options: { A: "To maintain a clear record for investigation, tracking and resolution", B: "To increase the customer's credit limit", C: "To avoid responding to the complaint", D: "To replace customer identity verification" },
    correct_option: "A",
    explanation: "Accurate complaint records support accountability, follow-up and effective resolution.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "What does turnaround time (TAT) mean in banking operations?",
    options: { A: "The time taken to complete a defined process or service request", B: "The total number of customers in a branch", C: "The interest earned on a fixed deposit", D: "The amount of a customer's credit limit" },
    correct_option: "A",
    explanation: "TAT measures the time required to complete a process, subject to its defined starting and ending points.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales",
    question_text: "What is lead qualification?",
    options: { A: "Assessing whether a prospect matches the target customer's requirements and eligibility", B: "Sending every prospect an application without checking", C: "Closing a lead before contacting the customer", D: "Assigning random account numbers to prospects" },
    correct_option: "A",
    explanation: "Lead qualification identifies prospects who may be suitable for a product or service.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales",
    question_text: "What is a conversion funnel?",
    options: { A: "A model showing the stages through which prospects move before becoming customers", B: "A tool for calculating loan interest", C: "A process for blocking debit cards", D: "A list of bank branch addresses" },
    correct_option: "A",
    explanation: "A conversion funnel helps teams understand prospect movement and drop-offs at different sales stages.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales",
    question_text: "What is customer retention?",
    options: { A: "The ability of a business to maintain relationships with existing customers", B: "The process of rejecting every new customer", C: "The process of closing inactive bank branches", D: "The act of increasing transaction fees" },
    correct_option: "A",
    explanation: "Customer retention focuses on maintaining customer relationships and reducing avoidable customer loss.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales",
    question_text: "What is a referral lead?",
    options: { A: "A prospective customer introduced by an existing customer or another source", B: "A customer whose account has been blocked", C: "A bank employee's salary record", D: "A rejected loan application" },
    correct_option: "A",
    explanation: "Referral leads come through recommendations or introductions from existing relationships or other sources.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales",
    question_text: "Which practice is most appropriate when explaining a financial product to a customer?",
    options: { A: "Explain benefits, charges, eligibility and important conditions clearly", B: "Discuss only benefits and hide charges", C: "Guarantee approval without checking eligibility", D: "Complete the application without customer consent" },
    correct_option: "A",
    explanation: "Transparent product communication supports informed customer decisions and responsible selling.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a credit card reward point?",
    options: { A: "A benefit earned on eligible transactions under the card's reward programme", B: "A cash deposit made into a savings account", C: "A mandatory loan repayment", D: "A bank account identification number" },
    correct_option: "A",
    explanation: "Reward points are benefits credited for eligible transactions according to the issuer's programme terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a fuel surcharge waiver on a credit card?",
    options: { A: "A benefit that waives an eligible fuel transaction surcharge under specified conditions", B: "A waiver of all fuel purchases", C: "A facility to withdraw unlimited cash at fuel stations", D: "A guarantee of free fuel for every cardholder" },
    correct_option: "A",
    explanation: "Fuel surcharge waivers are subject to card-specific eligibility, transaction limits and applicable terms.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is an annual fee waiver condition?",
    options: { A: "A spending or usage requirement that may qualify a cardholder for an annual fee waiver", B: "A condition that removes all card charges permanently", C: "A rule that cancels the customer's outstanding balance", D: "A facility that increases the credit limit automatically" },
    correct_option: "A",
    explanation: "Some cards waive annual fees when specified spending or other conditions are met.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a lounge access benefit on a credit card?",
    options: { A: "Access to eligible airport lounges subject to card conditions", B: "Free access to every hotel room", C: "Unlimited free flight tickets", D: "A facility for withdrawing cash at airports" },
    correct_option: "A",
    explanation: "Lounge access benefits depend on the card variant, participating lounges and applicable usage conditions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a credit card add-on benefit?",
    options: { A: "An additional feature or service provided with a card under its terms", B: "An automatic increase in every transaction amount", C: "A compulsory additional loan", D: "A replacement for KYC verification" },
    correct_option: "A",
    explanation: "Add-on benefits may include insurance, reward programmes or other services depending on the card.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a credit card billing address?",
    options: { A: "The address registered with the issuer for billing or account correspondence", B: "The address of the nearest ATM", C: "The merchant's warehouse address", D: "The address of the card manufacturing company" },
    correct_option: "A",
    explanation: "The billing address is associated with the cardholder's account and may be used for correspondence and verification.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a credit card transaction dispute?",
    options: { A: "A formal challenge raised by a cardholder regarding a transaction or charge", B: "A request to increase reward points", C: "A routine cash withdrawal", D: "An automatic credit limit enhancement" },
    correct_option: "A",
    explanation: "A cardholder may dispute an unfamiliar, incorrect or otherwise contested transaction through the issuer's process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a merchant category code (MCC)?",
    options: { A: "A code used to classify a merchant according to its business type", B: "A code that identifies a customer's ATM PIN", C: "A code used to calculate employee salaries", D: "A code that replaces a bank IFSC" },
    correct_option: "A",
    explanation: "MCCs classify merchants and may be relevant to transaction processing, reporting and card benefit eligibility.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Features",
    question_text: "What is a credit card chargeback?",
    options: { A: "A transaction reversal process initiated through the payment system after a valid dispute", B: "A guaranteed cash reward for every purchase", C: "A routine annual card fee", D: "A method of increasing the card limit" },
    correct_option: "A",
    explanation: "Chargebacks are handled through defined dispute procedures and are subject to applicable rules and evidence.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a bank reconciliation statement?",
    options: { A: "A statement explaining differences between a bank account's records and the bank statement", B: "A document showing employee attendance", C: "A list of customer credit card offers", D: "A statement of annual leave balances" },
    correct_option: "A",
    explanation: "Bank reconciliation identifies and explains differences between an organization's cash records and bank records.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a cancelled cheque commonly used for?",
    options: { A: "Providing bank account details for verification, such as account number and IFSC", B: "Withdrawing cash after cancellation", C: "Applying for a driving licence", D: "Increasing a credit card reward limit" },
    correct_option: "A",
    explanation: "A cancelled cheque can provide account details for verification and certain financial processes.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a demand draft?",
    options: { A: "A prepaid negotiable instrument issued by a bank directing payment to a named party", B: "A credit card statement", C: "A personal loan repayment reminder", D: "A digital wallet password" },
    correct_option: "A",
    explanation: "A demand draft is issued by a bank after receiving the required funds and is payable according to its terms.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a stop-payment instruction?",
    options: { A: "A request to the bank to stop payment of a specified cheque or eligible payment instruction", B: "A request to stop all customer salary payments permanently", C: "An instruction to close every bank account", D: "A request to increase a deposit interest rate" },
    correct_option: "A",
    explanation: "A stop-payment instruction asks the bank to prevent payment of a specified instrument, subject to timing and applicable rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a dormant bank account?",
    options: { A: "An account classified as inactive under applicable banking rules due to a specified period without customer-induced transactions", B: "An account that has unlimited credit", C: "An account that earns no interest under every circumstance", D: "An account used only for international transfers" },
    correct_option: "A",
    explanation: "Banks classify accounts as inoperative or dormant according to applicable rules and prescribed inactivity periods.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a bank nominee?",
    options: { A: "A person nominated to receive eligible account proceeds according to applicable rules", B: "A person who automatically becomes the account's joint holder", C: "A bank employee who approves every loan", D: "A merchant who processes card payments" },
    correct_option: "A",
    explanation: "Nomination facilitates settlement of eligible deposits or other assets according to applicable legal and banking procedures.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a joint bank account?",
    options: { A: "An account held by two or more individuals under agreed operating instructions", B: "An account that can only be used by a company", C: "An account without any account holder", D: "An account used only for credit card settlements" },
    correct_option: "A",
    explanation: "Joint accounts have multiple holders and operate according to the mandate selected at account opening.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a bank passbook?",
    options: { A: "A record of transactions and balances in a bank account", B: "A document used only to apply for a credit card", C: "A receipt for buying insurance", D: "A document that guarantees a loan" },
    correct_option: "A",
    explanation: "A passbook records account transactions and balances for the customer.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What does a cheque bounce mean?",
    options: { A: "A cheque is returned unpaid by the bank", B: "A cheque is successfully cleared", C: "A cheque is converted into a debit card", D: "A cheque is used to open a fixed deposit" },
    correct_option: "A",
    explanation: "A cheque may be returned unpaid for reasons such as insufficient funds or a technical defect.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a bank statement?",
    options: { A: "A record of transactions and balances in an account over a specified period", B: "A list of bank employee qualifications", C: "A document containing only loan advertisements", D: "A certificate of vehicle ownership" },
    correct_option: "A",
    explanation: "A bank statement provides a summary of account activity during a selected period.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "What is credit appraisal?",
    options: { A: "Evaluating a borrower's creditworthiness and repayment capacity before lending", B: "Calculating the number of bank branches", C: "Issuing reward points to cardholders", D: "Preparing employee attendance reports" },
    correct_option: "A",
    explanation: "Credit appraisal assesses income, existing obligations, credit history and other relevant factors.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "What is a credit bureau?",
    options: { A: "An organization that collects and maintains credit information and prepares credit reports", B: "A government office that issues passports", C: "A company that sells debit cards", D: "A bank department that calculates employee salaries" },
    correct_option: "A",
    explanation: "Credit bureaus maintain credit information and provide credit reports and scores under applicable rules.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "Which of the following can negatively affect a borrower's credit history?",
    options: { A: "Repeated missed loan or credit card payments", B: "Paying all dues on time", C: "Keeping accurate contact details", D: "Checking a statement regularly" },
    correct_option: "A",
    explanation: "Repeated late or missed payments can adversely affect credit history and creditworthiness.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "What is credit utilization ratio?",
    options: { A: "The percentage of available revolving credit that a customer has used", B: "The percentage of salary deposited into a savings account", C: "The ratio of bank branches to employees", D: "The percentage of loan applications approved by a bank" },
    correct_option: "A",
    explanation: "Credit utilization compares the outstanding revolving credit balance with the available credit limit.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "A customer has a credit card limit of Rs. 80,000 and an outstanding balance of Rs. 20,000. What is the credit utilization ratio?",
    options: { A: "15%", B: "20%", C: "25%", D: "40%" },
    correct_option: "C",
    explanation: "Rs. 20,000 divided by Rs. 80,000 multiplied by 100 equals 25%.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "What is a co-applicant in a loan?",
    options: { A: "A person who applies jointly with the primary applicant and shares obligations as per the loan agreement", B: "A bank employee who processes every loan", C: "A person who only receives marketing messages", D: "A merchant who accepts card payments" },
    correct_option: "A",
    explanation: "A co-applicant participates in a joint loan application and may share repayment responsibility under the agreement.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "What is a guarantor in lending?",
    options: { A: "A person who agrees to meet specified obligations if the borrower fails to do so", B: "A person who automatically receives the loan amount", C: "A customer who only checks the loan interest rate", D: "A bank employee who issues account statements" },
    correct_option: "A",
    explanation: "A guarantor undertakes obligations under the guarantee agreement if the borrower defaults.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "What does loan delinquency mean?",
    options: { A: "Failure to make a required loan payment by its due date", B: "Successful repayment of every instalment", C: "Approval of a new credit card", D: "Opening a savings account" },
    correct_option: "A",
    explanation: "Delinquency refers to overdue payments and is tracked according to the lender's policies and applicable rules.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "What is a write-off in banking?",
    options: { A: "An accounting treatment that removes an asset from the books, without automatically extinguishing the borrower's liability", B: "A guarantee that a loan is forgiven", C: "A process that increases a customer's credit limit", D: "A refund of all interest paid by a borrower" },
    correct_option: "A",
    explanation: "A write-off is an accounting action and does not by itself mean that the outstanding debt is legally waived.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Credit Risk Management",
    question_text: "What is loan restructuring?",
    options: { A: "Changing loan repayment terms under an approved arrangement", B: "Automatically cancelling all loan obligations", C: "Issuing a replacement debit card", D: "Converting a savings account into a current account" },
    correct_option: "A",
    explanation: "Restructuring may modify terms such as repayment schedules or interest arrangements under applicable policy.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Security",
    question_text: "What is card skimming?",
    options: { A: "Illegally capturing card information using a compromised payment device", B: "Checking a card's reward points", C: "Changing a card's billing address", D: "Paying a credit card bill online" },
    correct_option: "A",
    explanation: "Skimming devices can capture card information and may be used in payment card fraud.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Security",
    question_text: "What is card cloning?",
    options: { A: "Creating a counterfeit card using illegally obtained card data", B: "Issuing a supplementary card with consent", C: "Replacing an expired card through the issuer", D: "Changing a card's transaction limit" },
    correct_option: "A",
    explanation: "Card cloning involves copying card data to create a counterfeit payment card.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Security",
    question_text: "What is a CVV or CVC on a payment card?",
    options: { A: "A card security code used for certain card-not-present transactions", B: "The customer's bank account balance", C: "A code that reveals the customer's credit score", D: "The bank branch IFSC" },
    correct_option: "A",
    explanation: "CVV or CVC is a card security code and should not be disclosed to unauthorized persons.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Security",
    question_text: "Why should a customer avoid sharing their card PIN?",
    options: { A: "Someone else could misuse it to authorize transactions", B: "It automatically increases the card fee", C: "It reduces reward points", D: "It changes the billing cycle" },
    correct_option: "A",
    explanation: "A PIN is confidential authentication information and must be kept secure.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Security",
    question_text: "What is tokenization in card payments?",
    options: { A: "Replacing sensitive card details with a unique token for eligible transactions", B: "Printing card details on a public receipt", C: "Converting a credit card into cash", D: "Increasing the card's expiry date" },
    correct_option: "A",
    explanation: "Tokenization helps protect actual card details by using a substitute token for supported transactions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales Ethics",
    question_text: "What is mis-selling of a financial product?",
    options: { A: "Selling a product through misleading claims or without properly explaining its important terms", B: "Explaining product fees before application", C: "Checking customer eligibility carefully", D: "Providing accurate product information" },
    correct_option: "A",
    explanation: "Mis-selling occurs when products are sold using misleading information, unsuitable recommendations or inadequate disclosure.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales Ethics",
    question_text: "What should an executive do before submitting a customer's credit card application?",
    options: { A: "Obtain the customer's informed consent and verify the application details", B: "Submit it without informing the customer", C: "Use another person's identity documents", D: "Change the customer's income details to improve eligibility" },
    correct_option: "A",
    explanation: "Applications must be submitted with customer consent and accurate information.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales Ethics",
    question_text: "Why should a banking sales executive avoid guaranteeing loan approval?",
    options: { A: "Final approval depends on the lender's eligibility checks and credit assessment", B: "Every applicant is automatically approved", C: "Sales executives control all regulatory decisions", D: "Loan approval does not require customer information" },
    correct_option: "A",
    explanation: "Sales staff cannot guarantee approval when the final decision rests with the lender's assessment process.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales Ethics",
    question_text: "A customer asks an executive to alter income details on a loan application. What should the executive do?",
    options: { A: "Refuse to alter information and explain that accurate details are required", B: "Increase the income figure to secure approval", C: "Submit the application using a fabricated salary slip", D: "Ignore the customer's actual income" },
    correct_option: "A",
    explanation: "Knowingly submitting false financial information can constitute serious misconduct and create legal and financial risks.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales Ethics",
    question_text: "What is the purpose of a customer consent record?",
    options: { A: "To document that the customer authorized a specified action or use of information", B: "To guarantee that every application is approved", C: "To replace all identity verification", D: "To disclose the customer's PIN to the sales team" },
    correct_option: "A",
    explanation: "Consent records help establish what the customer agreed to and support accountability.",
    difficulty: "MEDIUM"
  },
    {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a salary account?",
    options: { A: "A bank account generally used by an employer to deposit an employee's salary", B: "An account used only for business loans", C: "An account that automatically provides unlimited credit", D: "An account used only for fixed deposits" },
    correct_option: "A",
    explanation: "Salary accounts are commonly opened through employer-bank arrangements for salary credits.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is an overdraft facility?",
    options: { A: "A facility allowing an eligible account holder to withdraw or spend beyond the available balance up to an approved limit", B: "A facility that permanently cancels account balances", C: "A type of fixed deposit with no maturity date", D: "A reward programme for debit card users" },
    correct_option: "A",
    explanation: "An overdraft provides short-term credit subject to an approved limit, interest and other terms.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a cash credit facility?",
    options: { A: "A working-capital borrowing facility generally provided to eligible businesses against approved security", B: "A cash reward given to every savings account holder", C: "A facility for converting reward points into currency", D: "A loan that never requires repayment" },
    correct_option: "A",
    explanation: "Cash credit is a working-capital facility that allows eligible borrowers to draw funds within an approved limit.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is working capital?",
    options: { A: "Funds used for the day-to-day operations of a business", B: "The total value of a customer's personal jewellery", C: "The annual interest earned on a fixed deposit", D: "The amount of a credit card annual fee" },
    correct_option: "A",
    explanation: "Working capital supports routine business expenses such as inventory, wages and operating costs.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a term loan?",
    options: { A: "A loan provided for a defined period and repaid according to an agreed schedule", B: "A bank account with unlimited withdrawals", C: "A credit card with no billing cycle", D: "A deposit that can never earn interest" },
    correct_option: "A",
    explanation: "Term loans have a defined tenure and repayment structure agreed between the lender and borrower.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a microfinance loan?",
    options: { A: "A relatively small loan designed to support eligible low-income individuals or micro-enterprises", B: "A loan issued only to multinational corporations", C: "A loan without any borrower assessment", D: "A facility used only for foreign currency exchange" },
    correct_option: "A",
    explanation: "Microfinance provides financial services, including relatively small loans, to eligible underserved customers.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a bank locker?",
    options: { A: "A secure storage facility provided by a bank to customers under agreed terms", B: "A digital wallet used for online payments", C: "A type of credit card repayment method", D: "An account used to receive salary" },
    correct_option: "A",
    explanation: "Bank lockers provide secure storage for valuables and documents subject to the bank's locker agreement and rules.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a bank guarantee?",
    options: { A: "An undertaking by a bank to pay a beneficiary if specified conditions are met", B: "A promise that every customer will earn a fixed profit", C: "A guarantee that a credit card will never be blocked", D: "A document that replaces a customer's identity proof" },
    correct_option: "A",
    explanation: "A bank guarantee provides financial assurance to a beneficiary subject to the guarantee's terms.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is a letter of credit?",
    options: { A: "A bank's undertaking to pay a beneficiary when specified documentary conditions are met", B: "A letter confirming a customer's savings account balance only", C: "A request for a new debit card PIN", D: "A document that automatically forgives a business loan" },
    correct_option: "A",
    explanation: "Letters of credit are commonly used in trade to reduce payment risk when specified conditions are fulfilled.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Products",
    question_text: "What is bancassurance?",
    options: { A: "Distribution of insurance products through banks or their permitted channels", B: "A system for transferring money between ATMs", C: "A method of calculating credit card interest", D: "A facility for opening a current account online" },
    correct_option: "A",
    explanation: "Bancassurance involves banks distributing insurance products in accordance with applicable regulations.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Indian Financial Institutions",
    question_text: "What does NABARD stand for?",
    options: { A: "National Bank for Agriculture and Rural Development", B: "National Association of Banking and Retail Deposits", C: "New Agricultural Bank and Reserve Department", D: "National Authority for Business and Retail Development" },
    correct_option: "A",
    explanation: "NABARD is a development financial institution focused on agriculture and rural development.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Indian Financial Institutions",
    question_text: "What does SIDBI stand for?",
    options: { A: "Small Industries Development Bank of India", B: "State Investment and Deposit Bank of India", C: "Small International Development Board of India", D: "Savings and Insurance Development Bank of India" },
    correct_option: "A",
    explanation: "SIDBI supports the development and financing of the micro, small and medium enterprise sector.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Indian Financial Institutions",
    question_text: "What is the primary role of SEBI?",
    options: { A: "Regulating the securities market and protecting investors' interests", B: "Managing all savings accounts in India", C: "Issuing currency notes", D: "Approving every personal loan" },
    correct_option: "A",
    explanation: "SEBI regulates India's securities market and works to protect investors and promote market development.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Indian Financial Institutions",
    question_text: "What does IRDAI regulate?",
    options: { A: "The insurance sector in India", B: "The railway network in India", C: "The country's currency supply", D: "All credit card billing cycles" },
    correct_option: "A",
    explanation: "IRDAI is the statutory regulator for the insurance sector in India.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Indian Financial Institutions",
    question_text: "What is the primary function of DICGC?",
    options: { A: "Providing deposit insurance for eligible bank deposits under applicable rules", B: "Issuing credit cards to all citizens", C: "Regulating stock exchanges", D: "Approving housing loans" },
    correct_option: "A",
    explanation: "DICGC provides deposit insurance within the prescribed coverage limit and conditions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is a mutual fund?",
    options: { A: "An investment vehicle that pools money from investors and invests according to its stated objectives", B: "A bank account that guarantees a fixed interest rate", C: "A type of debit card", D: "A loan issued by an ATM" },
    correct_option: "A",
    explanation: "Mutual funds pool investor money and invest in assets according to the scheme's objectives and risk profile.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What does SIP stand for in mutual fund investing?",
    options: { A: "Systematic Investment Plan", B: "Savings Insurance Policy", C: "Standard Interest Payment", D: "Secure Investment Product" },
    correct_option: "A",
    explanation: "A Systematic Investment Plan allows investors to invest a specified amount at regular intervals in a mutual fund scheme.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is a government security?",
    options: { A: "A debt instrument issued by the central or state government", B: "A private company's employee identity card", C: "A credit card reward certificate", D: "A bank's customer complaint register" },
    correct_option: "A",
    explanation: "Government securities are debt instruments issued by governments to raise funds.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is a bond?",
    options: { A: "A debt instrument through which an issuer borrows money from investors", B: "A document that confirms a debit card PIN", C: "A type of savings account passbook", D: "A certificate guaranteeing stock market profits" },
    correct_option: "A",
    explanation: "Bond investors lend money to an issuer in return for payments according to the bond's terms.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Markets",
    question_text: "What is diversification in investing?",
    options: { A: "Spreading investments across different assets to reduce concentration risk", B: "Investing all money in one company", C: "Borrowing money to increase every investment", D: "Keeping all funds in cash permanently" },
    correct_option: "A",
    explanation: "Diversification reduces reliance on a single investment, although it cannot eliminate all investment risk.",
    difficulty: "MEDIUM"
  },
    {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is internet banking?",
    options: { A: "Accessing banking services through a bank's website", B: "Using only physical cheques for payments", C: "A facility for storing cash at home", D: "A method of printing currency" },
    correct_option: "A",
    explanation: "Internet banking allows customers to access permitted banking services online.",
    difficulty: "EASY"
  },

  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What should a customer do after noticing an unauthorized digital banking transaction?",
    options: { A: "Immediately report it to the bank through official channels and follow the bank's security instructions", B: "Share the OTP with the caller who offers help", C: "Wait several months before reporting it", D: "Delete all transaction messages without contacting the bank" },
    correct_option: "A",
    explanation: "Prompt reporting through official channels helps the bank investigate and take appropriate action.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is phishing?",
    options: { A: "A fraudulent attempt to obtain sensitive information by pretending to be a trusted source", B: "A legitimate process for updating bank records", C: "A method of depositing cash at an ATM", D: "A type of fixed deposit" },
    correct_option: "A",
    explanation: "Phishing uses deceptive messages or websites to steal credentials and financial information.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What does a failed UPI transaction with money debited generally require?",
    options: { A: "Checking the transaction status and raising a complaint through the bank or payment app if the amount is not reversed", B: "Sharing the UPI PIN with customer support", C: "Paying an unknown person to reverse it", D: "Ignoring the transaction permanently" },
    correct_option: "A",
    explanation: "Customers should verify the transaction status and use official dispute or complaint channels.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "Before submitting a credit card application, what should a sales representative verify?",
    options: { A: "That the applicant understands the product and has provided accurate information and required consent", B: "That the applicant has shared their banking password", C: "That all income details have been increased to improve approval chances", D: "That the application is submitted without the applicant's knowledge" },
    correct_option: "A",
    explanation: "Applications must contain accurate information and be submitted with informed customer consent.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "A customer asks whether a credit card has an annual fee. What should the representative do?",
    options: { A: "Explain the applicable fee and any waiver conditions accurately", B: "Say every card is permanently free without checking", C: "Avoid answering and submit the application", D: "Promise a waiver that has not been authorized" },
    correct_option: "A",
    explanation: "Representatives should communicate fees and waiver conditions accurately using approved product information.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "What is the best response when a customer does not want a credit card?",
    options: { A: "Respect the decision and do not submit an application without consent", B: "Submit the application using previously collected details", C: "Tell the customer that refusal will damage their bank account", D: "Apply using another person's identity" },
    correct_option: "A",
    explanation: "A credit card application requires the applicant's informed consent.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "Why should a representative explain the minimum amount due carefully?",
    options: { A: "Because paying only the minimum may leave an outstanding balance that attracts interest", B: "Because it always clears the full outstanding balance", C: "Because it permanently removes all card fees", D: "Because it automatically increases the credit limit" },
    correct_option: "A",
    explanation: "The minimum amount due is not the same as the total amount due; unpaid balances may attract interest.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "A customer asks whether credit card approval is guaranteed after applying. What is the correct answer?",
    options: { A: "Approval is subject to the issuer's eligibility checks and assessment", B: "Every application is automatically approved", C: "Approval depends only on the sales representative", D: "Approval is guaranteed if the customer pays an agent" },
    correct_option: "A",
    explanation: "The card issuer makes the final decision based on its eligibility and risk assessment.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Card Sales",
    question_text: "What should a representative do if an applicant's income information appears inconsistent?",
    options: { A: "Seek clarification and follow the prescribed verification process without altering the information", B: "Change the income to a higher amount", C: "Ignore the discrepancy and submit the application", D: "Use another applicant's salary details" },
    correct_option: "A",
    explanation: "Applicant information must remain accurate and must be verified according to the prescribed process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer has an outstanding credit card balance of Rs. 12,000 and pays Rs. 5,000. Ignoring new transactions, fees and interest, what is the remaining balance?",
    options: { A: "Rs. 5,000", B: "Rs. 7,000", C: "Rs. 12,000", D: "Rs. 17,000" },
    correct_option: "B",
    explanation: "Remaining balance = Rs. 12,000 - Rs. 5,000 = Rs. 7,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer spends Rs. 8,000 on a card with a credit limit of Rs. 40,000. What is the credit utilization ratio, ignoring other outstanding amounts?",
    options: { A: "10%", B: "20%", C: "40%", D: "80%" },
    correct_option: "B",
    explanation: "Utilization = (Rs. 8,000 / Rs. 40,000) x 100 = 20%.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A bank offers a simple annual interest rate of 10% on a principal of Rs. 20,000. What is the interest for one year?",
    options: { A: "Rs. 1,000", B: "Rs. 2,000", C: "Rs. 3,000", D: "Rs. 4,000" },
    correct_option: "B",
    explanation: "Simple interest = Principal x Rate x Time / 100 = Rs. 20,000 x 10 x 1 / 100 = Rs. 2,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer has a monthly income of Rs. 30,000 and existing monthly loan obligations of Rs. 9,000. What percentage of income goes toward these obligations?",
    options: { A: "20%", B: "25%", C: "30%", D: "40%" },
    correct_option: "C",
    explanation: "Obligation ratio = (Rs. 9,000 / Rs. 30,000) x 100 = 30%.",
    difficulty: "MEDIUM"
  },
    {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer has a credit card limit of Rs. 50,000 and an outstanding balance of Rs. 15,000. What is the available credit limit, ignoring pending transactions?",
    options: { A: "Rs. 15,000", B: "Rs. 25,000", C: "Rs. 35,000", D: "Rs. 50,000" },
    correct_option: "C",
    explanation: "Available limit = Rs. 50,000 - Rs. 15,000 = Rs. 35,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer pays Rs. 4,000 against a credit card bill of Rs. 10,000. What percentage of the bill has been paid?",
    options: { A: "20%", B: "30%", C: "40%", D: "60%" },
    correct_option: "C",
    explanation: "Percentage paid = (Rs. 4,000 / Rs. 10,000) x 100 = 40%.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer deposits Rs. 25,000 in an account and later withdraws Rs. 7,500. What is the remaining amount, ignoring interest and other transactions?",
    options: { A: "Rs. 15,000", B: "Rs. 17,500", C: "Rs. 18,500", D: "Rs. 32,500" },
    correct_option: "B",
    explanation: "Remaining amount = Rs. 25,000 - Rs. 7,500 = Rs. 17,500.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer spends Rs. 6,000 on groceries and Rs. 4,000 on fuel using a credit card. What is the total spending?",
    options: { A: "Rs. 8,000", B: "Rs. 9,000", C: "Rs. 10,000", D: "Rs. 12,000" },
    correct_option: "C",
    explanation: "Total spending = Rs. 6,000 + Rs. 4,000 = Rs. 10,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A bank charges a processing fee of 2% on a loan amount of Rs. 1,00,000. What is the processing fee?",
    options: { A: "Rs. 500", B: "Rs. 1,000", C: "Rs. 2,000", D: "Rs. 5,000" },
    correct_option: "C",
    explanation: "Processing fee = Rs. 1,00,000 x 2 / 100 = Rs. 2,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer has a monthly income of Rs. 40,000 and spends Rs. 10,000 on rent. What percentage of monthly income is spent on rent?",
    options: { A: "15%", B: "20%", C: "25%", D: "30%" },
    correct_option: "C",
    explanation: "Rent percentage = (Rs. 10,000 / Rs. 40,000) x 100 = 25%.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer has a loan outstanding of Rs. 80,000 and repays Rs. 20,000 toward the principal. What is the remaining principal?",
    options: { A: "Rs. 40,000", B: "Rs. 50,000", C: "Rs. 60,000", D: "Rs. 70,000" },
    correct_option: "C",
    explanation: "Remaining principal = Rs. 80,000 - Rs. 20,000 = Rs. 60,000.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer earns Rs. 5,000 in interest on a principal of Rs. 50,000 over one year. What is the simple annual interest rate?",
    options: { A: "5%", B: "8%", C: "10%", D: "12%" },
    correct_option: "C",
    explanation: "Rate = (Interest / Principal) x 100 = (Rs. 5,000 / Rs. 50,000) x 100 = 10%.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer makes 5 equal monthly payments of Rs. 2,000. What is the total amount paid?",
    options: { A: "Rs. 5,000", B: "Rs. 8,000", C: "Rs. 10,000", D: "Rs. 12,000" },
    correct_option: "C",
    explanation: "Total payment = 5 x Rs. 2,000 = Rs. 10,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Calculations",
    question_text: "A customer uses 75% of a credit card limit of Rs. 20,000. What amount has been used?",
    options: { A: "Rs. 10,000", B: "Rs. 12,000", C: "Rs. 15,000", D: "Rs. 18,000" },
    correct_option: "C",
    explanation: "Amount used = Rs. 20,000 x 75 / 100 = Rs. 15,000.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Compliance",
    question_text: "What is the purpose of KYC in banking?",
    options: { A: "To verify customer identity and understand relevant customer details", B: "To guarantee loan approval", C: "To increase every customer's credit limit", D: "To remove all transaction charges" },
    correct_option: "A",
    explanation: "KYC supports customer identification and helps banks meet applicable regulatory requirements.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Compliance",
    question_text: "What does AML stand for in financial services?",
    options: { A: "Anti-Money Laundering", B: "Automatic Monthly Lending", C: "Account Management Limit", D: "Annual Market Liability" },
    correct_option: "A",
    explanation: "AML refers to measures designed to prevent and detect money laundering.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Compliance",
    question_text: "What is money laundering?",
    options: { A: "Concealing the illegal origin of funds to make them appear legitimate", B: "Depositing legally earned salary into a savings account", C: "Paying a credit card bill online", D: "Transferring money between a customer's own accounts" },
    correct_option: "A",
    explanation: "Money laundering involves disguising proceeds of crime as legitimate funds.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Compliance",
    question_text: "What is a suspicious transaction in banking?",
    options: { A: "A transaction that raises reasonable concerns under applicable monitoring criteria and requires review", B: "Every transaction made through an ATM", C: "Every salary credit received by an employee", D: "A transaction that is always confirmed to be criminal" },
    correct_option: "A",
    explanation: "Suspicious activity is reviewed and reported through prescribed processes; suspicion does not itself prove a crime.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Compliance",
    question_text: "Why must a banking representative protect customer financial information?",
    options: { A: "To maintain confidentiality and prevent misuse or unauthorized disclosure", B: "To share customer details with all sales agents", C: "To publish customer account numbers online", D: "To avoid verifying customer identity" },
    correct_option: "A",
    explanation: "Customer information must be handled securely and shared only through authorized processes.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "A customer complains about an incorrect credit card charge. What should the representative do first?",
    options: { A: "Listen, record the details and guide the customer through the official dispute process", B: "Promise an immediate refund without checking", C: "Ask the customer to share their card PIN", D: "Ignore the complaint" },
    correct_option: "A",
    explanation: "The complaint should be documented and handled through the issuer's official dispute-resolution process.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "What is the most appropriate way to handle an angry banking customer?",
    options: { A: "Listen calmly, acknowledge the concern and explain the next steps", B: "Argue with the customer", C: "Disconnect immediately without assistance", D: "Share another customer's information as an example" },
    correct_option: "A",
    explanation: "Professional listening and clear communication help resolve customer concerns effectively.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "What should a representative do if they do not know the answer to a customer's banking question?",
    options: { A: "Verify the information through an authorized source before responding", B: "Invent an answer to finish the call quickly", C: "Guarantee a benefit without checking", D: "Ask the customer to search unofficial websites" },
    correct_option: "A",
    explanation: "Accurate information should be confirmed through approved product or support channels.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "Why is a complaint reference number useful?",
    options: { A: "It helps the customer and institution track the complaint", B: "It automatically approves a loan", C: "It reveals the customer's card PIN", D: "It replaces identity verification for every transaction" },
    correct_option: "A",
    explanation: "A complaint reference number helps track progress and follow up on a reported issue.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "A customer receives a call asking for their OTP to process a refund. What should they do?",
    options: { A: "Refuse to share the OTP and contact the bank through official channels", B: "Share the OTP immediately", C: "Share the card PIN instead", D: "Send a photograph of both sides of the card" },
    correct_option: "A",
    explanation: "Customers should never disclose OTPs, PINs or other confidential authentication credentials to callers.",
    difficulty: "EASY"
  },
    {
    role_category: "BANKING",
    topic: "Banking Sales and Marketing",
    question_text: "What is a qualified lead in banking sales?",
    options: { A: "A potential customer who meets relevant initial criteria and has shown interest in a product", B: "Any random phone number", C: "A customer whose loan is already approved", D: "A person who has been forced to apply" },
    correct_option: "A",
    explanation: "A qualified lead has relevant potential and interest, subject to further eligibility checks.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Marketing",
    question_text: "What is cross-selling in banking?",
    options: { A: "Offering an existing customer another relevant financial product", B: "Selling the same product twice without consent", C: "Transferring a customer's account without permission", D: "Approving a loan without assessment" },
    correct_option: "A",
    explanation: "Cross-selling means offering additional suitable products to existing customers based on their needs.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Marketing",
    question_text: "What is the purpose of a sales follow-up?",
    options: { A: "To address customer questions and continue the conversation with permission", B: "To repeatedly call a customer who has refused contact", C: "To change customer information without approval", D: "To guarantee product approval" },
    correct_option: "A",
    explanation: "A professional follow-up helps customers make informed decisions without pressure.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Marketing",
    question_text: "Which metric measures the percentage of leads converted into customers?",
    options: { A: "Conversion rate", B: "Bounce rate", C: "Attrition rate", D: "Interest rate" },
    correct_option: "A",
    explanation: "Conversion rate measures successful conversions as a proportion of the relevant leads or prospects.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Marketing",
    question_text: "A representative contacts 100 eligible leads and 20 submit applications. What is the application conversion rate?",
    options: { A: "10%", B: "15%", C: "20%", D: "25%" },
    correct_option: "C",
    explanation: "Application conversion rate = (20 / 100) x 100 = 20%.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Marketing",
    question_text: "What is the most important principle when explaining a financial product to a customer?",
    options: { A: "Explain features, costs, risks and conditions accurately", B: "Discuss only the benefits and hide all charges", C: "Promise returns or approval without authorization", D: "Avoid answering questions about terms" },
    correct_option: "A",
    explanation: "Transparent product communication helps customers make informed financial decisions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Marketing",
    question_text: "What should a representative do with a customer's personal data collected during an application?",
    options: { A: "Use and share it only for authorized purposes under applicable privacy and bank policies", B: "Send it to personal contacts", C: "Store it on an unsecured public website", D: "Use it for unrelated marketing without required permission" },
    correct_option: "A",
    explanation: "Customer data must be handled securely and used only as permitted by applicable rules and consent.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Marketing",
    question_text: "A customer says they need time to compare credit card options. What is the best response?",
    options: { A: "Provide the relevant product information and allow the customer to decide", B: "Pressure them to apply immediately", C: "Hide the fee details to speed up the decision", D: "Submit an application without consent" },
    correct_option: "A",
    explanation: "Customers should be given clear information and freedom to make their own decisions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Sales and Marketing",
    question_text: "What does customer segmentation mean in banking marketing?",
    options: { A: "Grouping customers based on relevant characteristics or needs to improve product communication", B: "Giving every customer the same product regardless of suitability", C: "Sharing customer passwords among sales teams", D: "Removing customer eligibility checks" },
    correct_option: "A",
    explanation: "Segmentation helps institutions understand customer groups and communicate relevant products responsibly.",
    difficulty: "MEDIUM"
  },

    {
    role_category: "HR",
    topic: "HR Fundamentals",
    question_text: "What is the primary responsibility of a Human Resources department?",
    options: { A: "Managing employee-related processes and supporting the organization", B: "Managing only company sales", C: "Preparing customer bank statements", D: "Controlling the stock market" },
    correct_option: "A",
    explanation: "HR manages recruitment, employee relations, performance, development and other people-related processes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Fundamentals",
    question_text: "What does HR stand for?",
    options: { A: "Human Resources", B: "Human Relations Accounting", C: "Hiring Register", D: "Head Recruitment" },
    correct_option: "A",
    explanation: "HR stands for Human Resources.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Fundamentals",
    question_text: "What is an employee handbook?",
    options: { A: "A document explaining company policies, procedures and workplace expectations", B: "A list of customer bank accounts", C: "A financial audit report", D: "A document containing only employee salary slips" },
    correct_option: "A",
    explanation: "An employee handbook communicates workplace policies, rules, benefits and expectations.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Fundamentals",
    question_text: "What is an organizational structure?",
    options: { A: "The arrangement of roles, responsibilities and reporting relationships in an organization", B: "A list of office furniture", C: "A company's monthly electricity bill", D: "A record of customer complaints only" },
    correct_option: "A",
    explanation: "Organizational structure defines how roles and reporting relationships are arranged.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Fundamentals",
    question_text: "What is employee engagement?",
    options: { A: "The level of employee involvement, commitment and connection with their work and organization", B: "The number of emails sent by an employee", C: "The amount of office equipment purchased", D: "The number of job applications received" },
    correct_option: "A",
    explanation: "Employee engagement reflects employees' commitment and involvement in their work.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is recruitment?",
    options: { A: "The process of attracting potential candidates for job vacancies", B: "The process of preparing annual tax returns", C: "The process of approving customer loans", D: "The process of calculating company profits" },
    correct_option: "A",
    explanation: "Recruitment involves attracting suitable candidates to apply for open positions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is a job description?",
    options: { A: "A document outlining the duties, responsibilities and requirements of a position", B: "A document listing only employee attendance", C: "A customer's financial statement", D: "A company's product advertisement" },
    correct_option: "A",
    explanation: "A job description explains the role's responsibilities, duties and expected qualifications.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is a job specification?",
    options: { A: "A description of the qualifications, skills and experience required for a job", B: "A list of company holidays", C: "A record of monthly payroll payments", D: "A list of office assets" },
    correct_option: "A",
    explanation: "A job specification describes the candidate profile needed for a position.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is shortlisting in recruitment?",
    options: { A: "Selecting suitable applicants from the received applications for further evaluation", B: "Issuing appointment letters to all applicants", C: "Rejecting candidates without reviewing applications", D: "Preparing employee salary calculations" },
    correct_option: "A",
    explanation: "Shortlisting identifies applicants whose profiles match the job requirements.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is the purpose of a structured interview?",
    options: { A: "To ask candidates a consistent set of job-related questions using common evaluation criteria", B: "To ask unrelated personal questions", C: "To guarantee employment to every candidate", D: "To avoid recording interview feedback" },
    correct_option: "A",
    explanation: "Structured interviews improve consistency and comparability in candidate evaluation.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is an offer letter?",
    options: { A: "A formal document communicating proposed employment terms to a selected candidate", B: "A document used to record customer payments", C: "A document confirming office maintenance", D: "A report of employee attendance" },
    correct_option: "A",
    explanation: "An offer letter communicates employment details such as role, compensation and proposed joining date.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is background verification in recruitment?",
    options: { A: "Checking relevant candidate-provided information through authorized verification processes", B: "Checking a candidate's social popularity", C: "Automatically rejecting candidates from other cities", D: "Collecting unrelated personal information" },
    correct_option: "A",
    explanation: "Background verification checks relevant information such as employment or educational details with appropriate consent and procedures.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is an applicant tracking system (ATS)?",
    options: { A: "Software used to manage job applications and recruitment workflows", B: "Software used only to calculate electricity bills", C: "A device used to monitor office temperature", D: "A system used to approve bank transactions" },
    correct_option: "A",
    explanation: "An ATS helps recruiters track applications, candidate stages and recruitment activities.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What should an HR recruiter do when a candidate asks about salary during an interview?",
    options: { A: "Provide accurate approved compensation information or explain when it will be confirmed", B: "Promise any amount to secure acceptance", C: "Hide all compensation details permanently", D: "Share another employee's confidential salary" },
    correct_option: "A",
    explanation: "Recruiters should communicate compensation transparently and protect confidential employee information.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Onboarding",
    question_text: "What is employee onboarding?",
    options: { A: "The process of integrating a new employee into the organization and their role", B: "The process of closing a company's bank account", C: "The process of preparing customer invoices", D: "The process of terminating all employees" },
    correct_option: "A",
    explanation: "Onboarding helps new employees understand their role, policies, team and workplace processes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Onboarding",
    question_text: "Which document commonly confirms an employee's acceptance of employment terms?",
    options: { A: "Signed appointment letter or employment agreement", B: "Office visitor register", C: "Customer feedback form", D: "Marketing campaign report" },
    correct_option: "A",
    explanation: "A signed appointment letter or employment agreement records acceptance of the stated employment terms.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Onboarding",
    question_text: "Why should HR collect emergency contact details during onboarding?",
    options: { A: "To contact the designated person if an emergency involving the employee occurs", B: "To share the details with customers", C: "To use the number for unrelated advertising", D: "To replace the employee's identity documents" },
    correct_option: "A",
    explanation: "Emergency contact information supports communication in urgent situations and should be handled confidentially.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Onboarding",
    question_text: "What is induction training?",
    options: { A: "An introduction to the organization, its policies, workplace and job responsibilities", B: "A process for calculating company tax", C: "A method of selecting office furniture", D: "A procedure for closing employee bank accounts" },
    correct_option: "A",
    explanation: "Induction introduces new employees to the organization and helps them understand how to perform their roles.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Onboarding",
    question_text: "What should HR do if a new employee's joining documents are incomplete?",
    options: { A: "Inform the employee about the missing documents and follow the approved verification process", B: "Create false documents on the employee's behalf", C: "Ignore all missing information permanently", D: "Share the employee's documents publicly" },
    correct_option: "A",
    explanation: "HR should identify missing documents and complete verification through the organization's approved process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Onboarding",
    question_text: "What is a probation period?",
    options: { A: "An initial employment period during which suitability and performance may be evaluated", B: "A period when employees are never paid", C: "A period reserved only for annual leave", D: "A period when company policies do not apply" },
    correct_option: "A",
    explanation: "A probation period allows the organization to assess role suitability under the applicable employment terms.",
    difficulty: "EASY"
  },
    {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is the main purpose of a recruitment requisition?",
    options: { A: "To obtain formal approval to hire for a position", B: "To approve an employee's leave", C: "To calculate monthly incentives", D: "To record customer complaints" },
    correct_option: "A",
    explanation: "A recruitment requisition formally documents and requests approval for a hiring requirement.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What does time-to-hire measure?",
    options: { A: "The time taken to fill a vacancy from a defined recruitment starting point", B: "The number of hours an employee works daily", C: "The time taken to prepare payroll", D: "The duration of an employee's lunch break" },
    correct_option: "A",
    explanation: "Time-to-hire measures the duration of the hiring process, commonly from candidate entry into the process to acceptance.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What does cost-per-hire measure?",
    options: { A: "Average recruitment expenditure for each person hired", B: "Monthly salary of every employee", C: "Cost of maintaining office furniture", D: "Total annual company revenue" },
    correct_option: "A",
    explanation: "Cost-per-hire is calculated by dividing relevant recruitment costs by the number of hires.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "Which source is an example of internal recruitment?",
    options: { A: "Promoting an existing employee to a vacant position", B: "Publishing a vacancy on an external job portal", C: "Hiring through an outside consultancy", D: "Advertising in a newspaper for external applicants" },
    correct_option: "A",
    explanation: "Internal recruitment fills vacancies using people already employed by the organization.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is employee referral recruitment?",
    options: { A: "Existing employees recommending potential candidates for vacancies", B: "Customers selecting the company's employees", C: "Recruiters transferring employees without approval", D: "Candidates issuing appointment letters themselves" },
    correct_option: "A",
    explanation: "Employee referrals use recommendations from current employees to identify potential applicants.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is a competency-based interview?",
    options: { A: "An interview that evaluates skills and behaviours through job-related examples", B: "An interview based only on personal hobbies", C: "An interview without any evaluation criteria", D: "An interview that guarantees selection" },
    correct_option: "A",
    explanation: "Competency-based interviews assess how candidates demonstrate relevant workplace competencies.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "Which question is most suitable for assessing problem-solving ability?",
    options: { A: "Describe a work problem you solved and explain your approach", B: "What is your favourite colour?", C: "Which vehicle do you own?", D: "What is your favourite movie?" },
    correct_option: "A",
    explanation: "A work-related behavioural question can reveal the candidate's problem-solving approach.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is a candidate pipeline?",
    options: { A: "A group of candidates at different stages of the recruitment process", B: "A company's water supply system", C: "A list of employee bank balances", D: "A record of office maintenance tasks" },
    correct_option: "A",
    explanation: "A candidate pipeline tracks potential applicants as they progress through recruitment stages.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What is the purpose of an interview scorecard?",
    options: { A: "To evaluate candidates against consistent job-related criteria", B: "To calculate monthly employee deductions", C: "To record office attendance", D: "To approve customer transactions" },
    correct_option: "A",
    explanation: "Scorecards help interviewers evaluate candidates consistently using predefined criteria.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What should an HR recruiter do when a selected candidate declines an offer?",
    options: { A: "Record the outcome and follow the approved process for the vacancy", B: "Change the candidate's application without permission", C: "Issue a joining confirmation anyway", D: "Delete all recruitment records immediately" },
    correct_option: "A",
    explanation: "The recruitment status should be updated accurately and the vacancy handled according to policy.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Onboarding and Employee Lifecycle",
    question_text: "What is the purpose of a joining checklist?",
    options: { A: "To ensure required joining activities and documents are completed", B: "To record customer sales", C: "To calculate company profit", D: "To replace the employment agreement" },
    correct_option: "A",
    explanation: "A joining checklist helps HR track documentation, system access and induction activities.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Onboarding and Employee Lifecycle",
    question_text: "Why should an employee receive a clear reporting structure?",
    options: { A: "To understand supervision, responsibilities and escalation channels", B: "To avoid all communication with managers", C: "To calculate personal income tax", D: "To access another employee's confidential records" },
    correct_option: "A",
    explanation: "A reporting structure clarifies accountability and communication within the organization.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Onboarding and Employee Lifecycle",
    question_text: "What is employee confirmation?",
    options: { A: "Formal confirmation of employment after applicable assessment or probation", B: "A daily attendance reminder", C: "A customer payment receipt", D: "A recruitment advertisement" },
    correct_option: "A",
    explanation: "Employee confirmation formally records the employment decision after the relevant review process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Onboarding and Employee Lifecycle",
    question_text: "What is employee separation?",
    options: { A: "The process through which an employment relationship ends", B: "The process of assigning a new project", C: "The process of increasing office space", D: "The process of creating a recruitment advertisement" },
    correct_option: "A",
    explanation: "Employee separation covers the formal steps involved when employment ends.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Onboarding and Employee Lifecycle",
    question_text: "What is a notice period?",
    options: { A: "The period of notice required before employment ends, as applicable under the agreement and law", B: "The period between two lunch breaks", C: "The time allowed to complete a training quiz", D: "The period during which payroll is permanently stopped" },
    correct_option: "A",
    explanation: "Notice requirements are governed by applicable employment terms and laws.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Onboarding and Employee Lifecycle",
    question_text: "What is a full and final settlement?",
    options: { A: "The process of calculating and settling eligible dues and recoveries when employment ends", B: "The process of approving a recruitment budget", C: "The process of issuing a new employee ID", D: "The process of calculating customer interest" },
    correct_option: "A",
    explanation: "Full and final settlement reconciles eligible salary, leave encashment, deductions and other applicable dues.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Onboarding and Employee Lifecycle",
    question_text: "Why should company assets be recovered during employee separation?",
    options: { A: "To protect company property and complete the exit process", B: "To increase the employee's salary", C: "To avoid maintaining an asset register", D: "To transfer company property to another employee without records" },
    correct_option: "A",
    explanation: "Asset recovery ensures company property is returned and records are updated.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Onboarding and Employee Lifecycle",
    question_text: "What is an employee experience?",
    options: { A: "The overall experience an employee has throughout their employment journey", B: "Only the employee's previous job title", C: "Only the salary printed on a payslip", D: "The number of visitors entering the office" },
    correct_option: "A",
    explanation: "Employee experience includes interactions across recruitment, work, development and separation.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Onboarding and Employee Lifecycle",
    question_text: "What should HR do when an employee changes departments?",
    options: { A: "Update relevant records and coordinate the approved transfer process", B: "Delete the employee's entire employment history", C: "Create a second employee identity without authorization", D: "Ignore changes to reporting relationships" },
    correct_option: "A",
    explanation: "Department transfers should be documented and reflected in relevant HR systems.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Attendance and Leave Management",
    question_text: "What is an attendance register?",
    options: { A: "A record of employees' presence and attendance details", B: "A record of company sales", C: "A list of customer loan accounts", D: "A register of office furniture prices" },
    correct_option: "A",
    explanation: "Attendance registers document employee presence, absence and related attendance information.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance and Leave Management",
    question_text: "What does absenteeism mean?",
    options: { A: "An employee's absence from scheduled work", B: "An employee's promotion", C: "An increase in monthly salary", D: "A new recruitment campaign" },
    correct_option: "A",
    explanation: "Absenteeism refers to absence from scheduled work, particularly when frequent or unplanned.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance and Leave Management",
    question_text: "What is a leave management system?",
    options: { A: "A system used to request, approve and track employee leave", B: "A system used to manage customer credit cards", C: "A system used to prepare marketing posters", D: "A system used to track office electricity" },
    correct_option: "A",
    explanation: "Leave management systems maintain leave balances, requests and approval records.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance and Leave Management",
    question_text: "What is earned leave?",
    options: { A: "Leave accrued according to applicable employment rules and service", B: "Leave automatically granted without any policy", C: "A payment made to customers", D: "A mandatory weekly holiday" },
    correct_option: "A",
    explanation: "Earned leave is accumulated according to applicable policy and legal requirements.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Attendance and Leave Management",
    question_text: "An employee has 12 days of available leave and uses 3 days. What is the remaining balance?",
    options: { A: "6 days", B: "8 days", C: "9 days", D: "15 days" },
    correct_option: "C",
    explanation: "Remaining leave = 12 - 3 = 9 days.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance and Leave Management",
    question_text: "What should HR do when an employee reports an incorrect attendance entry?",
    options: { A: "Review supporting records and follow the authorized correction process", B: "Change the record without checking", C: "Ignore the employee's concern", D: "Delete the entire month's attendance" },
    correct_option: "A",
    explanation: "Attendance corrections should be verified, authorized and properly documented.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Attendance and Leave Management",
    question_text: "What is a shift roster?",
    options: { A: "A schedule assigning employees to specific working shifts", B: "A list of employee bank loans", C: "A record of customer purchases", D: "A list of interview questions" },
    correct_option: "A",
    explanation: "A shift roster identifies employees' scheduled working shifts and timings.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance and Leave Management",
    question_text: "What does late coming refer to?",
    options: { A: "Reporting to work after the scheduled starting time", B: "Leaving the company permanently", C: "Completing a task before its deadline", D: "Attending an interview early" },
    correct_option: "A",
    explanation: "Late coming occurs when an employee reports after the scheduled start time.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance and Leave Management",
    question_text: "Why should leave approvals be documented?",
    options: { A: "To maintain accurate records and accountability", B: "To publish employee leave details publicly", C: "To remove all leave policies", D: "To avoid updating attendance records" },
    correct_option: "A",
    explanation: "Documented approvals provide a reliable record for attendance and payroll processing.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Payroll and Compensation",
    question_text: "What is payroll?",
    options: { A: "The process of calculating and paying employee compensation", B: "The process of selecting office furniture", C: "The process of interviewing customers", D: "The process of preparing product advertisements" },
    correct_option: "A",
    explanation: "Payroll includes salary calculations, applicable deductions and payment records.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll and Compensation",
    question_text: "What is gross salary?",
    options: { A: "Total salary before applicable deductions", B: "Salary received after every deduction", C: "Only the employee's travel reimbursement", D: "Only the employer's contribution to benefits" },
    correct_option: "A",
    explanation: "Gross salary is the total salary before deductions such as employee contributions and taxes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll and Compensation",
    question_text: "What is net salary?",
    options: { A: "The amount payable to an employee after applicable deductions", B: "The total salary before deductions", C: "The company's annual turnover", D: "The total recruitment expenditure" },
    correct_option: "A",
    explanation: "Net salary is the take-home amount after applicable deductions from gross earnings.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll and Compensation",
    question_text: "What does CTC stand for?",
    options: { A: "Cost to Company", B: "Current Tax Calculation", C: "Company Transfer Certificate", D: "Candidate Training Cost" },
    correct_option: "A",
    explanation: "CTC represents the overall annual cost incurred by an employer for an employee under the compensation structure.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll and Compensation",
    question_text: "What is basic salary?",
    options: { A: "The fixed foundational component of an employee's salary structure", B: "The total amount of business profit", C: "The amount of travel expenses claimed", D: "The employee's annual bonus only" },
    correct_option: "A",
    explanation: "Basic salary is a core salary component and may be used to calculate certain benefits and contributions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll and Compensation",
    question_text: "What is a salary arrear?",
    options: { A: "A payment of salary or an adjustment relating to an earlier pay period", B: "A penalty imposed on a customer", C: "A new employee's joining document", D: "A company's recruitment advertisement" },
    correct_option: "A",
    explanation: "Arrears are amounts due for an earlier period but paid or adjusted later.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Payroll and Compensation",
    question_text: "What is a payroll cutoff date?",
    options: { A: "The deadline for including approved payroll inputs in a particular payroll cycle", B: "The last date of an employee's notice period in every case", C: "The date when a company closes permanently", D: "The date when every employee receives a promotion" },
    correct_option: "A",
    explanation: "Payroll cutoff dates help determine which approved inputs are included in a payroll run.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Payroll and Compensation",
    question_text: "An employee has a gross salary of Rs. 30,000 and total deductions of Rs. 3,000. What is the net salary?",
    options: { A: "Rs. 25,000", B: "Rs. 26,000", C: "Rs. 27,000", D: "Rs. 33,000" },
    correct_option: "C",
    explanation: "Net salary = Rs. 30,000 - Rs. 3,000 = Rs. 27,000.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll and Compensation",
    question_text: "What should HR do if an employee reports a salary discrepancy?",
    options: { A: "Review payroll inputs and supporting records before correcting an error", B: "Ignore the complaint", C: "Change the salary without authorization", D: "Share the employee's payslip with unrelated staff" },
    correct_option: "A",
    explanation: "Payroll discrepancies should be investigated using approved records and correction procedures.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is performance management?",
    options: { A: "A continuous process of setting expectations, reviewing performance and supporting improvement", B: "A process used only to approve leave", C: "A process of purchasing office supplies", D: "A method of calculating customer interest" },
    correct_option: "A",
    explanation: "Performance management aligns employee performance with organizational objectives.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What does KPI stand for?",
    options: { A: "Key Performance Indicator", B: "Knowledge Process Interview", C: "Key Payroll Information", D: "Knowledge Payment Index" },
    correct_option: "A",
    explanation: "A Key Performance Indicator measures progress against an important objective.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a performance appraisal?",
    options: { A: "A formal evaluation of an employee's work and performance over a period", B: "A process for issuing customer refunds", C: "A procedure for opening a bank account", D: "A record of office maintenance" },
    correct_option: "A",
    explanation: "Performance appraisals review achievements, competencies and areas for development.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a SMART goal?",
    options: { A: "A goal that is Specific, Measurable, Achievable, Relevant and Time-bound", B: "A goal without a deadline", C: "A goal that cannot be measured", D: "A goal unrelated to the employee's role" },
    correct_option: "A",
    explanation: "SMART criteria make goals clearer and easier to monitor.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a performance improvement plan?",
    options: { A: "A documented plan outlining performance gaps, support and improvement expectations", B: "A document used to close a bank account", C: "A list of employee birthdays", D: "A plan to remove all performance reviews" },
    correct_option: "A",
    explanation: "A performance improvement plan defines concerns, expected standards and a review process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "Why is regular feedback important?",
    options: { A: "It helps employees understand strengths and areas needing improvement", B: "It replaces every form of training", C: "It guarantees promotion", D: "It eliminates the need for performance goals" },
    correct_option: "A",
    explanation: "Timely feedback supports learning, alignment and performance improvement.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a 360-degree feedback process?",
    options: { A: "Collecting performance feedback from multiple relevant workplace perspectives", B: "Reviewing only an employee's attendance", C: "Evaluating only the company's annual profit", D: "Collecting feedback only from external customers in every case" },
    correct_option: "A",
    explanation: "360-degree feedback may include input from managers, peers, direct reports and other relevant sources.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a performance review meeting?",
    options: { A: "A discussion about an employee's results, progress and development needs", B: "A meeting to sell financial products", C: "A meeting to approve customer loans", D: "A meeting to purchase office furniture" },
    correct_option: "A",
    explanation: "Performance review meetings provide a structured opportunity to discuss performance and development.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "A team target is 200 completed applications and the team completes 150. What percentage of the target is achieved?",
    options: { A: "50%", B: "65%", C: "75%", D: "80%" },
    correct_option: "C",
    explanation: "Achievement = (150 / 200) x 100 = 75%.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is the best approach when an employee consistently misses targets?",
    options: { A: "Review performance data, identify causes and agree on support and improvement actions", B: "Change the performance records", C: "Ignore the issue indefinitely", D: "Publicly disclose the employee's personal information" },
    correct_option: "A",
    explanation: "Performance concerns should be handled objectively with evidence, communication and appropriate support.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is training need analysis?",
    options: { A: "Identifying gaps between current employee capabilities and required competencies", B: "Calculating monthly salary deductions", C: "Preparing customer invoices", D: "Selecting a company logo" },
    correct_option: "A",
    explanation: "Training need analysis identifies skills or knowledge gaps that training may address.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is induction training primarily designed to achieve?",
    options: { A: "Help new employees understand the organization and their responsibilities", B: "Replace every job-related skill assessment", C: "Guarantee an immediate promotion", D: "Calculate annual company revenue" },
    correct_option: "A",
    explanation: "Induction introduces employees to the organization, its policies and work expectations.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a training evaluation?",
    options: { A: "Assessing whether a training programme achieved its intended learning or performance outcomes", B: "Calculating employee leave balances", C: "Approving a customer credit limit", D: "Recording office electricity usage" },
    correct_option: "A",
    explanation: "Training evaluation measures learning, application and programme effectiveness.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a learning management system?",
    options: { A: "Software used to deliver, manage and track learning activities", B: "Software used only for bank transactions", C: "A tool used to issue employee identity cards", D: "A device used to monitor office temperature" },
    correct_option: "A",
    explanation: "An LMS supports training delivery, course management and learner progress tracking.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a training calendar?",
    options: { A: "A schedule of planned training programmes and sessions", B: "A record of employee bank balances", C: "A list of customer complaints", D: "A document containing only salary deductions" },
    correct_option: "A",
    explanation: "Training calendars help coordinate learning sessions, trainers and participants.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "Why is refresher training conducted?",
    options: { A: "To reinforce knowledge and update employees on important processes or changes", B: "To permanently replace employee supervision", C: "To avoid all future assessments", D: "To reduce the number of working days" },
    correct_option: "A",
    explanation: "Refresher training reinforces existing knowledge and helps employees stay current.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a training attendance sheet used for?",
    options: { A: "Recording participation in a training session", B: "Recording customer payments", C: "Calculating office rent", D: "Approving employee promotions automatically" },
    correct_option: "A",
    explanation: "Training attendance records show who participated in a learning session.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What are employee relations?",
    options: { A: "The relationships and interactions between employees and the organization", B: "The relationship between a bank and its ATM machines", C: "The company's relationship with office furniture suppliers only", D: "The process of preparing customer invoices" },
    correct_option: "A",
    explanation: "Employee relations covers workplace communication, concerns, policies and interactions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is a grievance?",
    options: { A: "A formal complaint or concern raised by an employee about a workplace matter", B: "A salary increment automatically granted every month", C: "A customer marketing campaign", D: "A record of office purchases" },
    correct_option: "A",
    explanation: "A grievance is a workplace concern that should be handled through an appropriate process.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is grievance redressal?",
    options: { A: "The process of reviewing and addressing employee complaints", B: "The process of preparing salary advertisements", C: "The process of selecting office furniture", D: "The process of approving customer credit cards" },
    correct_option: "A",
    explanation: "Grievance redressal provides a structured method to investigate and resolve employee concerns.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What should HR do when two employees have a workplace disagreement?",
    options: { A: "Listen to both sides impartially and follow the appropriate resolution process", B: "Automatically punish one employee without review", C: "Share the dispute publicly", D: "Ignore the matter regardless of its seriousness" },
    correct_option: "A",
    explanation: "Fair conflict resolution requires impartial listening, evidence and appropriate action.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is workplace mediation?",
    options: { A: "A facilitated discussion to help parties resolve a disagreement", B: "A method of calculating employee tax", C: "A process of hiring new customers", D: "A payroll deduction method" },
    correct_option: "A",
    explanation: "Mediation uses a neutral facilitator to help parties explore a mutually acceptable resolution.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is workplace confidentiality?",
    options: { A: "Protecting sensitive employee and organizational information from unauthorized disclosure", B: "Sharing every employee record with all staff", C: "Publishing salary details without authorization", D: "Avoiding all written documentation" },
    correct_option: "A",
    explanation: "Confidentiality protects sensitive information and supports trust and compliance.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is workplace diversity?",
    options: { A: "The presence of people with different backgrounds, experiences and characteristics", B: "A policy requiring every employee to have the same background", C: "A method of calculating payroll", D: "A process for closing job vacancies" },
    correct_option: "A",
    explanation: "Diversity recognizes differences among people in the workplace.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What is the primary purpose of labour laws?",
    options: { A: "To establish legal standards and protections relating to employment and workplaces", B: "To determine the price of every company product", C: "To regulate personal hobbies", D: "To set the exchange rate of foreign currencies" },
    correct_option: "A",
    explanation: "Labour laws establish rights, responsibilities and standards for employment relationships.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What does EPF stand for?",
    options: { A: "Employees' Provident Fund", B: "Employee Payment Format", C: "Employment Processing Fee", D: "Employer Pension Form" },
    correct_option: "A",
    explanation: "EPF stands for Employees' Provident Fund, a retirement savings arrangement governed by applicable law.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What does ESI stand for?",
    options: { A: "Employees' State Insurance", B: "Employee Salary Index", C: "Employment Savings Investment", D: "Employer Service Information" },
    correct_option: "A",
    explanation: "ESI is a social security scheme providing specified benefits to eligible insured employees.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What is the purpose of the Employees' Provident Fund?",
    options: { A: "To provide a retirement savings and social security benefit to eligible employees", B: "To provide a company vehicle to every employee", C: "To pay daily travel expenses", D: "To replace all employee leave entitlements" },
    correct_option: "A",
    explanation: "EPF helps eligible employees accumulate retirement savings through prescribed contributions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What is the purpose of employee state insurance?",
    options: { A: "To provide specified medical and social security benefits to eligible insured persons", B: "To provide a guaranteed annual promotion", C: "To pay every employee's personal loan", D: "To replace the company's recruitment system" },
    correct_option: "A",
    explanation: "ESI provides medical and other prescribed social security benefits to eligible insured employees and their families.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What is the purpose of maintaining statutory employment records?",
    options: { A: "To demonstrate compliance and maintain accurate employment information", B: "To publish confidential employee details", C: "To avoid payroll calculations", D: "To replace employee contracts" },
    correct_option: "A",
    explanation: "Statutory records support legal compliance, verification and accurate employment administration.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What is gratuity generally intended to provide?",
    options: { A: "A statutory employment benefit for eligible employees subject to applicable conditions", B: "A daily meal allowance for every customer", C: "A guaranteed monthly sales commission", D: "A payment for office electricity" },
    correct_option: "A",
    explanation: "Gratuity is an employment benefit governed by applicable law and eligibility conditions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What is the purpose of the Payment of Bonus framework?",
    options: { A: "To provide eligible employees with bonus payments according to applicable legal provisions", B: "To guarantee a promotion every year", C: "To remove all salary records", D: "To calculate customer interest" },
    correct_option: "A",
    explanation: "Bonus payments are governed by applicable eligibility, calculation and statutory provisions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What is POSH in the Indian workplace context?",
    options: { A: "Prevention of Sexual Harassment", B: "Payment of Salary Hours", C: "Personnel Office Salary Handbook", D: "Professional Organization Safety Hours" },
    correct_option: "A",
    explanation: "POSH refers to the legal framework for prevention, prohibition and redressal of sexual harassment at the workplace.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Indian Labour Laws and Compliance",
    question_text: "What is the role of an Internal Committee under the POSH framework?",
    options: { A: "To receive and address workplace sexual harassment complaints as prescribed by law", B: "To approve employee salary increments", C: "To manage customer credit card applications", D: "To prepare office marketing plans" },
    correct_option: "A",
    explanation: "The Internal Committee handles complaints and related responsibilities under the applicable POSH framework.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "What is an employee master record?",
    options: { A: "A centralized record containing key employment and personal details", B: "A record of company product prices", C: "A list of customer transactions", D: "A report of office electricity consumption" },
    correct_option: "A",
    explanation: "An employee master record stores core information used in HR administration.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "Why is an employee ID assigned?",
    options: { A: "To uniquely identify an employee within organizational systems", B: "To guarantee a salary increase", C: "To replace identity verification in every situation", D: "To approve customer loans" },
    correct_option: "A",
    explanation: "An employee ID helps distinguish employee records across HR and business systems.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "What is document verification?",
    options: { A: "Checking submitted documents for authenticity, accuracy and completeness", B: "Deleting all employee documents", C: "Sharing documents with unauthorized people", D: "Creating documents without evidence" },
    correct_option: "A",
    explanation: "Document verification helps ensure records are accurate and meet organizational requirements.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "What is document retention?",
    options: { A: "Keeping records for the required period under applicable policies and laws", B: "Keeping every document forever regardless of rules", C: "Deleting all records immediately after joining", D: "Sharing all documents publicly" },
    correct_option: "A",
    explanation: "Retention policies define how long records should be stored and when they may be disposed of securely.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "What is an HRIS?",
    options: { A: "Human Resource Information System", B: "Human Recruitment Interview Schedule", C: "Hiring Record Insurance Scheme", D: "Human Reporting Incentive Structure" },
    correct_option: "A",
    explanation: "An HRIS is a system used to store and manage HR information and processes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "Why should employee records be updated after a change of address?",
    options: { A: "To maintain accurate contact and employment records", B: "To automatically increase salary", C: "To close the employee's bank account", D: "To remove the employee from payroll" },
    correct_option: "A",
    explanation: "Accurate contact details support communication and relevant administrative processes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "What is a document audit?",
    options: { A: "A review of records to check completeness, accuracy and compliance", B: "A process of issuing salary advances", C: "A method of interviewing candidates", D: "A process of selling company products" },
    correct_option: "A",
    explanation: "Document audits help identify missing, inaccurate or non-compliant records.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "What should HR do when a required employee document is missing?",
    options: { A: "Record the gap and request the required document through the approved process", B: "Create a false replacement", C: "Ignore the missing document permanently", D: "Use another employee's document" },
    correct_option: "A",
    explanation: "Missing records should be tracked and obtained through legitimate verification procedures.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "What is a personnel file?",
    options: { A: "A collection of relevant employment records for an individual employee", B: "A file containing only customer invoices", C: "A collection of company advertisements", D: "A list of bank branch locations" },
    correct_option: "A",
    explanation: "Personnel files contain relevant records relating to an employee's employment.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Administration and Documentation",
    question_text: "What is the purpose of an HR audit?",
    options: { A: "To review HR practices, records and processes for accuracy and compliance", B: "To calculate only the company's marketing expenses", C: "To approve every employee's personal loan", D: "To replace all employee policies" },
    correct_option: "A",
    explanation: "HR audits identify process gaps and opportunities to improve compliance and administration.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "HR Metrics and Analytics",
    question_text: "What is employee turnover?",
    options: { A: "The rate at which employees leave an organization over a period", B: "The number of office chairs purchased", C: "The total value of customer deposits", D: "The number of training slides prepared" },
    correct_option: "A",
    explanation: "Employee turnover measures employee departures relative to the workforce over a period.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Metrics and Analytics",
    question_text: "A company starts a month with 100 employees and 5 leave during that month. What percentage of the starting workforce left?",
    options: { A: "2%", B: "5%", C: "10%", D: "15%" },
    correct_option: "B",
    explanation: "Using the starting workforce as the denominator, 5 / 100 x 100 = 5%.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Metrics and Analytics",
    question_text: "What is an employee engagement survey?",
    options: { A: "A survey measuring employee views about work and the organization", B: "A test used to approve loans", C: "A list of customer phone numbers", D: "A report of office electricity bills" },
    correct_option: "A",
    explanation: "Engagement surveys collect employee feedback about workplace experience and commitment.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Metrics and Analytics",
    question_text: "What is the purpose of HR analytics?",
    options: { A: "Using workforce data to support informed HR decisions", B: "Replacing every manager's responsibility", C: "Publishing confidential employee records", D: "Calculating customer credit scores" },
    correct_option: "A",
    explanation: "HR analytics uses workforce information to identify patterns and support decisions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Metrics and Analytics",
    question_text: "What does retention rate measure?",
    options: { A: "The proportion of employees retained over a specified period", B: "The number of job advertisements published", C: "The total number of interviews conducted", D: "The amount of salary deducted" },
    correct_option: "A",
    explanation: "Retention rate measures how effectively an organization retains its workforce over a period.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Metrics and Analytics",
    question_text: "A recruitment team receives 200 applications and shortlists 40 candidates. What percentage is shortlisted?",
    options: { A: "10%", B: "15%", C: "20%", D: "40%" },
    correct_option: "C",
    explanation: "Shortlisting rate = (40 / 200) x 100 = 20%.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Metrics and Analytics",
    question_text: "What is an HR dashboard?",
    options: { A: "A visual display of key HR metrics and workforce information", B: "A physical attendance register only", C: "A document containing only job advertisements", D: "A list of office maintenance vendors" },
    correct_option: "A",
    explanation: "HR dashboards present important workforce measures in an accessible format.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Metrics and Analytics",
    question_text: "What is data accuracy in HR reporting?",
    options: { A: "The degree to which HR data correctly represents the recorded facts", B: "The number of colours used in a report", C: "The length of an employee handbook", D: "The number of pages in a payslip" },
    correct_option: "A",
    explanation: "Accurate HR data is essential for reliable reporting and decisions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Metrics and Analytics",
    question_text: "Why should HR reports use a clearly defined reporting period?",
    options: { A: "To make comparisons and interpretations consistent", B: "To hide employee departures", C: "To avoid recording data sources", D: "To guarantee that every metric increases" },
    correct_option: "A",
    explanation: "A defined period makes workforce metrics easier to compare and interpret correctly.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment Planning",
    question_text: "What is a manpower requisition?",
    options: { A: "A formal request to recruit employees for an identified requirement", B: "A request for office furniture", C: "A customer loan application", D: "A monthly attendance summary" },
    correct_option: "A",
    explanation: "A manpower requisition documents the need for additional or replacement employees.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Planning",
    question_text: "What is a replacement hiring requirement?",
    options: { A: "Hiring someone to fill a position left vacant by an employee", B: "Hiring an employee without an approved position", C: "Promoting every employee at once", D: "Hiring a customer for a marketing campaign" },
    correct_option: "A",
    explanation: "Replacement hiring fills an existing position after an employee leaves or moves internally.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Planning",
    question_text: "What is bulk recruitment?",
    options: { A: "Hiring a large number of employees for similar or multiple roles within a planned period", B: "Hiring only one senior executive", C: "Recruiting without any job requirements", D: "Promoting existing employees without assessment" },
    correct_option: "A",
    explanation: "Bulk recruitment uses coordinated processes to fill many vacancies efficiently.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Planning",
    question_text: "What is lateral hiring?",
    options: { A: "Recruiting an experienced person for a role at a comparable professional level", B: "Hiring only fresh graduates", C: "Recruiting employees for temporary leave coverage only", D: "Moving an employee to another desk" },
    correct_option: "A",
    explanation: "Lateral hiring brings experienced professionals into roles at a similar level.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment Planning",
    question_text: "What is campus recruitment?",
    options: { A: "Recruiting candidates through colleges and educational institutions", B: "Recruiting only through employee payroll records", C: "Hiring customers from a bank branch", D: "Recruiting employees through office maintenance vendors" },
    correct_option: "A",
    explanation: "Campus recruitment connects employers with students and recent graduates.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Planning",
    question_text: "What is an internship programme?",
    options: { A: "A structured opportunity for learners to gain practical work experience", B: "A permanent promotion programme for managers", C: "A process for calculating employee taxes", D: "A customer complaint resolution process" },
    correct_option: "A",
    explanation: "Internships provide practical exposure and learning in a professional environment.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Planning",
    question_text: "What is a recruitment budget?",
    options: { A: "The planned expenditure for hiring activities", B: "The monthly salary of one employee", C: "The total amount of employee leave", D: "The company's annual electricity usage" },
    correct_option: "A",
    explanation: "A recruitment budget estimates costs such as advertising, agencies, assessments and hiring events.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment Planning",
    question_text: "What does source of hire indicate?",
    options: { A: "The channel through which a successful candidate was recruited", B: "The candidate's previous monthly salary only", C: "The employee's office seating location", D: "The candidate's personal bank branch" },
    correct_option: "A",
    explanation: "Source of hire helps HR understand which recruitment channels produce successful hires.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment Planning",
    question_text: "A company needs 15 employees and has already hired 9. How many vacancies remain?",
    options: { A: "4", B: "5", C: "6", D: "9" },
    correct_option: "C",
    explanation: "Remaining vacancies = 15 - 9 = 6.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "What is resume screening?",
    options: { A: "Reviewing candidate resumes against job-related requirements", B: "Calculating employee bonuses", C: "Checking office inventory", D: "Preparing customer account statements" },
    correct_option: "A",
    explanation: "Resume screening identifies candidates whose qualifications and experience match a vacancy.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "What is a screening call?",
    options: { A: "An initial conversation to check basic suitability and candidate interest", B: "A final salary payment call", C: "A call to approve a customer loan", D: "A call to verify office electricity consumption" },
    correct_option: "A",
    explanation: "Screening calls commonly confirm role interest, availability and basic job requirements.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "Why should a recruiter verify a candidate's notice period?",
    options: { A: "To estimate the candidate's potential joining availability", B: "To calculate the company's annual tax", C: "To determine the candidate's bank balance", D: "To approve the candidate's personal loan" },
    correct_option: "A",
    explanation: "Notice period information helps plan recruitment timelines and joining dates.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "What is candidate eligibility?",
    options: { A: "Whether a candidate meets the stated requirements for a particular role", B: "Whether a candidate owns a vehicle", C: "Whether a candidate knows the recruiter's family", D: "Whether a candidate lives near the office only" },
    correct_option: "A",
    explanation: "Eligibility is assessed against relevant job requirements and approved selection criteria.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "What is a technical assessment?",
    options: { A: "An evaluation of knowledge or skills relevant to the job", B: "A check of office furniture", C: "A calculation of company rent", D: "A review of the candidate's social popularity" },
    correct_option: "A",
    explanation: "Technical assessments measure role-related knowledge and practical capability.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "What is a psychometric assessment?",
    options: { A: "A structured assessment of relevant psychological attributes or behavioural tendencies", B: "A calculation of monthly salary", C: "A test of typing speed only", D: "A document verification process" },
    correct_option: "A",
    explanation: "Psychometric assessments may measure attributes such as aptitude, personality or reasoning using appropriate tools.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "What is a reference check?",
    options: { A: "Contacting appropriate references to verify relevant information about a candidate", B: "Checking the office electricity meter", C: "Reviewing the company's sales report", D: "Checking a customer's credit card limit" },
    correct_option: "A",
    explanation: "Reference checks help validate relevant professional information through authorized sources.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "What should a recruiter do if a candidate's resume contains conflicting employment dates?",
    options: { A: "Ask the candidate for clarification and verify relevant details", B: "Change the dates without informing the candidate", C: "Ignore the discrepancy in every case", D: "Publish the resume publicly" },
    correct_option: "A",
    explanation: "Discrepancies should be clarified and handled through fair verification procedures.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "What is candidate experience?",
    options: { A: "The candidate's overall perception of the recruitment process", B: "Only the candidate's previous job experience", C: "The recruiter's total years of service", D: "The company's annual revenue" },
    correct_option: "A",
    explanation: "Candidate experience includes communication, application, interviews and recruitment outcomes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Candidate Screening",
    question_text: "Why should rejected candidates receive professional communication?",
    options: { A: "It maintains respect and supports a positive employer reputation", B: "It guarantees that every rejected candidate will reapply", C: "It removes the need to maintain recruitment records", D: "It automatically creates a job vacancy" },
    correct_option: "A",
    explanation: "Respectful communication maintains professionalism and a positive candidate experience.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "What is an interview panel?",
    options: { A: "A group of interviewers who assess a candidate", B: "A group of payroll deductions", C: "A group of office suppliers", D: "A list of customer complaints" },
    correct_option: "A",
    explanation: "An interview panel consists of multiple people evaluating a candidate for a role.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "What is an interview schedule?",
    options: { A: "A planned arrangement of interview dates, times and participants", B: "A list of employee salary deductions", C: "A record of office assets", D: "A schedule of customer repayments" },
    correct_option: "A",
    explanation: "Interview schedules coordinate candidates, interviewers and available time slots.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "What is a behavioural interview question designed to assess?",
    options: { A: "How a candidate handled situations in the past", B: "The candidate's favourite food", C: "The candidate's personal shopping habits", D: "The candidate's family income" },
    correct_option: "A",
    explanation: "Behavioural questions explore past actions as evidence of job-related competencies.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "What does the STAR method stand for in interviews?",
    options: { A: "Situation, Task, Action, Result", B: "Salary, Training, Attendance, Review", C: "Selection, Testing, Approval, Recruitment", D: "Skills, Target, Appraisal, Retention" },
    correct_option: "A",
    explanation: "STAR is a structured framework for describing a situation, task, action and result.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "What is interviewer bias?",
    options: { A: "An unfair influence on evaluation caused by personal assumptions or preferences", B: "A standard job-related scoring method", C: "A documented interview schedule", D: "A candidate's technical qualification" },
    correct_option: "A",
    explanation: "Interviewer bias can distort candidate assessment and reduce fairness.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "What is an interview debrief?",
    options: { A: "A discussion among interviewers to review candidate evidence and feedback", B: "A salary deduction statement", C: "A customer complaint report", D: "A company asset purchase order" },
    correct_option: "A",
    explanation: "Debriefs help interviewers compare evidence and agree on an informed selection decision.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "What should an interviewer do when a candidate requests clarification about a question?",
    options: { A: "Explain the question neutrally without suggesting the desired answer", B: "Refuse to communicate under any circumstances", C: "Provide the correct answer immediately", D: "End the interview without explanation" },
    correct_option: "A",
    explanation: "Neutral clarification helps candidates understand questions while preserving assessment fairness.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "Why should interview feedback be recorded promptly?",
    options: { A: "To preserve accurate observations and support consistent decisions", B: "To publish candidate information online", C: "To avoid evaluating candidates", D: "To replace all interview questions" },
    correct_option: "A",
    explanation: "Prompt documentation reduces reliance on memory and supports evidence-based decisions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "What is a virtual interview?",
    options: { A: "An interview conducted through a digital communication platform", B: "An interview conducted only through printed letters", C: "An interview without any candidate", D: "An interview used only for payroll approval" },
    correct_option: "A",
    explanation: "Virtual interviews use video or other digital communication tools.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Interview Management",
    question_text: "A recruiter schedules 8 interviews per day for 5 days. How many interview slots are scheduled?",
    options: { A: "30", B: "35", C: "40", D: "45" },
    correct_option: "C",
    explanation: "Total slots = 8 x 5 = 40.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Employee Engagement",
    question_text: "What is an employee engagement initiative?",
    options: { A: "An activity designed to improve employee connection and participation", B: "A method for calculating customer interest", C: "A process for approving company loans", D: "A system for recording office electricity use" },
    correct_option: "A",
    explanation: "Engagement initiatives encourage participation, communication and workplace connection.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement",
    question_text: "What is an employee town hall?",
    options: { A: "A group meeting where leadership shares updates and employees can raise questions", B: "A private salary calculation sheet", C: "A customer payment counter", D: "A recruitment agency contract" },
    correct_option: "A",
    explanation: "Town halls support organization-wide communication and employee interaction with leadership.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement",
    question_text: "What is an employee pulse survey?",
    options: { A: "A short, frequent survey that gathers feedback on employee experience", B: "A medical test required for every salary payment", C: "A method for calculating attendance penalties", D: "A report of customer bank transactions" },
    correct_option: "A",
    explanation: "Pulse surveys collect timely feedback on selected workplace topics.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement",
    question_text: "What is an employee suggestion scheme?",
    options: { A: "A process that allows employees to submit ideas for workplace improvement", B: "A process for approving all customer loans", C: "A scheme that guarantees every employee a promotion", D: "A system for recording only absences" },
    correct_option: "A",
    explanation: "Suggestion schemes encourage employees to contribute ideas and identify improvements.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement",
    question_text: "Why are employee recognition programmes useful?",
    options: { A: "They acknowledge contributions and can encourage positive workplace behaviour", B: "They remove the need for fair compensation", C: "They guarantee that no employee will resign", D: "They replace performance management" },
    correct_option: "A",
    explanation: "Recognition can reinforce valued contributions and improve workplace motivation.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement",
    question_text: "What is employee wellness?",
    options: { A: "Organizational support for employees' overall well-being", B: "A method of calculating annual turnover", C: "A process for approving recruitment budgets", D: "A type of payroll deduction" },
    correct_option: "A",
    explanation: "Employee wellness programmes may support physical, mental and social well-being.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement",
    question_text: "What should HR do when survey feedback identifies low employee morale?",
    options: { A: "Analyze feedback, identify causes and develop appropriate improvement actions", B: "Delete the survey results", C: "Blame employees without investigation", D: "Publish individual responses without permission" },
    correct_option: "A",
    explanation: "Feedback should be analyzed and translated into appropriate, measurable actions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Leadership and Management",
    question_text: "What is a span of control?",
    options: { A: "The number of employees directly reporting to a manager", B: "The total annual salary of a department", C: "The number of company branches", D: "The number of candidates interviewed in a year" },
    correct_option: "A",
    explanation: "Span of control describes how many direct reports a manager supervises.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Leadership and Management",
    question_text: "What is a reporting manager?",
    options: { A: "The person to whom an employee directly reports for work-related supervision", B: "A person who manages customer bank accounts", C: "A person responsible only for office cleaning", D: "An external job applicant" },
    correct_option: "A",
    explanation: "A reporting manager supervises an employee's work and provides direction or feedback.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Management",
    question_text: "What is democratic leadership?",
    options: { A: "A leadership approach that encourages team participation in decisions", B: "A leadership approach that never accepts feedback", C: "A system where no one is accountable", D: "A method of calculating payroll" },
    correct_option: "A",
    explanation: "Democratic leadership involves employees in discussion and decision-making where appropriate.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Leadership and Management",
    question_text: "What is autocratic leadership?",
    options: { A: "A leadership style where the leader makes decisions with limited team participation", B: "A style where every decision is made by customers", C: "A style with no management authority", D: "A method of employee payroll processing" },
    correct_option: "A",
    explanation: "Autocratic leadership centralizes decision-making authority with the leader.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Leadership and Management",
    question_text: "What is team coordination?",
    options: { A: "Organizing people and activities so that work is completed toward shared objectives", B: "Assigning unrelated tasks without communication", C: "Preventing team members from sharing information", D: "Calculating individual tax returns" },
    correct_option: "A",
    explanation: "Coordination aligns responsibilities, timing and communication across team members.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Management",
    question_text: "What is accountability in management?",
    options: { A: "Being answerable for assigned responsibilities and results", B: "Transferring every task to another employee", C: "Avoiding performance reporting", D: "Removing all workplace procedures" },
    correct_option: "A",
    explanation: "Accountability means accepting responsibility for actions and expected outcomes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Management",
    question_text: "What is a management escalation?",
    options: { A: "Raising an issue to a higher authority when it requires additional attention or decision-making", B: "Deleting an employee's performance record", C: "Approving leave without review", D: "Changing payroll figures without authorization" },
    correct_option: "A",
    explanation: "Escalation ensures issues reach the appropriate level for resolution.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Leadership and Management",
    question_text: "A manager supervises 4 team leaders, and each team leader supervises 6 employees. How many employees report to the team leaders in total?",
    options: { A: "10", B: "18", C: "24", D: "30" },
    correct_option: "C",
    explanation: "Total employees reporting to team leaders = 4 x 6 = 24.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Workplace Communication",
    question_text: "What is active listening?",
    options: { A: "Giving full attention, understanding the speaker and responding thoughtfully", B: "Interrupting every speaker", C: "Ignoring questions while appearing busy", D: "Repeating information without understanding it" },
    correct_option: "A",
    explanation: "Active listening involves attention, clarification and appropriate responses.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Communication",
    question_text: "What is professional email etiquette?",
    options: { A: "Communicating clearly, respectfully and with an appropriate subject and tone", B: "Using insulting language in every email", C: "Sending confidential records to unknown recipients", D: "Leaving every email without context" },
    correct_option: "A",
    explanation: "Professional email etiquette promotes clear and respectful workplace communication.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Communication",
    question_text: "What is non-verbal communication?",
    options: { A: "Communication through gestures, facial expressions, posture and other non-spoken signals", B: "Communication only through formal letters", C: "Communication through salary slips", D: "Communication through payroll software only" },
    correct_option: "A",
    explanation: "Non-verbal communication includes body language and other signals beyond spoken words.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Communication",
    question_text: "What should HR do when communicating a sensitive policy change?",
    options: { A: "Explain the change clearly, respectfully and through appropriate channels", B: "Spread incomplete information through rumours", C: "Hide the effective date", D: "Share unrelated employee records" },
    correct_option: "A",
    explanation: "Sensitive changes require accurate, timely and appropriate communication.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Communication",
    question_text: "What is meeting minutes documentation?",
    options: { A: "A written record of key discussions, decisions and action items", B: "A record of employee medical details", C: "A calculation of meeting room rent", D: "A list of office lunch orders" },
    correct_option: "A",
    explanation: "Meeting minutes preserve important outcomes and responsibilities from a meeting.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Communication",
    question_text: "Why should action items have assigned owners and deadlines?",
    options: { A: "To clarify responsibility and support timely completion", B: "To remove accountability", C: "To prevent progress tracking", D: "To avoid communicating expectations" },
    correct_option: "A",
    explanation: "Owners and deadlines make follow-up and accountability clearer.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Communication",
    question_text: "What is upward communication?",
    options: { A: "Communication from employees to higher levels of management", B: "Communication from customers to suppliers only", C: "Communication between two unrelated companies", D: "Communication from management to employees only" },
    correct_option: "A",
    explanation: "Upward communication allows employees to share information and feedback with management.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Communication",
    question_text: "What is horizontal communication?",
    options: { A: "Communication between people or teams at similar organizational levels", B: "Communication only between directors and customers", C: "Communication from an employee to a government department only", D: "Communication that occurs only outside the workplace" },
    correct_option: "A",
    explanation: "Horizontal communication supports coordination among peers and departments at similar levels.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "What is a conflict of interest?",
    options: { A: "A situation where personal interests may improperly influence professional decisions", B: "A normal team meeting", C: "A scheduled performance review", D: "A routine attendance correction" },
    correct_option: "A",
    explanation: "A conflict of interest occurs when personal interests could compromise professional judgment.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "What should an employee do when offered an improper personal benefit by a vendor?",
    options: { A: "Follow the organization's ethics policy and report or disclose the offer as required", B: "Accept it secretly", C: "Change the vendor selection without review", D: "Share confidential company data in return" },
    correct_option: "A",
    explanation: "Employees should follow conflict-of-interest and anti-bribery policies.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "What is professional integrity?",
    options: { A: "Acting honestly and consistently with ethical and professional standards", B: "Changing records to avoid responsibility", C: "Sharing confidential information for personal gain", D: "Making promises that cannot be fulfilled" },
    correct_option: "A",
    explanation: "Integrity requires honesty, accountability and ethical conduct.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "What is whistleblowing?",
    options: { A: "Reporting suspected wrongdoing or misconduct through appropriate channels", B: "Sharing office gossip for entertainment", C: "Announcing employee birthdays", D: "Publishing salary information without authorization" },
    correct_option: "A",
    explanation: "Whistleblowing involves raising concerns about suspected misconduct or wrongdoing.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "Why should disciplinary decisions be documented?",
    options: { A: "To maintain a clear record of facts, process and decisions", B: "To publicly shame employees", C: "To avoid hearing the employee's response", D: "To replace company policy" },
    correct_option: "A",
    explanation: "Documentation supports consistency, fairness and accountability in disciplinary processes.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "What is retaliation in a workplace context?",
    options: { A: "Taking adverse action against someone for raising a protected concern or participating in a complaint process", B: "Providing fair performance feedback", C: "Approving annual leave", D: "Conducting routine training" },
    correct_option: "A",
    explanation: "Retaliation can discourage reporting and may violate applicable law or organizational policy.",
    difficulty: "HARD"
  },
  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "What is equal opportunity in employment?",
    options: { A: "Providing fair access to employment decisions based on relevant criteria without unlawful discrimination", B: "Selecting candidates based only on personal connections", C: "Rejecting every applicant from a different city", D: "Promoting employees without any evaluation" },
    correct_option: "A",
    explanation: "Equal opportunity requires fair and lawful treatment in recruitment and employment decisions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "What is data privacy in HR?",
    options: { A: "Protecting personal information and processing it for legitimate authorized purposes", B: "Publishing employee identity documents online", C: "Sharing payroll passwords with all staff", D: "Collecting unrelated information without a purpose" },
    correct_option: "A",
    explanation: "HR must handle personal information responsibly and follow applicable privacy requirements.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "What should HR do if a manager requests an unauthorized change to an employee's record?",
    options: { A: "Decline the unauthorized change and follow the approved correction process", B: "Make the change without evidence", C: "Delete the original record", D: "Share the employee's information publicly" },
    correct_option: "A",
    explanation: "Employee records should only be changed through authorized, documented procedures.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Ethics",
    question_text: "What is ethical recruitment?",
    options: { A: "A fair and transparent hiring process based on relevant criteria and informed candidate consent", B: "Collecting fees secretly from candidates", C: "Misrepresenting salary and job responsibilities", D: "Selecting candidates based on unrelated personal preferences" },
    correct_option: "A",
    explanation: "Ethical recruitment protects candidate interests and promotes fair selection.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is an HR service request?",
    options: { A: "A request for assistance with an employee-related administrative matter", B: "A request to purchase customer data", C: "A request to change company ownership", D: "A request to approve a customer credit card" },
    correct_option: "A",
    explanation: "HR service requests cover matters such as letters, records, benefits and employee support.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is a standard operating procedure?",
    options: { A: "A documented set of steps for performing a process consistently", B: "An informal office rumour", C: "A list of employee personal preferences", D: "A document containing only annual salaries" },
    correct_option: "A",
    explanation: "An SOP documents repeatable steps and responsibilities for a process.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is process compliance?",
    options: { A: "Following established procedures, policies and applicable requirements", B: "Ignoring approved procedures whenever convenient", C: "Changing records without authorization", D: "Avoiding all documentation" },
    correct_option: "A",
    explanation: "Process compliance helps ensure work is performed according to approved standards.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is an HR workflow?",
    options: { A: "A sequence of tasks and approvals used to complete an HR process", B: "A list of company products", C: "A schedule of customer repayments", D: "A record of office electricity consumption" },
    correct_option: "A",
    explanation: "HR workflows define the steps, participants and approvals involved in HR activities.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is an approval hierarchy?",
    options: { A: "A defined sequence of authority levels that approve particular requests or decisions", B: "A list of employee birthdays", C: "A customer service call script", D: "A record of company vehicles" },
    correct_option: "A",
    explanation: "Approval hierarchies clarify who is authorized to approve different requests.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is a service-level agreement in HR operations?",
    options: { A: "A defined expectation for service delivery, such as response or resolution time", B: "An employee's personal loan agreement", C: "A document used only for office rent", D: "A candidate's interview scorecard" },
    correct_option: "A",
    explanation: "An SLA defines expected service standards and timelines.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is root cause analysis?",
    options: { A: "Identifying the underlying reason a problem occurred", B: "Assigning blame without investigation", C: "Deleting the record of a problem", D: "Preparing a salary statement" },
    correct_option: "A",
    explanation: "Root cause analysis investigates why a problem happened so corrective action can address its source.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is corrective action?",
    options: { A: "An action taken to address the cause of an identified problem", B: "A routine birthday celebration", C: "An automatic salary increment", D: "A method of preparing interview questions" },
    correct_option: "A",
    explanation: "Corrective action aims to prevent recurrence by addressing the cause of a problem.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is process improvement?",
    options: { A: "Making changes to increase the effectiveness, quality or efficiency of a process", B: "Adding unnecessary approval steps", C: "Removing all process records", D: "Repeating the same error without review" },
    correct_option: "A",
    explanation: "Process improvement seeks better results through analysis and appropriate changes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Operations and Process Management",
    question_text: "What is a process bottleneck?",
    options: { A: "A stage that restricts the overall flow or speed of work", B: "A successful employee promotion", C: "A completed recruitment file", D: "A type of employee benefit" },
    correct_option: "A",
    explanation: "A bottleneck limits process throughput and can create delays.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Organization Development",
    question_text: "What is organizational development?",
    options: { A: "A planned effort to improve organizational effectiveness and capability", B: "A process of changing employee bank accounts", C: "A method of calculating customer interest", D: "A system for recording office visitors" },
    correct_option: "A",
    explanation: "Organizational development uses planned interventions to improve how an organization functions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Organization Development",
    question_text: "What is change management?",
    options: { A: "A structured approach to helping people and organizations move through change", B: "A process of deleting all company policies", C: "A method of preparing payroll", D: "A system for issuing customer cards" },
    correct_option: "A",
    explanation: "Change management helps communicate, implement and sustain organizational changes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Organization Development",
    question_text: "What is resistance to change?",
    options: { A: "Reluctance or opposition to a proposed change", B: "An employee's approved annual leave", C: "A completed recruitment process", D: "A salary payment adjustment" },
    correct_option: "A",
    explanation: "Resistance may arise from uncertainty, lack of information or concerns about the impact of change.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Organization Development",
    question_text: "Why is stakeholder communication important during organizational change?",
    options: { A: "It helps affected people understand the change, its reasons and their responsibilities", B: "It prevents employees from asking questions", C: "It removes the need for planning", D: "It guarantees that no implementation issue will occur" },
    correct_option: "A",
    explanation: "Clear stakeholder communication supports understanding, participation and implementation.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Organization Development",
    question_text: "What is a change champion?",
    options: { A: "A person who supports and encourages adoption of an organizational change", B: "A person who prevents all workplace communication", C: "A person responsible only for payroll deductions", D: "A person who approves customer loans" },
    correct_option: "A",
    explanation: "Change champions help communicate and support new ways of working.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Organization Development",
    question_text: "What is job rotation?",
    options: { A: "Moving employees between different roles or tasks to broaden experience", B: "Changing employee salary every week", C: "Moving office furniture between rooms", D: "Replacing every employee annually" },
    correct_option: "A",
    explanation: "Job rotation can broaden employee skills and understanding of different functions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Organization Development",
    question_text: "What is job enlargement?",
    options: { A: "Increasing the range of tasks performed at a similar level of responsibility", B: "Promoting an employee to a senior management position", C: "Reducing every employee's work hours", D: "Removing all job responsibilities" },
    correct_option: "A",
    explanation: "Job enlargement expands the number or variety of tasks within a role.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Organization Development",
    question_text: "What is job enrichment?",
    options: { A: "Increasing the depth of a role through greater responsibility and decision-making", B: "Adding unrelated administrative paperwork only", C: "Reducing an employee's authority", D: "Removing all performance expectations" },
    correct_option: "A",
    explanation: "Job enrichment gives employees greater responsibility, autonomy or meaningful challenge.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Organization Development",
    question_text: "What is a succession plan used for?",
    options: { A: "Preparing potential replacements for critical positions", B: "Scheduling annual office cleaning", C: "Calculating customer interest rates", D: "Preparing employee lunch menus" },
    correct_option: "A",
    explanation: "Succession planning reduces disruption by preparing people for important future roles.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Employee Relations and Conflict Resolution",
    question_text: "What is workplace harassment?",
    options: { A: "Unwelcome conduct that may create an intimidating, hostile or offensive work environment", B: "A routine performance review", C: "A scheduled team meeting", D: "A normal salary payment" },
    correct_option: "A",
    explanation: "Harassment involves unwelcome conduct and should be addressed under applicable law and policy.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations and Conflict Resolution",
    question_text: "What should HR do after receiving a serious workplace misconduct complaint?",
    options: { A: "Follow the prescribed complaint and investigation process while protecting confidentiality", B: "Publish the complaint on social media", C: "Destroy the complaint immediately", D: "Punish the accused without examining facts" },
    correct_option: "A",
    explanation: "Serious complaints require a fair, confidential and appropriately documented process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations and Conflict Resolution",
    question_text: "What is natural justice in disciplinary proceedings?",
    options: { A: "Fair procedures that include an opportunity to respond and an impartial decision process", B: "Automatic punishment without hearing the employee", C: "Allowing only one manager to provide evidence", D: "Avoiding documentation of the decision" },
    correct_option: "A",
    explanation: "Natural justice includes fairness, impartiality and an opportunity to be heard.",
    difficulty: "HARD"
  },
  {
    role_category: "HR",
    topic: "Employee Relations and Conflict Resolution",
    question_text: "What is a disciplinary inquiry?",
    options: { A: "A formal examination of alleged misconduct under an applicable procedure", B: "A routine employee birthday meeting", C: "A customer satisfaction survey", D: "A process for calculating leave balances" },
    correct_option: "A",
    explanation: "A disciplinary inquiry examines allegations and evidence through a fair procedure.",
    difficulty: "HARD"
  },
  {
    role_category: "HR",
    topic: "Employee Relations and Conflict Resolution",
    question_text: "What is insubordination in the workplace?",
    options: { A: "A serious refusal to follow a lawful and reasonable work instruction", B: "Asking a manager a respectful question", C: "Applying for approved leave", D: "Providing constructive feedback" },
    correct_option: "A",
    explanation: "Insubordination generally involves refusal to follow a lawful and reasonable instruction, subject to context and applicable rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations and Conflict Resolution",
    question_text: "What is mediation confidentiality?",
    options: { A: "Protecting mediation discussions according to applicable rules and agreed terms", B: "Publishing every statement made during mediation", C: "Sharing personal information with unrelated staff", D: "Deleting all official workplace records" },
    correct_option: "A",
    explanation: "Confidentiality supports open discussion, subject to applicable legal and policy exceptions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations and Conflict Resolution",
    question_text: "What is a workplace code of conduct?",
    options: { A: "A document describing expected standards of professional behaviour", B: "A list of customer bank balances", C: "A company's monthly profit statement", D: "A document containing only office addresses" },
    correct_option: "A",
    explanation: "A code of conduct sets expectations for ethical and professional workplace behaviour.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations and Conflict Resolution",
    question_text: "What is a workplace retaliation concern?",
    options: { A: "A concern that someone has been treated adversely for raising a complaint or protected issue", B: "A request for an employee ID card", C: "A request for a salary slip", D: "A routine shift change" },
    correct_option: "A",
    explanation: "Retaliation concerns should be reviewed carefully under applicable law and organizational policy.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations and Conflict Resolution",
    question_text: "What is a fair workplace investigation?",
    options: { A: "An impartial review of relevant facts, evidence and responses", B: "A decision based only on rumours", C: "A process that ignores evidence from one side", D: "A public discussion of confidential allegations" },
    correct_option: "A",
    explanation: "Fair investigations rely on relevant evidence, impartiality and appropriate confidentiality.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Workplace Safety and Well-being",
    question_text: "What is occupational health and safety?",
    options: { A: "The protection of employees' health and safety in the workplace", B: "A process for calculating company profit", C: "A recruitment advertising method", D: "A system for approving salary advances" },
    correct_option: "A",
    explanation: "Occupational health and safety focuses on preventing workplace injury and illness.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Well-being",
    question_text: "What is a workplace hazard?",
    options: { A: "A source or situation with the potential to cause harm", B: "An approved annual leave request", C: "A completed training certificate", D: "A normal payroll entry" },
    correct_option: "A",
    explanation: "Hazards may cause injury, illness or damage if not properly controlled.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Well-being",
    question_text: "What is an incident report?",
    options: { A: "A documented record of a workplace event such as an injury, near miss or safety concern", B: "A monthly employee birthday list", C: "A customer marketing brochure", D: "A record of company profits" },
    correct_option: "A",
    explanation: "Incident reports document events so they can be investigated and addressed.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Well-being",
    question_text: "What is a near miss?",
    options: { A: "An event that could have caused harm but did not result in injury or damage", B: "A completed employee promotion", C: "A successful salary payment", D: "A planned training session" },
    correct_option: "A",
    explanation: "Near misses provide opportunities to identify and control hazards before harm occurs.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Well-being",
    question_text: "What is ergonomics?",
    options: { A: "Designing work and workplaces to fit people's capabilities and reduce strain", B: "Calculating annual employee bonuses", C: "A process for selecting job applicants", D: "A method for approving bank transfers" },
    correct_option: "A",
    explanation: "Ergonomics aims to improve safety, comfort and efficiency by fitting work to people.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Well-being",
    question_text: "Why should workplace emergency contact information be maintained?",
    options: { A: "To support timely communication during emergencies", B: "To send unrelated advertisements", C: "To publish employee personal details", D: "To replace the organization's safety plan" },
    correct_option: "A",
    explanation: "Current emergency contacts support communication when urgent assistance is needed.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Well-being",
    question_text: "What is a first-aid arrangement at work intended to provide?",
    options: { A: "Initial assistance to someone who becomes injured or unwell", B: "A guarantee that no accident can occur", C: "A replacement for all medical treatment", D: "A method for approving employee leave" },
    correct_option: "A",
    explanation: "First aid provides immediate initial care while further medical assistance is arranged if needed.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Well-being",
    question_text: "What should an employee do after identifying an unsafe workplace condition?",
    options: { A: "Report it through the designated safety channel and follow appropriate precautions", B: "Ignore it permanently", C: "Hide the condition from the safety team", D: "Encourage others to use the unsafe equipment" },
    correct_option: "A",
    explanation: "Prompt reporting allows the organization to assess and control workplace risks.",
    difficulty: "EASY"
  },
    {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "What is HR analytics?",
    options: { A: "Using workforce data to support HR decisions", B: "Preparing customer loan statements", C: "Managing office transport only", D: "Calculating company electricity bills" },
    correct_option: "A",
    explanation: "HR analytics uses employee and workforce information to identify patterns and support decisions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "What is headcount?",
    options: { A: "The number of employees in an organization or group", B: "The total number of office computers", C: "The number of customers served", D: "The total annual salary expense only" },
    correct_option: "A",
    explanation: "Headcount measures the number of employees at a given point or during a defined period.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "What does employee turnover rate measure?",
    options: { A: "The proportion of employees who leave during a period", B: "The number of employees promoted", C: "The percentage of office space occupied", D: "The number of job applications received" },
    correct_option: "A",
    explanation: "Turnover rate measures employee separations relative to a defined workforce base.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "A company starts a month with 100 employees and 5 leave during that month. What is the simple turnover rate using starting headcount?",
    options: { A: "2%", B: "5%", C: "10%", D: "15%" },
    correct_option: "B",
    explanation: "Simple rate = 5 departures divided by 100 starting employees, multiplied by 100 = 5%.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "What is absenteeism rate?",
    options: { A: "A measure of employee absence relative to scheduled working time", B: "A measure of employee promotions", C: "A measure of recruitment advertising cost", D: "A measure of customer satisfaction" },
    correct_option: "A",
    explanation: "Absenteeism rate tracks absence against a defined measure of scheduled work time.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "What is time-to-hire?",
    options: { A: "The time taken to fill a vacancy, commonly measured from a defined hiring milestone to acceptance", B: "The time an employee spends on lunch", C: "The time taken to approve a salary increment", D: "The time required to calculate payroll tax" },
    correct_option: "A",
    explanation: "Time-to-hire measures recruitment speed using clearly defined start and end points.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "What is cost-per-hire?",
    options: { A: "The average recruitment cost for each person hired", B: "The monthly salary of every employee", C: "The annual office maintenance cost", D: "The total value of employee benefits" },
    correct_option: "A",
    explanation: "Cost-per-hire divides relevant recruitment expenses by the number of hires.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "A company spends Rs. 60,000 on recruitment and hires 12 employees. What is its cost-per-hire?",
    options: { A: "Rs. 3,000", B: "Rs. 4,000", C: "Rs. 5,000", D: "Rs. 6,000" },
    correct_option: "C",
    explanation: "Cost-per-hire = Rs. 60,000 divided by 12 = Rs. 5,000.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "What is quality of hire?",
    options: { A: "An assessment of how effectively new employees perform and contribute", B: "The number of interview rooms available", C: "The amount spent on office furniture", D: "The number of resumes received" },
    correct_option: "A",
    explanation: "Quality of hire evaluates hiring outcomes through measures such as performance, retention and role fit.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "Why should HR define a consistent formula for workforce metrics?",
    options: { A: "To make comparisons meaningful and reduce inconsistent reporting", B: "To change results whenever required", C: "To avoid checking data quality", D: "To prevent managers from understanding reports" },
    correct_option: "A",
    explanation: "Consistent definitions allow reliable comparisons across teams and periods.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "HR Information Systems",
    question_text: "What is the primary purpose of an employee database?",
    options: { A: "To maintain organized employee-related information", B: "To store public customer passwords", C: "To manage competitor information", D: "To replace every HR policy" },
    correct_option: "A",
    explanation: "An employee database stores relevant workforce records for authorized business use.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Information Systems",
    question_text: "What is role-based access control?",
    options: { A: "Giving system permissions according to a user's assigned role", B: "Allowing everyone to access all records", C: "Sharing one password across departments", D: "Removing all login verification" },
    correct_option: "A",
    explanation: "Role-based access control limits access according to assigned responsibilities and permissions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Information Systems",
    question_text: "Why should employee records have an audit trail?",
    options: { A: "To track important changes and identify who made them", B: "To increase duplicate employee entries", C: "To allow unrecorded changes", D: "To publish confidential information" },
    correct_option: "A",
    explanation: "Audit trails support traceability, accountability and review of record changes.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Information Systems",
    question_text: "What is data validation in an HR system?",
    options: { A: "Checking that entered information meets defined rules and formats", B: "Deleting all employee information", C: "Sharing records with unauthorized users", D: "Changing employee details without approval" },
    correct_option: "A",
    explanation: "Validation helps prevent incomplete, inconsistent or incorrectly formatted data.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Information Systems",
    question_text: "What is data backup?",
    options: { A: "Creating a recoverable copy of important information", B: "Deleting the original records permanently", C: "Sending passwords to all employees", D: "Changing employee job titles" },
    correct_option: "A",
    explanation: "Backups help restore information after accidental deletion, corruption or system failure.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Information Systems",
    question_text: "What is a duplicate employee record?",
    options: { A: "More than one record representing the same employee", B: "A record containing an approved promotion", C: "A record of an employee's training", D: "A report of monthly attendance" },
    correct_option: "A",
    explanation: "Duplicate records can cause errors in payroll, reporting and employee administration.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Information Systems",
    question_text: "What should HR do if an employee's personal details are incorrect in the HR system?",
    options: { A: "Verify the correction and update it through the authorized process", B: "Ignore the error permanently", C: "Create an unrelated duplicate profile", D: "Share the incorrect record publicly" },
    correct_option: "A",
    explanation: "Employee data should be corrected using verification and authorized update procedures.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Information Systems",
    question_text: "What is system downtime?",
    options: { A: "A period when a system is unavailable for normal use", B: "A scheduled employee promotion", C: "A type of salary deduction", D: "A candidate interview stage" },
    correct_option: "A",
    explanation: "Downtime is a period when a system or service cannot be used as intended.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Information Systems",
    question_text: "Why should HR users log out of shared computers after use?",
    options: { A: "To reduce unauthorized access to employee information", B: "To increase the number of system users", C: "To delete all attendance data", D: "To disable the organization's backup system" },
    correct_option: "A",
    explanation: "Logging out helps protect confidential records from unauthorized access.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "HR Compliance and Labour Regulations",
    question_text: "What is statutory compliance in HR?",
    options: { A: "Following applicable laws and mandatory regulatory requirements", B: "Following informal office rumours", C: "Allowing managers to ignore legal requirements", D: "Using only verbal employment agreements" },
    correct_option: "A",
    explanation: "Statutory compliance means meeting applicable legal obligations relating to employment and the workplace.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Compliance and Labour Regulations",
    question_text: "What does EPF stand for in India?",
    options: { A: "Employees' Provident Fund", B: "Employee Payment Facility", C: "Employment Pension Formula", D: "Employer Payroll Framework" },
    correct_option: "A",
    explanation: "EPF stands for Employees' Provident Fund.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Compliance and Labour Regulations",
    question_text: "What is the purpose of Employees' State Insurance?",
    options: { A: "To provide eligible insured employees with specified social security and medical benefits", B: "To provide company vehicles to managers", C: "To pay recruitment agency fees", D: "To finance employee entertainment events" },
    correct_option: "A",
    explanation: "ESI provides specified medical and social security benefits to eligible insured persons and their families.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Compliance and Labour Regulations",
    question_text: "What does POSH refer to in Indian workplace compliance?",
    options: { A: "Prevention of Sexual Harassment", B: "Payment of Staff Holidays", C: "Protection of Salary History", D: "Preparation of Staff Hiring" },
    correct_option: "A",
    explanation: "POSH refers to the framework for prevention, prohibition and redressal of sexual harassment at the workplace.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Compliance and Labour Regulations",
    question_text: "What is the role of an Internal Committee under the POSH framework where required?",
    options: { A: "To receive and address workplace sexual harassment complaints through the prescribed process", B: "To approve all employee salary increments", C: "To manage customer credit applications", D: "To prepare monthly sales reports" },
    correct_option: "A",
    explanation: "The Internal Committee handles complaints under the applicable POSH legal framework.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Compliance and Labour Regulations",
    question_text: "What is a statutory register?",
    options: { A: "A record maintained to meet an applicable legal or regulatory requirement", B: "A personal diary maintained by an employee", C: "A list of office snacks", D: "A record of customer preferences only" },
    correct_option: "A",
    explanation: "Statutory registers document information required under applicable laws and rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Compliance and Labour Regulations",
    question_text: "Why should HR monitor changes in applicable labour laws?",
    options: { A: "To keep policies and practices aligned with current legal requirements", B: "To avoid updating any workplace procedure", C: "To remove all employee records", D: "To replace employee training with advertisements" },
    correct_option: "A",
    explanation: "Monitoring legal changes helps the organization maintain compliance as requirements evolve.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Compliance and Labour Regulations",
    question_text: "What should HR do before applying a statutory deduction to an employee's pay?",
    options: { A: "Verify the applicable law, eligibility, calculation and required records", B: "Choose an arbitrary amount", C: "Deduct the same amount from everyone without checking eligibility", D: "Avoid recording the deduction" },
    correct_option: "A",
    explanation: "Statutory deductions must follow applicable rules and be correctly documented.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "What is a payslip?",
    options: { A: "A document showing salary components and deductions for a pay period", B: "A candidate's interview invitation", C: "A company product catalogue", D: "A customer credit card statement" },
    correct_option: "A",
    explanation: "A payslip provides a breakdown of earnings and deductions for a salary period.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "What is payroll reconciliation?",
    options: { A: "Checking payroll figures against supporting records and financial totals", B: "Scheduling candidate interviews", C: "Planning employee training topics", D: "Preparing an office seating chart" },
    correct_option: "A",
    explanation: "Payroll reconciliation helps identify differences and errors before or after salary processing.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "What is arrears payment?",
    options: { A: "Payment of an amount owed for an earlier period", B: "A payment made only to new candidates", C: "A deduction for office supplies", D: "A payment for future services only" },
    correct_option: "A",
    explanation: "Salary arrears are amounts payable for a previous period due to a correction or delayed adjustment.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "What is a payroll variance?",
    options: { A: "A difference between expected and actual payroll figures", B: "A list of employee hobbies", C: "A record of office visitors", D: "A candidate's technical assessment score" },
    correct_option: "A",
    explanation: "Payroll variance analysis identifies differences that may require investigation.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "An employee's gross salary is Rs. 30,000 and total deductions are Rs. 3,000. What is the net salary?",
    options: { A: "Rs. 26,000", B: "Rs. 27,000", C: "Rs. 28,000", D: "Rs. 33,000" },
    correct_option: "B",
    explanation: "Net salary = Rs. 30,000 - Rs. 3,000 = Rs. 27,000.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "Why should payroll changes be approved and documented?",
    options: { A: "To maintain accuracy, authorization and an audit trail", B: "To allow unexplained salary changes", C: "To prevent employees from receiving payslips", D: "To avoid payroll reconciliation" },
    correct_option: "A",
    explanation: "Approved documentation helps prevent errors and unauthorized payroll changes.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "What should HR do if an employee reports an incorrect salary payment?",
    options: { A: "Check attendance, salary structure, approved changes and payroll calculations", B: "Dismiss the complaint without checking", C: "Change the salary record without evidence", D: "Ask the employee to contact unrelated customers" },
    correct_option: "A",
    explanation: "Payroll complaints should be investigated using relevant records and calculations.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Leave and Attendance Management",
    question_text: "What is biometric attendance?",
    options: { A: "Attendance recording using a person's biometric identifier", B: "Attendance recording through customer invoices", C: "Attendance calculated from salary alone", D: "Attendance based on employee birthdays" },
    correct_option: "A",
    explanation: "Biometric systems may use fingerprints, facial recognition or other biometric identifiers.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leave and Attendance Management",
    question_text: "What is an attendance regularization request?",
    options: { A: "A request to correct or explain a recorded attendance exception", B: "A request to change company ownership", C: "A request to approve a customer loan", D: "A request to purchase office furniture" },
    correct_option: "A",
    explanation: "Regularization requests address attendance discrepancies through an approved process.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leave and Attendance Management",
    question_text: "What is a leave balance?",
    options: { A: "The amount of leave available to an employee under applicable policy", B: "The employee's total bank balance", C: "The total number of office holidays in every year", D: "The number of customer complaints received" },
    correct_option: "A",
    explanation: "Leave balance reflects available leave after relevant credits and deductions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leave and Attendance Management",
    question_text: "What is leave encashment?",
    options: { A: "Payment for eligible unused leave according to applicable rules or policy", B: "Converting salary into a customer loan", C: "Deducting all leave from gross salary automatically", D: "Transferring leave to another employer without approval" },
    correct_option: "A",
    explanation: "Leave encashment is payment for eligible unused leave where permitted by law or policy.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Leave and Attendance Management",
    question_text: "What is a weekly off?",
    options: { A: "A designated weekly rest day for an employee", B: "An extra salary deduction", C: "A mandatory recruitment meeting", D: "A performance warning" },
    correct_option: "A",
    explanation: "A weekly off is a scheduled rest day under the applicable work schedule and rules.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leave and Attendance Management",
    question_text: "What is an attendance exception report?",
    options: { A: "A report highlighting unusual or missing attendance entries", B: "A list of employee promotions", C: "A report of customer transactions", D: "A list of recruitment advertisements" },
    correct_option: "A",
    explanation: "Exception reports help HR identify missing punches, unusual hours or attendance discrepancies.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Leave and Attendance Management",
    question_text: "An employee has 18 available leave days and uses 5 days. How many days remain?",
    options: { A: "11", B: "12", C: "13", D: "14" },
    correct_option: "C",
    explanation: "Remaining leave = 18 - 5 = 13 days.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leave and Attendance Management",
    question_text: "Why should attendance corrections require authorization?",
    options: { A: "To prevent inaccurate or unauthorized changes to working-time records", B: "To make attendance data less reliable", C: "To remove the need for employee verification", D: "To allow changes without an audit trail" },
    correct_option: "A",
    explanation: "Authorization and documentation help maintain accurate attendance records.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Leave and Attendance Management",
    question_text: "What should HR do if an employee repeatedly misses attendance punches?",
    options: { A: "Review the pattern, discuss the issue and follow the attendance policy", B: "Delete the employee's entire attendance history", C: "Automatically terminate the employee without review", D: "Ignore the issue indefinitely" },
    correct_option: "A",
    explanation: "Repeated attendance issues should be addressed consistently using facts and approved policy.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is pre-boarding?",
    options: { A: "Activities completed after offer acceptance and before the employee's joining date", B: "The annual employee appraisal process", C: "The final payroll reconciliation", D: "The employee exit interview" },
    correct_option: "A",
    explanation: "Pre-boarding prepares documents, communication and arrangements before the employee joins.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is an induction programme?",
    options: { A: "An introduction to the organization, policies, role and workplace practices", B: "A process for calculating annual profit", C: "A method for approving customer credit", D: "A process for closing employee payroll" },
    correct_option: "A",
    explanation: "Induction helps new employees understand the organization and their responsibilities.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is an onboarding checklist?",
    options: { A: "A list of tasks that must be completed when a new employee joins", B: "A list of customer complaints", C: "A list of office purchase requests", D: "A list of employee annual bonuses" },
    correct_option: "A",
    explanation: "An onboarding checklist helps track required joining and integration activities.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "Why should employee identity and qualification documents be verified?",
    options: { A: "To validate relevant information and complete required employment checks", B: "To publish the documents online", C: "To replace the employment agreement", D: "To avoid maintaining employee records" },
    correct_option: "A",
    explanation: "Verification supports accurate employee records and required pre-employment checks.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is an appointment letter?",
    options: { A: "A formal document confirming employment and relevant terms", B: "A candidate's interview feedback form", C: "A customer account statement", D: "A document used to order office supplies" },
    correct_option: "A",
    explanation: "An appointment letter formally records employment details and applicable terms.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is probation?",
    options: { A: "An initial employment period during which suitability and performance may be assessed", B: "A period when an employee is automatically unpaid", C: "A permanent ban on promotion", D: "A type of recruitment advertisement" },
    correct_option: "A",
    explanation: "Probation is an initial employment period governed by applicable terms and law.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is probation confirmation?",
    options: { A: "A formal decision confirming continued employment after the probation assessment", B: "A candidate's first interview invitation", C: "A request for office equipment", D: "An automatic salary deduction" },
    correct_option: "A",
    explanation: "Confirmation records the employer's decision after reviewing probation requirements and performance.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is a buddy system for new employees?",
    options: { A: "Pairing a new employee with an experienced colleague for practical guidance", B: "Assigning two employees the same payroll ID", C: "Requiring all employees to work in pairs permanently", D: "Replacing the employee's reporting manager" },
    correct_option: "A",
    explanation: "A buddy can help a new employee understand everyday workplace practices and contacts.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is onboarding completion?",
    options: { A: "Completion of required joining, documentation and orientation activities", B: "The candidate receiving an interview invitation", C: "The candidate submitting an application only", D: "The employee requesting a salary advance" },
    correct_option: "A",
    explanation: "Onboarding completion means required joining activities have been completed and recorded.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Employee Exit Management",
    question_text: "What is employee attrition?",
    options: { A: "The reduction in workforce when employees leave and are not necessarily replaced", B: "The number of employees attending training", C: "The total number of job applications", D: "The number of employees promoted" },
    correct_option: "A",
    explanation: "Attrition describes workforce reduction due to employee departures, depending on the metric definition.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Exit Management",
    question_text: "What is an exit interview?",
    options: { A: "A discussion with a departing employee to understand their experience and reasons for leaving", B: "A final interview before recruitment", C: "A customer loan eligibility interview", D: "A meeting to approve office purchases" },
    correct_option: "A",
    explanation: "Exit interviews can help identify workplace issues and opportunities for improvement.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Exit Management",
    question_text: "What is a relieving letter?",
    options: { A: "A document confirming that an employee has been formally relieved from employment", B: "A document inviting a candidate to interview", C: "A document approving annual leave", D: "A document confirming a salary increment" },
    correct_option: "A",
    explanation: "A relieving letter generally confirms completion of the separation process.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Exit Management",
    question_text: "What is a handover process?",
    options: { A: "Transferring relevant duties, records and pending work before an employee leaves or changes roles", B: "Transferring an employee's personal bank account", C: "Deleting all project documents", D: "Cancelling every company policy" },
    correct_option: "A",
    explanation: "A handover supports continuity by transferring responsibilities and relevant information.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Exit Management",
    question_text: "What is an involuntary separation?",
    options: { A: "An employment separation initiated by the employer", B: "A resignation initiated by the employee", C: "A voluntary internal transfer", D: "A scheduled training programme" },
    correct_option: "A",
    explanation: "Involuntary separation is initiated by the employer, subject to applicable law and procedure.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Exit Management",
    question_text: "What is a voluntary resignation?",
    options: { A: "An employee's decision to end their employment", B: "A manager's annual performance review", C: "An employer's salary correction", D: "A mandatory training assignment" },
    correct_option: "A",
    explanation: "Voluntary resignation is initiated by the employee.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Exit Management",
    question_text: "What should HR verify before closing an employee's separation record?",
    options: { A: "Required approvals, handover, asset status and applicable settlement records", B: "The employee's social media popularity", C: "The number of customers in the branch", D: "The company's advertising budget" },
    correct_option: "A",
    explanation: "A separation checklist helps ensure required exit activities are completed.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a training needs analysis?",
    options: { A: "Identifying the gap between required and existing employee skills or knowledge", B: "Calculating annual employee leave", C: "Preparing customer loan applications", D: "Listing office furniture requirements" },
    correct_option: "A",
    explanation: "Training needs analysis identifies learning requirements based on role and performance needs.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a learning objective?",
    options: { A: "A clear statement describing what a learner should know or be able to do", B: "A list of employee salary deductions", C: "A record of office maintenance expenses", D: "A statement of customer credit limits" },
    correct_option: "A",
    explanation: "Learning objectives define the expected outcomes of a training programme.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is on-the-job training?",
    options: { A: "Learning through supervised work activities in the actual job environment", B: "Learning only through annual financial statements", C: "Training without any work-related content", D: "A process for approving payroll deductions" },
    correct_option: "A",
    explanation: "On-the-job training develops skills while employees perform relevant work tasks.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is off-the-job training?",
    options: { A: "Training conducted away from normal job tasks, such as in a classroom or workshop", B: "Learning only while handling customer complaints", C: "A process for recording attendance", D: "A method for calculating employee tax" },
    correct_option: "A",
    explanation: "Off-the-job training takes place separately from routine work duties.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a competency framework?",
    options: { A: "A structured description of skills, knowledge and behaviours required for roles", B: "A list of employee home addresses", C: "A schedule of office cleaning", D: "A register of customer payments" },
    correct_option: "A",
    explanation: "Competency frameworks define the capabilities expected for different roles or levels.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is cross-training?",
    options: { A: "Training employees to perform tasks outside their usual responsibilities", B: "Training employees only in physical exercise", C: "Training customers to use payroll software", D: "Training managers to avoid delegation" },
    correct_option: "A",
    explanation: "Cross-training develops flexibility by teaching employees additional work-related skills.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a training attendance record used for?",
    options: { A: "Documenting who attended a training session", B: "Approving employee promotions automatically", C: "Calculating customer interest", D: "Recording office inventory purchases" },
    correct_option: "A",
    explanation: "Training attendance records provide evidence of participation.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a knowledge assessment after training?",
    options: { A: "A test or activity to check what participants learned", B: "A process for calculating payroll", C: "A customer satisfaction report", D: "A list of employee leave requests" },
    correct_option: "A",
    explanation: "Post-training assessments help measure learning and identify further support needs.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a Key Result Area (KRA)?",
    options: { A: "An important responsibility or outcome area of a role", B: "An employee identity number", C: "A payroll deduction category", D: "A type of attendance machine" },
    correct_option: "A",
    explanation: "KRAs describe the major responsibility areas for which an employee is accountable.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a 360-degree performance review?",
    options: { A: "Feedback collected from multiple relevant sources around an employee", B: "Feedback provided only by customers", C: "A review conducted every 360 days", D: "A salary calculation method" },
    correct_option: "A",
    explanation: "A 360-degree review may include feedback from managers, peers, direct reports and other relevant sources.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a performance improvement plan (PIP)?",
    options: { A: "A documented plan to address performance gaps with goals and support", B: "A plan to automatically terminate every employee", C: "A recruitment advertisement", D: "A document for recording office expenses" },
    correct_option: "A",
    explanation: "A PIP defines improvement expectations, timelines, support and review methods.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "Why should performance goals be measurable?",
    options: { A: "To evaluate progress using clear evidence", B: "To make performance reviews subjective", C: "To avoid employee feedback", D: "To eliminate role responsibilities" },
    correct_option: "A",
    explanation: "Measurable goals make progress and outcomes easier to assess objectively.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a performance review cycle?",
    options: { A: "The planned period and process for reviewing employee performance", B: "The time taken to complete a salary transfer", C: "The process of creating employee identity cards", D: "The period between two customer payments" },
    correct_option: "A",
    explanation: "A review cycle defines when and how performance assessments are conducted.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a performance rating calibration meeting?",
    options: { A: "A meeting to improve consistency in performance ratings across teams", B: "A meeting to repair attendance devices", C: "A meeting to approve customer loans", D: "A meeting to plan office decoration" },
    correct_option: "A",
    explanation: "Calibration helps managers apply performance standards more consistently.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "An employee completes 45 out of 50 assigned tasks. What is the completion percentage?",
    options: { A: "80%", B: "85%", C: "90%", D: "95%" },
    correct_option: "C",
    explanation: "Completion percentage = 45 divided by 50 multiplied by 100 = 90%.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What should a manager do when an employee disagrees with a performance rating?",
    options: { A: "Review the evidence and provide an opportunity for discussion", B: "Ignore the employee's explanation", C: "Change the rating without reviewing facts", D: "Share the disagreement publicly" },
    correct_option: "A",
    explanation: "Performance disagreements should be handled through evidence-based discussion and the organization's review process.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "What is a compensation structure?",
    options: { A: "The organized components of employee pay and benefits", B: "A list of employee attendance exceptions", C: "A recruitment interview schedule", D: "A record of office maintenance" },
    correct_option: "A",
    explanation: "A compensation structure describes salary components, incentives and applicable benefits.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "What is Cost to Company (CTC)?",
    options: { A: "The total annual employment cost borne by the employer for an employee", B: "Only the employee's monthly take-home salary", C: "The employee's personal monthly expenses", D: "The company's total annual revenue" },
    correct_option: "A",
    explanation: "CTC generally includes salary components and employer-provided benefits or contributions as defined by the organization.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "What is a salary increment?",
    options: { A: "An increase in an employee's salary", B: "A reduction in employee headcount", C: "A change in office location only", D: "A correction to an attendance punch" },
    correct_option: "A",
    explanation: "A salary increment increases the employee's compensation according to an approved decision.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "What is variable pay?",
    options: { A: "Compensation that may change based on performance or defined conditions", B: "A fixed amount paid regardless of every condition", C: "A statutory employee identity number", D: "A type of unpaid leave" },
    correct_option: "A",
    explanation: "Variable pay may depend on targets, performance, incentives or other defined criteria.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "What is a salary band?",
    options: { A: "A defined minimum-to-maximum pay range for a role or grade", B: "A list of employee birthdays", C: "A record of customer transactions", D: "A schedule of weekly holidays" },
    correct_option: "A",
    explanation: "Salary bands help structure compensation across roles and levels.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "What is pay equity?",
    options: { A: "Fair and consistent compensation for comparable work based on relevant factors", B: "Paying every employee exactly the same amount regardless of role", C: "Paying employees without maintaining records", D: "Giving salary increases only to senior managers" },
    correct_option: "A",
    explanation: "Pay equity aims to prevent unjustified compensation differences for comparable work.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "What is a reimbursement?",
    options: { A: "Repayment of eligible expenses incurred by an employee on behalf of the organization", B: "A compulsory salary reduction", C: "A payment for unused office furniture", D: "A recruitment test result" },
    correct_option: "A",
    explanation: "Reimbursements repay eligible business expenses according to policy and supporting documentation.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "What is a bonus?",
    options: { A: "An additional payment made under applicable rules or an organizational scheme", B: "A mandatory unpaid leave day", C: "An employee's attendance record", D: "A type of interview question" },
    correct_option: "A",
    explanation: "A bonus is additional compensation governed by applicable law, eligibility and organizational policy.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "Why should salary changes be communicated clearly to employees?",
    options: { A: "To explain the revised compensation and its effective date", B: "To avoid maintaining salary records", C: "To disclose other employees' confidential salaries", D: "To remove the need for payroll approval" },
    correct_option: "A",
    explanation: "Clear communication helps employees understand approved changes to their compensation.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Compensation and Benefits",
    question_text: "What is a benefits package?",
    options: { A: "The collection of non-wage benefits provided to eligible employees", B: "A list of customer discounts", C: "A candidate's interview scorecard", D: "A list of company products" },
    correct_option: "A",
    explanation: "Benefits may include insurance, retirement contributions, leave and other eligible provisions.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "HR Policies and Documentation",
    question_text: "What is a standard operating procedure (SOP)?",
    options: { A: "A documented sequence of steps for carrying out a process consistently", B: "A list of employee personal opinions", C: "A type of salary component", D: "A record of company profits" },
    correct_option: "A",
    explanation: "An SOP provides standardized instructions for completing a recurring task or process.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Policies and Documentation",
    question_text: "Why should HR policies have version numbers or revision dates?",
    options: { A: "To identify the current approved version and track changes", B: "To make old policies appear current", C: "To prevent employees from reading policies", D: "To remove policy approval records" },
    correct_option: "A",
    explanation: "Version control helps users identify the correct policy and understand its revision history.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Policies and Documentation",
    question_text: "What is a conflict of interest policy?",
    options: { A: "A policy addressing situations where personal interests may affect professional decisions", B: "A policy for calculating attendance", C: "A policy for arranging office furniture", D: "A policy for approving customer credit cards" },
    correct_option: "A",
    explanation: "Conflict of interest policies promote transparency and impartial decision-making.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Policies and Documentation",
    question_text: "What is a code of conduct?",
    options: { A: "A document describing expected professional and ethical behaviour", B: "A list of employee bank account numbers", C: "A payroll calculation sheet", D: "A customer sales report" },
    correct_option: "A",
    explanation: "A code of conduct explains the standards of behaviour expected at work.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Policies and Documentation",
    question_text: "What is a disciplinary policy?",
    options: { A: "A policy explaining how workplace misconduct or rule violations are addressed", B: "A policy for employee birthday celebrations", C: "A policy for customer billing", D: "A policy for office parking allocation only" },
    correct_option: "A",
    explanation: "A disciplinary policy establishes fair procedures and possible responses to misconduct.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Policies and Documentation",
    question_text: "Why should employees acknowledge important workplace policies?",
    options: { A: "To record that the policy was communicated or received", B: "To prove that every employee agrees with every future change", C: "To remove the need for policy training", D: "To make the policy confidential from management" },
    correct_option: "A",
    explanation: "Acknowledgement provides evidence that an employee received or was informed about a policy.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Policies and Documentation",
    question_text: "What is a document control register?",
    options: { A: "A record tracking controlled documents, versions and approvals", B: "A list of employee leave balances", C: "A customer complaint register", D: "A list of office visitors" },
    correct_option: "A",
    explanation: "Document control registers help maintain traceability of official documents.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Policies and Documentation",
    question_text: "What should HR do when an employee requests a copy of an employment document?",
    options: { A: "Verify the request and provide an authorized copy through the approved process", B: "Publish the document on social media", C: "Send another employee's document instead", D: "Delete the original document" },
    correct_option: "A",
    explanation: "Employment documents should be shared with the correct person through secure and authorized procedures.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Workplace Diversity and Inclusion",
    question_text: "What does workplace diversity mean?",
    options: { A: "The presence of people with different backgrounds, experiences and characteristics", B: "Hiring only people with identical experiences", C: "Assigning every employee the same job", D: "Removing all individual differences from records" },
    correct_option: "A",
    explanation: "Diversity recognizes differences among people within an organization.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Diversity and Inclusion",
    question_text: "What does workplace inclusion mean?",
    options: { A: "Creating an environment where people can participate, contribute and feel respected", B: "Allowing only senior employees to speak", C: "Excluding employees from workplace decisions", D: "Providing opportunities based on personal favouritism" },
    correct_option: "A",
    explanation: "Inclusion focuses on fair participation, respect and belonging at work.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Diversity and Inclusion",
    question_text: "What is unconscious bias?",
    options: { A: "Automatic assumptions or attitudes that may influence decisions without awareness", B: "A documented company policy", C: "A formal payroll approval", D: "A type of employee leave" },
    correct_option: "A",
    explanation: "Unconscious bias can affect hiring, evaluation and workplace interactions without deliberate intent.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Diversity and Inclusion",
    question_text: "How can HR reduce bias during recruitment?",
    options: { A: "Use consistent job-related criteria and structured assessments", B: "Select candidates based on personal similarity", C: "Ignore job requirements", D: "Allow interviewers to use unrelated personal questions" },
    correct_option: "A",
    explanation: "Structured, job-related criteria make recruitment decisions more consistent and defensible.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Diversity and Inclusion",
    question_text: "What is reasonable workplace accommodation?",
    options: { A: "An appropriate adjustment that enables an eligible person to participate in work", B: "A guaranteed promotion for every employee", C: "A change made without considering job requirements", D: "A compulsory reduction in every employee's working hours" },
    correct_option: "A",
    explanation: "Workplace accommodations can remove barriers while considering applicable law and operational requirements.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Diversity and Inclusion",
    question_text: "What should HR do when an employee reports discriminatory treatment?",
    options: { A: "Receive the complaint respectfully and follow the appropriate investigation process", B: "Dismiss the report without review", C: "Share the complaint with unrelated employees", D: "Retaliate against the employee" },
    correct_option: "A",
    explanation: "Complaints should be handled promptly, confidentially where appropriate and through a fair process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Diversity and Inclusion",
    question_text: "What is accessibility in the workplace?",
    options: { A: "Designing spaces, tools and processes so people with different needs can use them", B: "Restricting office entry to managers only", C: "Removing all workplace safety signs", D: "Using only one communication method for every situation" },
    correct_option: "A",
    explanation: "Accessibility helps people participate by reducing physical, digital and procedural barriers.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Diversity and Inclusion",
    question_text: "Why should inclusive language be used in workplace communication?",
    options: { A: "To communicate respectfully without unnecessary exclusion or stereotypes", B: "To make policies difficult to understand", C: "To avoid communicating with employees", D: "To create informal rankings among employees" },
    correct_option: "A",
    explanation: "Inclusive language supports respectful and professional communication.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Diversity and Inclusion",
    question_text: "What is the purpose of diversity training?",
    options: { A: "To improve awareness, respectful behaviour and inclusive workplace practices", B: "To teach employees to avoid teamwork", C: "To replace all employment policies", D: "To guarantee identical personal opinions" },
    correct_option: "A",
    explanation: "Diversity training can build awareness and practical skills for working respectfully with different people.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is employee grievance handling?",
    options: { A: "A process for receiving, reviewing and resolving employee workplace concerns", B: "A process for approving customer loans", C: "A method for calculating annual revenue", D: "A process for selecting office furniture" },
    correct_option: "A",
    explanation: "Grievance handling gives employees a structured way to raise workplace concerns.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is mediation in workplace conflict?",
    options: { A: "A facilitated discussion to help parties work toward an agreed resolution", B: "An automatic disciplinary penalty", C: "A process for changing payroll software", D: "A method of avoiding all communication" },
    correct_option: "A",
    explanation: "Mediation uses a neutral facilitator to help parties explore possible solutions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is a workplace investigation?",
    options: { A: "A structured fact-finding process concerning a reported issue", B: "A routine salary increment", C: "A candidate's aptitude test", D: "A company product launch" },
    correct_option: "A",
    explanation: "Workplace investigations gather relevant evidence and statements before findings are reached.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "Why should investigation findings be evidence-based?",
    options: { A: "To support fair and defensible conclusions", B: "To ensure the result favours the most senior person", C: "To avoid checking statements", D: "To replace facts with rumours" },
    correct_option: "A",
    explanation: "Evidence-based findings improve fairness, accuracy and accountability.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is retaliation in the workplace?",
    options: { A: "Taking adverse action against someone for raising a concern or participating in a protected process", B: "Giving constructive feedback during a review", C: "Providing approved training", D: "Updating an employee's contact information" },
    correct_option: "A",
    explanation: "Retaliation can discourage employees from reporting concerns and may violate applicable protections.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is a show-cause notice?",
    options: { A: "A formal request asking an employee to explain an alleged issue before further action is considered", B: "A salary increment confirmation", C: "A recruitment advertisement", D: "An employee training certificate" },
    correct_option: "A",
    explanation: "A show-cause notice gives the employee an opportunity to respond to specified allegations.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is a workplace code of ethics?",
    options: { A: "Guidance on principles and standards for ethical workplace decisions", B: "A list of office passwords", C: "A payroll tax calculation", D: "A record of employee leave applications" },
    correct_option: "A",
    explanation: "A code of ethics helps employees make responsible and principled decisions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What should HR do if two employees have a recurring work-related disagreement?",
    options: { A: "Understand the issue, hear both sides and facilitate a fair resolution", B: "Immediately dismiss both employees", C: "Ignore the issue permanently", D: "Publish their disagreement to the whole organization" },
    correct_option: "A",
    explanation: "Recurring conflicts should be addressed through fair communication and appropriate intervention.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "Why should grievance records be maintained securely?",
    options: { A: "To preserve accurate records while protecting sensitive information", B: "To make complaints available to everyone", C: "To allow unauthorized edits", D: "To prevent future review" },
    correct_option: "A",
    explanation: "Secure records support accountability and confidentiality during grievance handling.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "HR Planning and Organization Design",
    question_text: "What is workforce planning?",
    options: { A: "Forecasting and arranging the workforce needed to meet organizational goals", B: "Preparing a list of office visitors", C: "Calculating only the monthly electricity bill", D: "Scheduling customer payments" },
    correct_option: "A",
    explanation: "Workforce planning aligns employee numbers and capabilities with future business requirements.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Planning and Organization Design",
    question_text: "What is succession planning?",
    options: { A: "Preparing suitable employees to take over critical roles when needed", B: "Replacing every employee annually", C: "Planning employee leave for one week", D: "Preparing customer sales invoices" },
    correct_option: "A",
    explanation: "Succession planning reduces disruption by identifying and developing potential successors for important roles.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Planning and Organization Design",
    question_text: "What is an organizational chart?",
    options: { A: "A visual representation of roles and reporting relationships", B: "A record of employee salary deductions", C: "A list of customer accounts", D: "A monthly attendance register" },
    correct_option: "A",
    explanation: "An organizational chart displays reporting structures and organizational relationships.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Planning and Organization Design",
    question_text: "What is span of control?",
    options: { A: "The number of employees who report directly to a manager", B: "The number of departments in a country", C: "The total annual leave of a manager", D: "The number of office buildings owned by a company" },
    correct_option: "A",
    explanation: "Span of control describes the number of direct reports supervised by a manager.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Planning and Organization Design",
    question_text: "What is a job family?",
    options: { A: "A group of related roles with similar functions or skill areas", B: "A group of employees from the same household", C: "A list of employees with the same birthday", D: "A group of customers with similar accounts" },
    correct_option: "A",
    explanation: "Job families group related positions to support career paths and workforce structure.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Planning and Organization Design",
    question_text: "What is organizational restructuring?",
    options: { A: "Changing organizational roles, reporting lines or departments to meet business needs", B: "Changing employee passwords every day", C: "Conducting only annual leave reviews", D: "Replacing all employee training" },
    correct_option: "A",
    explanation: "Restructuring changes organizational arrangements to support strategic or operational objectives.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Planning and Organization Design",
    question_text: "What is a skills inventory?",
    options: { A: "A record of employees' skills, qualifications and experience", B: "A list of office stationery", C: "A record of company vehicles", D: "A list of customer complaints" },
    correct_option: "A",
    explanation: "Skills inventories help identify available capabilities and workforce development needs.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Planning and Organization Design",
    question_text: "What is a critical role in workforce planning?",
    options: { A: "A position whose absence could significantly affect important business operations", B: "A position that has no defined responsibilities", C: "A role created only for office decoration", D: "A position that never requires any skills" },
    correct_option: "A",
    explanation: "Critical roles are important to business continuity and organizational performance.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Recruitment Operations",
    question_text: "What is a recruitment funnel?",
    options: { A: "The stages candidates pass through from application to hiring", B: "A method for calculating employee tax", C: "A system for storing office furniture", D: "A list of employee holidays" },
    correct_option: "A",
    explanation: "The recruitment funnel tracks candidate movement through hiring stages.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Operations",
    question_text: "What is candidate sourcing?",
    options: { A: "Identifying and attracting potential candidates for vacancies", B: "Calculating employee salary arrears", C: "Conducting employee exit settlements", D: "Preparing workplace safety posters" },
    correct_option: "A",
    explanation: "Sourcing identifies suitable potential candidates through relevant channels.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Operations",
    question_text: "What is a recruitment requisition?",
    options: { A: "A formal request to hire for an approved position", B: "A request for employee leave", C: "A request for salary reimbursement", D: "A request to change office furniture" },
    correct_option: "A",
    explanation: "A requisition documents the hiring need and usually requires appropriate authorization.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Operations",
    question_text: "What is candidate pipeline management?",
    options: { A: "Tracking and maintaining potential candidates across recruitment stages", B: "Managing employee provident fund accounts", C: "Preparing annual financial audits", D: "Tracking office maintenance requests" },
    correct_option: "A",
    explanation: "Candidate pipeline management helps recruiters monitor prospects and follow-up actions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment Operations",
    question_text: "What is a recruitment source?",
    options: { A: "A channel through which a candidate learns about or applies for a job", B: "An employee's payroll account", C: "A company's annual report", D: "A manager's attendance register" },
    correct_option: "A",
    explanation: "Recruitment sources include referrals, job portals, career pages and other hiring channels.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Operations",
    question_text: "What is a candidate conversion rate?",
    options: { A: "The percentage of candidates moving from one defined recruitment stage to another", B: "The percentage increase in office rent", C: "The number of employees attending lunch", D: "The total salary paid during a year" },
    correct_option: "A",
    explanation: "Conversion rates help measure how effectively candidates progress through hiring stages.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment Operations",
    question_text: "A recruiter receives 200 applications and shortlists 40 candidates. What percentage is shortlisted?",
    options: { A: "10%", B: "15%", C: "20%", D: "25%" },
    correct_option: "C",
    explanation: "Shortlist percentage = 40 divided by 200 multiplied by 100 = 20%.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment Operations",
    question_text: "What is a candidate disposition status?",
    options: { A: "A recorded outcome or current status of a candidate in the recruitment process", B: "The employee's monthly salary", C: "The number of office computers", D: "A type of employee insurance" },
    correct_option: "A",
    explanation: "Disposition statuses record whether a candidate is shortlisted, rejected, withdrawn, hired or at another defined stage.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment Operations",
    question_text: "Why should recruiters record reasons for candidate rejection?",
    options: { A: "To maintain recruitment records and support consistent, job-related decisions", B: "To publish private candidate details", C: "To create arbitrary rejection decisions", D: "To avoid reviewing job requirements" },
    correct_option: "A",
    explanation: "Documented job-related reasons support consistency, transparency and process improvement.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Workplace Safety and Risk Management",
    question_text: "What is a risk assessment?",
    options: { A: "A process of identifying hazards and evaluating associated risks", B: "A process for calculating employee bonuses", C: "A method of selecting interview questions", D: "A process for approving annual leave" },
    correct_option: "A",
    explanation: "Risk assessment identifies hazards, evaluates likelihood and impact, and supports suitable controls.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Risk Management",
    question_text: "What is personal protective equipment (PPE)?",
    options: { A: "Equipment worn or used to reduce exposure to workplace hazards", B: "A type of employee performance review", C: "A payroll calculation method", D: "A recruitment advertisement" },
    correct_option: "A",
    explanation: "PPE includes protective equipment such as helmets, gloves, goggles and safety footwear where required.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Risk Management",
    question_text: "What should employees do when they discover a workplace safety hazard?",
    options: { A: "Report it promptly through the appropriate safety channel", B: "Ignore it until an accident occurs", C: "Hide it from the supervisor", D: "Share an unverified rumour about it" },
    correct_option: "A",
    explanation: "Prompt reporting helps the organization assess and control workplace hazards.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Risk Management",
    question_text: "What is an emergency evacuation plan?",
    options: { A: "A documented procedure for safely leaving a workplace during an emergency", B: "A plan for increasing employee salaries", C: "A method for screening candidates", D: "A process for calculating leave balances" },
    correct_option: "A",
    explanation: "An evacuation plan identifies safe routes, exits and relevant emergency responsibilities.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Risk Management",
    question_text: "What is a corrective action in safety management?",
    options: { A: "An action taken to address the cause of an identified problem", B: "A salary increase for all employees", C: "A change to the company logo", D: "A recruitment campaign" },
    correct_option: "A",
    explanation: "Corrective actions address identified causes to reduce the chance of recurrence.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety and Risk Management",
    question_text: "Why should emergency contact information be maintained appropriately?",
    options: { A: "To help contact designated persons when an emergency requires it", B: "To share private details with all customers", C: "To replace employee attendance records", D: "To calculate monthly incentives" },
    correct_option: "A",
    explanation: "Accurate and securely maintained emergency contacts support timely communication during emergencies.",
    difficulty: "EASY"
  },
    {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "What is strategic human resource management?",
    options: { A: "Aligning HR policies and practices with long-term business objectives", B: "Managing only employee attendance", C: "Preparing customer invoices", D: "Handling only office maintenance" },
    correct_option: "A",
    explanation: "Strategic HRM connects workforce decisions with the organization's overall direction.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "What is a human resource strategy?",
    options: { A: "A planned approach to managing people and workforce capabilities", B: "A list of employee birthdays", C: "A customer marketing campaign", D: "A monthly office cleaning schedule" },
    correct_option: "A",
    explanation: "An HR strategy defines how people-related activities support organizational goals.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "What is human capital?",
    options: { A: "The knowledge, skills, abilities and experience of people in an organization", B: "The total value of office furniture", C: "The company's cash balance only", D: "The number of company vehicles" },
    correct_option: "A",
    explanation: "Human capital refers to the capabilities and knowledge employees contribute to an organization.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "What is a workforce gap analysis?",
    options: { A: "Comparing current workforce capabilities with future workforce requirements", B: "Comparing office electricity bills", C: "Calculating customer satisfaction only", D: "Counting office chairs" },
    correct_option: "A",
    explanation: "Gap analysis identifies shortages in employee numbers, skills or capabilities.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "What is organizational agility?",
    options: { A: "The ability of an organization to respond effectively to changing conditions", B: "The speed at which employees complete lunch", C: "The number of departments in an office", D: "The frequency of salary payments" },
    correct_option: "A",
    explanation: "Organizational agility helps businesses adapt to changing markets and operational needs.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "What is talent management?",
    options: { A: "Attracting, developing, engaging and retaining employees with important capabilities", B: "Managing only employee identity cards", C: "Preparing office purchase orders", D: "Recording customer transactions" },
    correct_option: "A",
    explanation: "Talent management covers the employee lifecycle and development of important capabilities.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "What is a talent review meeting?",
    options: { A: "A discussion to assess employee potential, performance and development needs", B: "A meeting to approve customer discounts", C: "A meeting to calculate office rent", D: "A meeting to plan employee birthdays" },
    correct_option: "A",
    explanation: "Talent reviews help organizations identify development opportunities and succession needs.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "What is employee value proposition (EVP)?",
    options: { A: "The benefits and overall experience an organization offers employees in return for their contribution", B: "The company's total customer revenue", C: "The amount of office equipment owned", D: "The number of job applications received" },
    correct_option: "A",
    explanation: "EVP describes why employees may choose to join and remain with an organization.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "What is organizational culture?",
    options: { A: "Shared values, beliefs and behaviours that influence how people work", B: "The physical size of the office", C: "The number of employees on payroll", D: "The company's monthly electricity consumption" },
    correct_option: "A",
    explanation: "Organizational culture influences workplace behaviour, decisions and employee experience.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Strategic Human Resource Management",
    question_text: "Why should HR participate in business planning?",
    options: { A: "To ensure workforce capabilities and people plans support business requirements", B: "To replace the finance department", C: "To manage customer accounts", D: "To avoid workforce forecasting" },
    correct_option: "A",
    explanation: "HR participation helps align staffing, skills and organizational capability with business plans.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Leadership and Managerial Skills",
    question_text: "What is delegation?",
    options: { A: "Assigning responsibility and appropriate authority for a task to another person", B: "Avoiding all management responsibilities", C: "Transferring an employee's salary to a customer", D: "Removing all reporting relationships" },
    correct_option: "A",
    explanation: "Delegation distributes work and responsibility while maintaining appropriate accountability.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Managerial Skills",
    question_text: "What is coaching in management?",
    options: { A: "Supporting an individual to improve skills and performance through guidance", B: "Issuing salary deductions without explanation", C: "Avoiding employee development", D: "Replacing every employee's job description" },
    correct_option: "A",
    explanation: "Coaching helps employees develop capabilities through guidance, feedback and practice.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Managerial Skills",
    question_text: "What is mentoring?",
    options: { A: "A developmental relationship where an experienced person guides another person", B: "A process for recording employee attendance", C: "A method of calculating payroll", D: "A formal customer complaint procedure" },
    correct_option: "A",
    explanation: "Mentoring supports professional development through experience sharing and guidance.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Managerial Skills",
    question_text: "What is situational leadership?",
    options: { A: "Adapting leadership behaviour to the needs and capability of the situation", B: "Using exactly the same approach in every situation", C: "Allowing employees to work without any direction", D: "Avoiding decisions during difficult situations" },
    correct_option: "A",
    explanation: "Situational leadership adjusts the level of direction and support according to circumstances.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Leadership and Managerial Skills",
    question_text: "What is emotional intelligence?",
    options: { A: "The ability to recognize and manage emotions in oneself and understand others' emotions", B: "The ability to calculate employee salaries", C: "The ability to operate attendance machines", D: "The ability to prepare recruitment advertisements" },
    correct_option: "A",
    explanation: "Emotional intelligence supports self-awareness, self-management and effective relationships.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Managerial Skills",
    question_text: "What is decision-making in management?",
    options: { A: "Selecting an appropriate course of action after considering relevant information", B: "Making choices without considering facts in every case", C: "Avoiding responsibility for decisions", D: "Allowing unrelated people to decide every issue" },
    correct_option: "A",
    explanation: "Effective decisions consider objectives, available evidence, risks and possible outcomes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Managerial Skills",
    question_text: "What is accountability?",
    options: { A: "Being answerable for assigned responsibilities and outcomes", B: "Avoiding responsibility for assigned work", C: "Transferring all tasks to another department", D: "Keeping decisions undocumented" },
    correct_option: "A",
    explanation: "Accountability means accepting responsibility for actions and results.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Managerial Skills",
    question_text: "What is constructive feedback?",
    options: { A: "Specific and respectful guidance intended to improve performance", B: "Personal criticism without evidence", C: "Public humiliation of an employee", D: "Feedback unrelated to work expectations" },
    correct_option: "A",
    explanation: "Constructive feedback focuses on observable behaviour and practical improvement.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Leadership and Managerial Skills",
    question_text: "What should a manager do when a team misses an important deadline?",
    options: { A: "Understand the reasons, address obstacles and agree on corrective actions", B: "Blame one employee without investigation", C: "Hide the delay from stakeholders", D: "Cancel all future team meetings" },
    correct_option: "A",
    explanation: "Managers should identify causes and coordinate realistic corrective actions.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "What is stakeholder management in HR?",
    options: { A: "Building effective working relationships with people affected by HR decisions", B: "Managing only office supplies", C: "Maintaining customer credit limits", D: "Preparing employee salary slips only" },
    correct_option: "A",
    explanation: "HR stakeholders can include employees, managers, leadership and external service providers.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "What is an HR business partner?",
    options: { A: "An HR professional who works with business leaders on workforce and people priorities", B: "An external customer who purchases company products", C: "An employee responsible only for office cleaning", D: "A person who approves every customer transaction" },
    correct_option: "A",
    explanation: "HR business partners connect people practices with operational and strategic business needs.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "What is change communication?",
    options: { A: "Communicating the reasons, impact and process of organizational changes", B: "Communicating only employee birthdays", C: "Sending unverified information to employees", D: "Avoiding communication during restructuring" },
    correct_option: "A",
    explanation: "Clear change communication helps employees understand what is changing and why.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "What is an escalation matrix?",
    options: { A: "A defined structure showing whom to contact when an issue needs higher-level attention", B: "A list of employee salary ranges", C: "A schedule of training sessions", D: "A list of customer birthdays" },
    correct_option: "A",
    explanation: "An escalation matrix clarifies responsibility and reporting paths for unresolved issues.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "What is a town hall meeting?",
    options: { A: "A group meeting where leadership shares updates and employees can raise questions", B: "A confidential one-to-one payroll meeting", C: "A customer sales interview", D: "A meeting only for office maintenance" },
    correct_option: "A",
    explanation: "Town halls support organization-wide communication and employee participation.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "What is an HR service-level agreement (SLA)?",
    options: { A: "A defined standard for the expected delivery of an HR service", B: "A document confirming employee resignation", C: "A list of company holidays", D: "A method of calculating annual bonuses" },
    correct_option: "A",
    explanation: "An SLA defines service expectations such as response or resolution timelines.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "What is a service turnaround time?",
    options: { A: "The time taken to complete a service request", B: "The number of employees in a department", C: "The time taken to conduct an annual party", D: "The duration of an employee's notice period only" },
    correct_option: "A",
    explanation: "Turnaround time measures how long a request or service takes to complete.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "Why should HR communicate policy changes before they take effect where practicable?",
    options: { A: "To give employees and managers time to understand and prepare for the changes", B: "To create confusion about responsibilities", C: "To avoid answering employee questions", D: "To prevent managers from applying policies" },
    correct_option: "A",
    explanation: "Advance communication supports understanding and smoother implementation.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "What is a management report?",
    options: { A: "A structured summary of relevant information to support management decisions", B: "A personal diary of an employee", C: "A list of office visitors only", D: "A collection of unverified rumours" },
    correct_option: "A",
    explanation: "Management reports present relevant data, progress and issues for decision-making.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Communication and Business Partnership",
    question_text: "What should HR do when a manager requests confidential employee information without a clear business need?",
    options: { A: "Verify authorization and legitimate purpose before sharing information", B: "Share the complete employee database immediately", C: "Send the information to all managers", D: "Publish the information publicly" },
    correct_option: "A",
    explanation: "Confidential employee information should be shared only with authorized persons for legitimate purposes.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "What is personal data?",
    options: { A: "Information relating to an identified or identifiable individual", B: "Only publicly available company advertisements", C: "A list of office equipment", D: "A company's generic product catalogue" },
    correct_option: "A",
    explanation: "Personal data is information that relates to an identifiable individual under applicable privacy rules.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "What is data minimization?",
    options: { A: "Collecting only personal information that is necessary for a defined purpose", B: "Collecting every available detail about employees", C: "Sharing all employee records with vendors", D: "Keeping unnecessary information indefinitely" },
    correct_option: "A",
    explanation: "Data minimization reduces unnecessary collection and handling of personal information.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "What is a data breach?",
    options: { A: "Unauthorized access, disclosure, alteration or loss of protected information", B: "An approved employee promotion", C: "A scheduled payroll run", D: "A completed training session" },
    correct_option: "A",
    explanation: "A data breach can compromise the confidentiality, integrity or availability of information.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "What should HR do if an employee file is accidentally emailed to the wrong recipient?",
    options: { A: "Report the incident promptly through the organization's security or privacy process", B: "Ignore it because the email was sent accidentally", C: "Forward the file to more recipients", D: "Delete all related company records" },
    correct_option: "A",
    explanation: "Prompt reporting allows the organization to assess and respond to a potential data breach.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "What is multi-factor authentication?",
    options: { A: "Using two or more different types of verification to access a system", B: "Using the same password for every employee", C: "Allowing access without verification", D: "Sharing login details with colleagues" },
    correct_option: "A",
    explanation: "Multi-factor authentication adds security by requiring multiple verification factors.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "Why should HR avoid sharing employee passwords?",
    options: { A: "Passwords provide access to accounts and must remain confidential", B: "Passwords are not related to system security", C: "Sharing passwords improves audit accuracy", D: "Every employee should use the same password" },
    correct_option: "A",
    explanation: "Individual credentials help protect accounts and maintain accountability.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "What is encryption?",
    options: { A: "Transforming information into a protected form that requires an appropriate key to read", B: "Deleting information from a database", C: "Printing employee records", D: "Sharing files through public links" },
    correct_option: "A",
    explanation: "Encryption protects information by making it unreadable without the appropriate decryption method.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "What is phishing?",
    options: { A: "A deceptive attempt to obtain sensitive information through fraudulent messages or websites", B: "A legitimate employee appraisal process", C: "A method for calculating payroll", D: "A standard employee onboarding activity" },
    correct_option: "A",
    explanation: "Phishing attempts trick people into revealing information or performing unsafe actions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "What is the principle of least privilege?",
    options: { A: "Giving users only the access necessary for their responsibilities", B: "Giving every user administrator access", C: "Allowing employees to share accounts", D: "Removing all access controls" },
    correct_option: "A",
    explanation: "Least privilege reduces the risk of unauthorized access and accidental changes.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Data Privacy and Information Security",
    question_text: "Why should HR securely dispose of records that have reached their lawful retention limit?",
    options: { A: "To reduce unnecessary retention of personal and confidential information", B: "To remove records before required checks", C: "To make employee information public", D: "To avoid following retention rules" },
    correct_option: "A",
    explanation: "Secure disposal helps reduce privacy and security risks while respecting legal retention requirements.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "HR",
    topic: "Employee Engagement and Well-being",
    question_text: "What is employee recognition?",
    options: { A: "Acknowledging an employee's contribution or achievement", B: "Recording an employee's bank balance", C: "Assigning additional work without discussion", D: "Changing an employee's attendance record" },
    correct_option: "A",
    explanation: "Recognition communicates appreciation for valuable employee contributions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement and Well-being",
    question_text: "What is work-life balance?",
    options: { A: "Maintaining a manageable relationship between work responsibilities and personal life", B: "Working continuously without rest", C: "Avoiding all workplace responsibilities", D: "Completing personal tasks during every meeting" },
    correct_option: "A",
    explanation: "Work-life balance concerns managing professional and personal responsibilities sustainably.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement and Well-being",
    question_text: "What is employee burnout?",
    options: { A: "A state of work-related exhaustion associated with prolonged unmanaged workplace stress", B: "A routine annual performance review", C: "A scheduled employee promotion", D: "A payroll reconciliation process" },
    correct_option: "A",
    explanation: "Burnout is associated with chronic workplace stress that has not been successfully managed.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement and Well-being",
    question_text: "What is an employee assistance programme?",
    options: { A: "A workplace support service that may provide confidential help for personal or work-related difficulties", B: "A system for tracking customer payments", C: "A method for approving recruitment budgets", D: "A programme for calculating attendance fines" },
    correct_option: "A",
    explanation: "Employee assistance programmes can provide access to counselling and other support services.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement and Well-being",
    question_text: "What is psychological safety at work?",
    options: { A: "An environment where people can raise concerns and share ideas without unreasonable fear of humiliation or punishment", B: "A rule preventing employees from asking questions", C: "A policy requiring everyone to agree with managers", D: "A method for calculating employee salaries" },
    correct_option: "A",
    explanation: "Psychological safety encourages open communication, learning and responsible discussion.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement and Well-being",
    question_text: "What should HR do after receiving negative employee survey feedback?",
    options: { A: "Analyze the findings and develop appropriate improvement actions", B: "Delete all negative responses", C: "Blame employees for participating", D: "Stop collecting employee feedback permanently" },
    correct_option: "A",
    explanation: "Feedback is useful when it leads to review, communication and appropriate action.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement and Well-being",
    question_text: "What is employee morale?",
    options: { A: "The general level of confidence, enthusiasm and satisfaction among employees", B: "The total amount of employee tax", C: "The number of recruitment advertisements", D: "The organization's monthly electricity bill" },
    correct_option: "A",
    explanation: "Employee morale describes the overall attitude and confidence of people at work.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Engagement and Well-being",
    question_text: "Why is employee feedback important?",
    options: { A: "It helps identify workplace concerns and opportunities for improvement", B: "It guarantees that every employee receives a promotion", C: "It removes the need for management decisions", D: "It replaces all performance measurements" },
    correct_option: "A",
    explanation: "Employee feedback provides information that can improve workplace practices and employee experience.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "HR Process Improvement",
    question_text: "What is process mapping?",
    options: { A: "Visually documenting the steps and decisions in a process", B: "Creating a map of employee home addresses", C: "Preparing a list of office furniture", D: "Recording employee birthdays" },
    correct_option: "A",
    explanation: "Process maps show workflow steps, decisions and handoffs.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Process Improvement",
    question_text: "What is process automation in HR?",
    options: { A: "Using technology to perform repetitive HR tasks with limited manual intervention", B: "Removing all employee approval processes", C: "Allowing anyone to edit payroll", D: "Replacing every HR policy with emails" },
    correct_option: "A",
    explanation: "Automation can improve speed and consistency in tasks such as reminders and workflow routing.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Process Improvement",
    question_text: "What is a bottleneck in an HR process?",
    options: { A: "A stage that slows down the flow of work or requests", B: "An employee's promotion", C: "A completed recruitment activity", D: "A type of employee benefit" },
    correct_option: "A",
    explanation: "Bottlenecks create delays and reduce overall process efficiency.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Process Improvement",
    question_text: "What is continuous improvement?",
    options: { A: "Regularly reviewing and improving processes over time", B: "Keeping every process unchanged permanently", C: "Changing procedures without reviewing results", D: "Stopping all employee feedback" },
    correct_option: "A",
    explanation: "Continuous improvement uses ongoing review and small or significant changes to improve outcomes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Process Improvement",
    question_text: "What is a process owner?",
    options: { A: "A person accountable for the performance and improvement of a defined process", B: "An employee who owns the company building", C: "A customer who submits a complaint", D: "A person responsible only for office transport" },
    correct_option: "A",
    explanation: "A process owner oversees process outcomes, standards and improvement activities.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Process Improvement",
    question_text: "What is a service request in HR operations?",
    options: { A: "A request for an HR service such as an employment letter or record correction", B: "A customer request for a credit card", C: "A company request for office furniture", D: "A request to change the organization's brand name" },
    correct_option: "A",
    explanation: "HR service requests cover employee and manager needs handled through HR processes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Process Improvement",
    question_text: "Why should HR measure request resolution time?",
    options: { A: "To monitor service efficiency and identify delays", B: "To increase unnecessary approvals", C: "To avoid tracking pending requests", D: "To calculate employee birthdays" },
    correct_option: "A",
    explanation: "Resolution-time metrics help HR evaluate service delivery and identify process improvements.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Process Improvement",
    question_text: "What is an HR audit?",
    options: { A: "A systematic review of HR policies, records and practices", B: "A routine employee lunch meeting", C: "A customer sales campaign", D: "A method of selecting office furniture" },
    correct_option: "A",
    explanation: "HR audits help assess accuracy, compliance and effectiveness of people-related processes.",
    difficulty: "EASY"
  },

  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "What is an employee lifecycle?",
    options: { A: "The stages of an employee's relationship with an organization", B: "The company's financial year", C: "The recruitment advertisement period only", D: "The monthly payroll cycle only" },
    correct_option: "A",
    explanation: "The employee lifecycle includes recruitment, onboarding, development, retention and separation.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "Why should employee records be updated regularly?",
    options: { A: "To maintain accurate employment information", B: "To increase office expenses", C: "To avoid performance reviews", D: "To remove reporting structures" },
    correct_option: "A",
    explanation: "Updated records support accurate HR operations and decision-making.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "What is an employee transfer?",
    options: { A: "Movement of an employee to another role, department or location", B: "Termination of every employee", C: "A salary deduction", D: "A recruitment advertisement" },
    correct_option: "A",
    explanation: "A transfer changes an employee's work assignment or location.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance Management",
    question_text: "What is absenteeism?",
    options: { A: "An employee's absence from scheduled work", B: "An employee's promotion", C: "A salary increment", D: "A recruitment interview" },
    correct_option: "A",
    explanation: "Absenteeism refers to absence from scheduled work.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance Management",
    question_text: "What should HR do when an employee forgets to mark attendance?",
    options: { A: "Follow the approved attendance correction procedure", B: "Automatically terminate the employee", C: "Delete all previous attendance records", D: "Ignore the issue permanently" },
    correct_option: "A",
    explanation: "Attendance exceptions should be handled through the organization's documented process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is an employee grievance?",
    options: { A: "A formal concern or complaint raised by an employee", B: "A salary increment", C: "A recruitment campaign", D: "A customer invoice" },
    correct_option: "A",
    explanation: "A grievance is an employee's complaint about a workplace matter.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is the purpose of a grievance redressal process?",
    options: { A: "To receive, investigate and resolve employee complaints fairly", B: "To prevent employees from reporting concerns", C: "To increase workplace conflicts", D: "To replace all performance reviews" },
    correct_option: "A",
    explanation: "A grievance process provides a structured way to address workplace concerns.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "How should HR handle a sensitive employee complaint?",
    options: { A: "Handle it confidentially and follow a fair investigation process", B: "Share it publicly", C: "Ignore the complaint", D: "Assume the accused person is automatically responsible" },
    correct_option: "A",
    explanation: "Sensitive complaints require confidentiality, impartiality and appropriate procedures.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a Key Performance Indicator (KPI)?",
    options: { A: "A measurable indicator used to evaluate performance", B: "An employee identity card", C: "A payroll bank account", D: "A leave application" },
    correct_option: "A",
    explanation: "KPIs measure progress toward defined performance objectives.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "Why are measurable performance goals important?",
    options: { A: "They make expectations and progress easier to evaluate", B: "They remove the need for feedback", C: "They guarantee promotion", D: "They eliminate all workplace responsibilities" },
    correct_option: "A",
    explanation: "Measurable goals help assess results objectively.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is 360-degree feedback?",
    options: { A: "Feedback gathered from multiple workplace sources", B: "Feedback only from customers", C: "A salary calculation formula", D: "A method of tracking office inventory" },
    correct_option: "A",
    explanation: "360-degree feedback may include input from managers, peers, subordinates and others.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "How can HR evaluate whether training was effective?",
    options: { A: "Assess learning, application and performance outcomes", B: "Count only the training invitations", C: "Ignore participant feedback", D: "Check only the classroom size" },
    correct_option: "A",
    explanation: "Training effectiveness can be evaluated through learning and workplace performance measures.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Labour Law and Compliance",
    question_text: "Why should an organization maintain statutory employment records?",
    options: { A: "To demonstrate compliance and maintain accurate employment information", B: "To replace employee contracts", C: "To avoid all audits", D: "To publish private employee data" },
    correct_option: "A",
    explanation: "Required employment records support compliance and accountability.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Labour Law and Compliance",
    question_text: "What is the purpose of an employment contract?",
    options: { A: "To document agreed employment terms and conditions", B: "To guarantee a promotion", C: "To replace attendance records", D: "To record customer transactions" },
    correct_option: "A",
    explanation: "An employment contract documents relevant rights, responsibilities and terms.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Labour Law and Compliance",
    question_text: "What does statutory compliance mean in HR?",
    options: { A: "Following applicable employment laws and regulatory requirements", B: "Following only informal office preferences", C: "Ignoring government requirements", D: "Avoiding payroll documentation" },
    correct_option: "A",
    explanation: "Statutory compliance means meeting applicable legal obligations.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Labour Law and Compliance",
    question_text: "Why should HR monitor changes in employment regulations?",
    options: { A: "To update policies and practices when applicable requirements change", B: "To remove all company policies", C: "To stop employee training", D: "To avoid communicating with employees" },
    correct_option: "A",
    explanation: "Monitoring regulatory changes helps organizations maintain compliant practices.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Labour Law and Compliance",
    question_text: "What is the purpose of an internal compliance audit?",
    options: { A: "To review whether processes follow applicable requirements and policies", B: "To recruit customers", C: "To increase unauthorized access", D: "To replace all management roles" },
    correct_option: "A",
    explanation: "Compliance audits identify gaps and opportunities for corrective action.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "What is an employee retention rate?",
    options: { A: "The proportion of employees retained over a specified period", B: "The number of candidates interviewed", C: "The percentage of salary deducted", D: "The number of office locations" },
    correct_option: "A",
    explanation: "Retention rate measures how effectively an organization retains employees.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Analytics",
    question_text: "Why should HR use accurate and complete data for reports?",
    options: { A: "To support reliable analysis and decisions", B: "To create misleading statistics", C: "To avoid checking records", D: "To increase reporting errors" },
    correct_option: "A",
    explanation: "Accurate data improves the reliability of HR reporting.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety",
    question_text: "What is the purpose of workplace safety training?",
    options: { A: "To help employees identify hazards and follow safe practices", B: "To increase workplace risks", C: "To replace all safety equipment", D: "To avoid reporting incidents" },
    correct_option: "A",
    explanation: "Safety training helps prevent workplace injuries and incidents.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety",
    question_text: "What should an employee do after noticing an unsafe workplace condition?",
    options: { A: "Report it through the appropriate safety procedure", B: "Ignore it", C: "Hide the condition from management", D: "Encourage others to use the unsafe equipment" },
    correct_option: "A",
    explanation: "Prompt reporting allows the organization to assess and address hazards.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Technology",
    question_text: "What does HRIS stand for?",
    options: { A: "Human Resources Information System", B: "Human Recruitment Interview Schedule", C: "Hiring Review Inspection Service", D: "Human Reporting Investment Strategy" },
    correct_option: "A",
    explanation: "An HRIS is a system used to manage HR information and processes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Technology",
    question_text: "Why should access to an HR management system be role-based?",
    options: { A: "To ensure users access only information needed for their responsibilities", B: "To allow everyone to edit every record", C: "To remove audit trails", D: "To publish confidential salary information" },
    correct_option: "A",
    explanation: "Role-based access supports data security and controlled permissions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Technology",
    question_text: "What is an audit trail in an HR system?",
    options: { A: "A record of system activities and changes", B: "A list of office visitors only", C: "A recruitment advertisement", D: "A payroll benefit" },
    correct_option: "A",
    explanation: "Audit trails help track who performed actions and when changes occurred.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Technology",
    question_text: "Why should HR data be backed up?",
    options: { A: "To support recovery if information is lost or corrupted", B: "To make employee records public", C: "To increase duplicate entries", D: "To eliminate access controls" },
    correct_option: "A",
    explanation: "Backups help protect information availability and support recovery.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Technology",
    question_text: "What is data minimization in HR?",
    options: { A: "Collecting and retaining only information necessary for legitimate purposes", B: "Collecting every possible personal detail", C: "Sharing all records with external parties", D: "Removing all security controls" },
    correct_option: "A",
    explanation: "Data minimization reduces unnecessary collection and exposure of personal information.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Separation and Exit Management",
    question_text: "Why should company assets be tracked during employee exit?",
    options: { A: "To ensure assigned assets are returned or properly accounted for", B: "To increase asset loss", C: "To avoid maintaining inventory", D: "To transfer assets without authorization" },
    correct_option: "A",
    explanation: "Asset clearance helps protect organizational property during separation.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Separation and Exit Management",
    question_text: "What is an employee relieving letter?",
    options: { A: "A document confirming release from employment after separation formalities", B: "A job advertisement", C: "A monthly attendance sheet", D: "A performance warning" },
    correct_option: "A",
    explanation: "A relieving letter generally confirms that an employee has been formally relieved from duties.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a bank passbook primarily used for?",
    options: {
      A: "Recording account transactions and balances",
      B: "Applying for a credit card",
      C: "Approving a loan automatically",
      D: "Issuing a cheque book to another customer"
    },
    correct_option: "A",
    explanation: "A passbook records deposits, withdrawals and account balances.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What should a bank customer do after noticing an unauthorized account transaction?",
    options: {
      A: "Ignore it until the next financial year",
      B: "Report it promptly to the bank through an official channel",
      C: "Share their PIN with the caller",
      D: "Delete all account statements"
    },
    correct_option: "B",
    explanation: "Prompt reporting helps the bank investigate and take appropriate protective action.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is the primary purpose of a bank passbook?",
    options: {
      A: "To record account transactions",
      B: "To apply for a loan",
      C: "To transfer property ownership",
      D: "To calculate income tax"
    },
    correct_option: "A",
    explanation: "A passbook provides a record of deposits, withdrawals and other account transactions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "Which organisation operates the UPI payment system in India?",
    options: {
      A: "NPCI",
      B: "SEBI",
      C: "IRDAI",
      D: "NABARD"
    },
    correct_option: "A",
    explanation: "The National Payments Corporation of India operates UPI.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is the main purpose of an OTP in digital banking?",
    options: {
      A: "To verify a transaction or login",
      B: "To increase account balance",
      C: "To calculate interest",
      D: "To generate a bank statement"
    },
    correct_option: "A",
    explanation: "An OTP provides an additional verification step during authentication or transaction approval.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "What should a banking representative do when a customer reports an unauthorised transaction?",
    options: {
      A: "Guide the customer to report it immediately through official bank channels",
      B: "Ask the customer to ignore it",
      C: "Share the customer's PIN with the branch",
      D: "Promise an immediate refund without verification"
    },
    correct_option: "A",
    explanation: "Prompt reporting through official channels helps the bank investigate and take appropriate protective action.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "KYC",
    question_text: "What is the purpose of periodic KYC updates?",
    options: {
      A: "To keep customer identification information current",
      B: "To automatically increase credit limits",
      C: "To close all old accounts",
      D: "To remove transaction records"
    },
    correct_option: "A",
    explanation: "Periodic KYC updates help banks maintain accurate customer identification and due diligence records.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loans",
    question_text: "What does loan tenure mean?",
    options: {
      A: "The period over which a loan is repaid",
      B: "The amount of the first EMI",
      C: "The borrower's annual income",
      D: "The bank's branch operating hours"
    },
    correct_option: "A",
    explanation: "Loan tenure is the agreed repayment duration of a loan.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loans",
    question_text: "What is a co-borrower in a loan?",
    options: {
      A: "A person who jointly borrows and shares repayment responsibility",
      B: "A bank employee who approves loans",
      C: "A person who only witnesses the application",
      D: "A customer who receives interest"
    },
    correct_option: "A",
    explanation: "A co-borrower jointly takes the loan and is responsible according to the loan agreement.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Cards",
    question_text: "What is the minimum amount due on a credit card statement?",
    options: {
      A: "The minimum payment required by the due date to keep the account from becoming overdue",
      B: "The entire outstanding balance",
      C: "The credit limit",
      D: "The annual card fee"
    },
    correct_option: "A",
    explanation: "Paying only the minimum amount due may avoid late-payment status, but interest can continue on the unpaid balance.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Deposits",
    question_text: "What is the maturity date of a fixed deposit?",
    options: {
      A: "The date on which the deposit term ends",
      B: "The date the account was opened",
      C: "The date of the first interest calculation",
      D: "The date the customer receives a debit card"
    },
    correct_option: "A",
    explanation: "The maturity date marks the end of the agreed fixed-deposit term.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Inclusion",
    question_text: "What is the primary objective of the Pradhan Mantri Jan Dhan Yojana?",
    options: {
      A: "To promote financial inclusion",
      B: "To provide stock market trading accounts",
      C: "To finance only large industries",
      D: "To regulate insurance premiums"
    },
    correct_option: "A",
    explanation: "PMJDY aims to provide access to basic financial services, including bank accounts, to underserved people.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulation",
    question_text: "Which institution regulates scheduled commercial banks in India?",
    options: {
      A: "Reserve Bank of India",
      B: "Election Commission of India",
      C: "University Grants Commission",
      D: "Ministry of Tourism"
    },
    correct_option: "A",
    explanation: "The RBI is India's central bank and regulates banks under applicable banking laws.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Processing",
    question_text: "What is a post-dated cheque?",
    options: {
      A: "A cheque bearing a future date",
      B: "A cheque without a signature",
      C: "A cheque with no payee",
      D: "A cheque that has already been cancelled"
    },
    correct_option: "A",
    explanation: "A post-dated cheque carries a date later than the date on which it is issued.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Processing",
    question_text: "What is the purpose of crossing a cheque?",
    options: {
      A: "To direct payment through a bank account rather than over the counter",
      B: "To increase the cheque amount",
      C: "To extend the cheque's validity indefinitely",
      D: "To cancel the drawer's signature"
    },
    correct_option: "A",
    explanation: "A crossed cheque is generally collected through a bank account, subject to applicable rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "What is a bank account statement?",
    options: {
      A: "A record of transactions during a specified period",
      B: "A document confirming property ownership",
      C: "A list of bank employees",
      D: "A guarantee of future loan approval"
    },
    correct_option: "A",
    explanation: "An account statement lists transactions, balances and other account details for a period.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is the purpose of a nominee in a bank account?",
    options: {
      A: "To receive the account proceeds according to applicable rules after the account holder's death",
      B: "To operate the account without any authorisation",
      C: "To approve the bank's loans",
      D: "To set the account's interest rate"
    },
    correct_option: "A",
    explanation: "A nominee is designated to receive funds from the bank following the account holder's death, subject to applicable legal rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Mathematics",
    question_text: "If a customer deposits ₹5,000 and later withdraws ₹1,500, what is the net amount remaining from that deposit?",
    options: {
      A: "₹3,500",
      B: "₹4,000",
      C: "₹5,500",
      D: "₹6,500"
    },
    correct_option: "A",
    explanation: "₹5,000 minus ₹1,500 equals ₹3,500.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Mathematics",
    question_text: "A bank charges ₹200 on a transaction of ₹10,000. What percentage of the transaction amount is the charge?",
    options: {
      A: "2%",
      B: "5%",
      C: "10%",
      D: "20%"
    },
    correct_option: "A",
    explanation: "₹200 divided by ₹10,000 and multiplied by 100 equals 2%.",
    difficulty: "MEDIUM"
  },

  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a bank reconciliation statement used for?",
    options: {
      A: "To compare bank records with the account holder's records",
      B: "To calculate employee salaries",
      C: "To approve personal loans",
      D: "To open a demat account"
    },
    correct_option: "A",
    explanation: "Bank reconciliation identifies differences between the bank statement and the account holder's cash book.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is the IFSC primarily used for?",
    options: {
      A: "Identifying a bank branch for electronic fund transfers",
      B: "Identifying a customer's tax category",
      C: "Calculating loan interest",
      D: "Checking a credit card PIN"
    },
    correct_option: "A",
    explanation: "IFSC is an eleven-character code used to identify bank branches participating in electronic payment systems.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "Which payment system is commonly used for high-value, real-time gross settlement of funds in India?",
    options: {
      A: "RTGS",
      B: "Recurring Deposit",
      C: "NEFT only",
      D: "Demand Draft"
    },
    correct_option: "A",
    explanation: "RTGS settles transactions individually in real time and is designed for high-value transfers.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is phishing in digital banking?",
    options: {
      A: "A fraudulent attempt to obtain confidential information",
      B: "A method of increasing savings interest",
      C: "A bank's cash deposit service",
      D: "A type of fixed deposit"
    },
    correct_option: "A",
    explanation: "Phishing uses deceptive messages or websites to steal credentials and sensitive information.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "Why should customers avoid sharing their banking PIN?",
    options: {
      A: "It can allow unauthorised access or transactions",
      B: "It automatically closes the account",
      C: "It reduces the account's interest rate",
      D: "It prevents receiving bank statements"
    },
    correct_option: "A",
    explanation: "A PIN is confidential authentication information and should never be disclosed.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loans",
    question_text: "What is loan principal?",
    options: {
      A: "The original amount borrowed",
      B: "The total interest paid",
      C: "The bank's processing fee",
      D: "The borrower's monthly income"
    },
    correct_option: "A",
    explanation: "Principal is the amount borrowed before interest and applicable charges.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Loans",
    question_text: "What does a loan guarantor agree to do?",
    options: {
      A: "Meet the repayment obligation if the borrower defaults, according to the guarantee",
      B: "Receive the loan amount as a gift",
      C: "Set the bank's lending rate",
      D: "Cancel the borrower's identity documents"
    },
    correct_option: "A",
    explanation: "A guarantor accepts liability under the guarantee if the borrower fails to meet the agreed obligations.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Credit Cards",
    question_text: "What is a credit card billing cycle?",
    options: {
      A: "The period during which card transactions are accumulated for a statement",
      B: "The period for opening a savings account",
      C: "The time taken to issue a cheque book",
      D: "The period for renewing a fixed deposit"
    },
    correct_option: "A",
    explanation: "A billing cycle is the period for which card transactions and charges are included in a statement.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Cards",
    question_text: "What does a credit card chargeback generally refer to?",
    options: {
      A: "Reversal of a disputed card transaction through the payment dispute process",
      B: "An increase in the card's credit limit",
      C: "Automatic conversion of a card into a loan",
      D: "Payment of annual card fees"
    },
    correct_option: "A",
    explanation: "A chargeback is a payment reversal initiated through the card dispute process, subject to applicable rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Deposits",
    question_text: "Which deposit account is generally designed for frequent business transactions?",
    options: {
      A: "Current account",
      B: "Fixed deposit",
      C: "Recurring deposit",
      D: "Tax-saving deposit only"
    },
    correct_option: "A",
    explanation: "Current accounts are commonly used by businesses for frequent deposits and withdrawals.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Deposits",
    question_text: "What is premature withdrawal of a fixed deposit?",
    options: {
      A: "Closing the deposit before its maturity date",
      B: "Depositing money after maturity",
      C: "Changing the account holder's address",
      D: "Receiving a monthly bank statement"
    },
    correct_option: "A",
    explanation: "Premature withdrawal means withdrawing or closing a fixed deposit before the agreed maturity date, subject to applicable conditions.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "KYC",
    question_text: "What does customer due diligence help a bank establish?",
    options: {
      A: "The identity and risk profile of a customer",
      B: "The customer's examination marks",
      C: "The market price of shares",
      D: "The customer's electricity consumption"
    },
    correct_option: "A",
    explanation: "Customer due diligence helps banks understand who their customers are and assess associated risks.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulation",
    question_text: "What is the main purpose of deposit insurance in India?",
    options: {
      A: "To protect eligible bank deposits up to the prescribed limit",
      B: "To guarantee profits on stock investments",
      C: "To insure all personal property",
      D: "To guarantee every loan repayment"
    },
    correct_option: "A",
    explanation: "DICGC provides deposit insurance up to the applicable statutory limit, subject to its rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Processing",
    question_text: "Who is the drawer of a cheque?",
    options: {
      A: "The person who issues the cheque",
      B: "The bank branch receiving the cheque",
      C: "The person who clears the cheque",
      D: "The person who prints the cheque book"
    },
    correct_option: "A",
    explanation: "The drawer is the account holder or authorised person who writes and signs the cheque.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "What should a bank representative do before disclosing account information over the phone?",
    options: {
      A: "Verify the customer's identity using approved procedures",
      B: "Ask the caller to guess the account balance",
      C: "Share information with any caller",
      D: "Skip verification for familiar voices"
    },
    correct_option: "A",
    explanation: "Identity verification protects confidential customer information from unauthorised disclosure.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Mathematics",
    question_text: "A customer has ₹12,000 and spends ₹3,750. What is the remaining amount?",
    options: {
      A: "₹8,250",
      B: "₹8,750",
      C: "₹9,250",
      D: "₹7,250"
    },
    correct_option: "A",
    explanation: "₹12,000 minus ₹3,750 equals ₹8,250.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Mathematics",
    question_text: "What is 10% simple interest on ₹20,000 for one year?",
    options: {
      A: "₹2,000",
      B: "₹1,000",
      C: "₹4,000",
      D: "₹200"
    },
    correct_option: "A",
    explanation: "Simple interest equals principal multiplied by rate and time: ₹20,000 × 10% × 1 = ₹2,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Financial Awareness",
    question_text: "What is inflation?",
    options: {
      A: "A general increase in the prices of goods and services over time",
      B: "A continuous fall in all bank deposits",
      C: "An increase in the number of bank branches",
      D: "A reduction in the money supply to zero"
    },
    correct_option: "A",
    explanation: "Inflation is the sustained rise in the general price level, reducing purchasing power.",
    difficulty: "EASY"
  },

  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is a bank lien?",
    options: {
      A: "A bank's right to retain specified assets until an obligation is met",
      B: "A customer's right to withdraw unlimited cash",
      C: "A method of calculating savings interest",
      D: "A document used to open a new branch"
    },
    correct_option: "A",
    explanation: "A lien is a legal right to retain specified property or securities as security for an obligation.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Operations",
    question_text: "What is meant by a stop-payment instruction on a cheque?",
    options: {
      A: "A request to the bank not to honour a specified cheque",
      B: "A request to increase the cheque amount",
      C: "A request to open a new savings account",
      D: "A request to transfer the cheque to another branch"
    },
    correct_option: "A",
    explanation: "A stop-payment instruction asks the bank to prevent payment of a specified cheque, subject to applicable rules and timing.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Payment Systems",
    question_text: "What is the main difference between NEFT and RTGS?",
    options: {
      A: "NEFT processes transfers in batches, while RTGS settles transactions individually in real time",
      B: "NEFT is only for cash deposits, while RTGS is only for cheques",
      C: "Both systems are used only for international transfers",
      D: "RTGS does not involve banks"
    },
    correct_option: "A",
    explanation: "NEFT operates through half-hourly batches, while RTGS provides real-time gross settlement.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Digital Banking",
    question_text: "What is two-factor authentication?",
    options: {
      A: "Verification using two different authentication factors",
      B: "Using the same password twice",
      C: "Logging in from two devices without verification",
      D: "Sharing an OTP with two people"
    },
    correct_option: "A",
    explanation: "Two-factor authentication combines two different types of verification to strengthen account security.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Loans",
    question_text: "What is collateral in secured lending?",
    options: {
      A: "An asset pledged as security for a loan",
      B: "The monthly salary paid by a bank",
      C: "A fee charged for opening a savings account",
      D: "The interest earned on a deposit"
    },
    correct_option: "A",
    explanation: "Collateral is an asset offered as security to support repayment of a loan.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Credit Cards",
    question_text: "What is a credit card cash advance?",
    options: {
      A: "Withdrawing cash using a credit card",
      B: "Receiving a bank salary credit",
      C: "Transferring a fixed deposit to a savings account",
      D: "Increasing a debit card's daily limit"
    },
    correct_option: "A",
    explanation: "A cash advance allows a cardholder to withdraw cash against the credit card facility and may involve fees and interest.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Deposits",
    question_text: "What is the maturity value of a deposit?",
    options: {
      A: "The amount payable at the end of the deposit term",
      B: "Only the amount initially deposited",
      C: "The bank's annual operating cost",
      D: "The customer's monthly withdrawal limit"
    },
    correct_option: "A",
    explanation: "Maturity value is the amount payable when a deposit reaches maturity, including applicable interest.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "KYC",
    question_text: "What is the purpose of a beneficial owner identification process?",
    options: {
      A: "To identify the natural person who ultimately owns or controls an entity",
      B: "To identify the bank's branch manager",
      C: "To calculate a customer's monthly EMI",
      D: "To determine the value of a fixed deposit"
    },
    correct_option: "A",
    explanation: "Beneficial ownership checks help identify the individuals who ultimately own or control a customer entity.",
    difficulty: "HARD"
  },
  {
    role_category: "BANKING",
    topic: "Banking Regulation",
    question_text: "What is the role of the Banking Ombudsman framework now handled under RBI's Integrated Ombudsman Scheme?",
    options: {
      A: "To provide a grievance redress mechanism for eligible complaints against regulated entities",
      B: "To approve every bank loan",
      C: "To set the salaries of bank employees",
      D: "To issue driving licences"
    },
    correct_option: "A",
    explanation: "The RBI Integrated Ombudsman Scheme provides a mechanism for resolving eligible customer complaints against covered regulated entities.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Cheque Processing",
    question_text: "What is the payee on a cheque?",
    options: {
      A: "The person or entity to whom the cheque is payable",
      B: "The bank employee who verifies the cheque",
      C: "The person who prints the cheque book",
      D: "The branch where the account was opened"
    },
    correct_option: "A",
    explanation: "The payee is the named recipient of the cheque payment.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Customer Service",
    question_text: "What should an employee do if a customer requests another person's account details?",
    options: {
      A: "Decline disclosure unless proper authorisation and legal basis exist",
      B: "Share the details if the customer sounds trustworthy",
      C: "Provide the information over social media",
      D: "Send a complete statement to the caller"
    },
    correct_option: "A",
    explanation: "Customer financial information is confidential and must only be disclosed through authorised procedures.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Awareness",
    question_text: "What is monetary policy?",
    options: {
      A: "Policy used by a central bank to influence money supply, liquidity and interest rates",
      B: "A policy for selecting bank employees",
      C: "A method of calculating income tax returns",
      D: "A process for issuing company shares"
    },
    correct_option: "A",
    explanation: "Monetary policy uses tools such as policy rates and liquidity measures to influence economic conditions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Financial Awareness",
    question_text: "What is the repo rate?",
    options: {
      A: "The rate at which the RBI lends short-term funds to eligible banks against securities",
      B: "The interest rate paid on every savings account",
      C: "The rate charged by retailers on debit cards",
      D: "The rate at which customers withdraw cash"
    },
    correct_option: "A",
    explanation: "The repo rate is the policy rate associated with RBI lending funds to banks against eligible securities.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "BANKING",
    topic: "Banking Mathematics",
    question_text: "A customer repays ₹2,500 each month for four months. What is the total amount paid?",
    options: {
      A: "₹10,000",
      B: "₹8,500",
      C: "₹9,000",
      D: "₹12,500"
    },
    correct_option: "A",
    explanation: "₹2,500 multiplied by four months equals ₹10,000.",
    difficulty: "EASY"
  },
  {
    role_category: "BANKING",
    topic: "Banking Mathematics",
    question_text: "A deposit earns ₹600 interest on a principal of ₹12,000 in one year. What is the simple annual interest rate?",
    options: {
      A: "5%",
      B: "4%",
      C: "6%",
      D: "8%"
    },
    correct_option: "A",
    explanation: "Rate = (₹600 ÷ ₹12,000) × 100 = 5%.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "How should a recruiter record a candidate's permission to share application materials with a hiring panel?",
    options: { A: "Obtain and document the candidate's permission before sharing", B: "Share the materials first and ask later", C: "Post the application in a public forum", D: "Assume permission from the act of applying" },
    correct_option: "A",
    explanation: "Candidate information should be shared only through authorized processes and with an appropriate documented basis.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "Why use the same structured interview rubric for candidates applying to the same role?",
    options: { A: "To assess candidates consistently against role-related criteria", B: "To guarantee every candidate receives the same score", C: "To avoid recording interview evidence", D: "To replace all job requirements with personal preferences" },
    correct_option: "A",
    explanation: "A shared rubric supports consistent, job-related evaluation while allowing scores to reflect each candidate's evidence.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "Which approach best reduces irrelevant personal bias during initial resume screening?",
    options: { A: "Compare documented qualifications with predefined job-related criteria", B: "Rank applicants by name familiarity", C: "Prefer candidates who share the reviewer's hobbies", D: "Ignore the published role requirements" },
    correct_option: "A",
    explanation: "Applying predefined, job-related criteria keeps screening focused on evidence relevant to the position.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "A shortlisted applicant requests an accommodation for an interview. What should the recruiter do?",
    options: { A: "Discuss the request privately and arrange an appropriate accommodation", B: "Reject the applicant without discussing the request", C: "Tell all interviewers the applicant's unrelated medical history", D: "Cancel the interview automatically" },
    correct_option: "A",
    explanation: "The recruiter should handle the request confidentially and coordinate an appropriate adjustment through the organization's process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "What does a source-of-hire metric help an organization identify?",
    options: { A: "Which recruitment channels produced successful hires", B: "Which employees used the most leave", C: "The average age of office equipment", D: "The number of payroll deductions per month" },
    correct_option: "A",
    explanation: "Source-of-hire reporting attributes hires to channels such as referrals, job boards or career pages.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "Why should interview questions relate to the essential duties of the advertised role?",
    options: { A: "They help assess capabilities that matter for performing the work", B: "They ensure every applicant gives identical answers", C: "They make job criteria unnecessary", D: "They allow interviewers to avoid taking notes" },
    correct_option: "A",
    explanation: "Job-related questions provide relevant evidence about a candidate's ability to meet role requirements.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "In recruitment planning, what is a talent pool?",
    options: { A: "An organized group of potential candidates with skills relevant to future vacancies", B: "A list of employees currently on leave", C: "A payroll register for temporary staff", D: "A collection of interview rooms" },
    correct_option: "A",
    explanation: "A talent pool helps recruiters maintain contact with suitable potential candidates for future opportunities.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Recruitment and Selection",
    question_text: "A selection decision is taking longer than expected. What is the best update for shortlisted candidates?",
    options: { A: "Share the current status and a realistic next-update date", B: "Promise an offer before a decision is made", C: "Stop responding until the role is filled", D: "Send each candidate another applicant's evaluation" },
    correct_option: "A",
    explanation: "Timely, accurate updates manage expectations without making commitments that have not been approved.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What should HR confirm with a new hire before their first working day?",
    options: { A: "Essential access, equipment, reporting contact and arrival details", B: "The employee's first annual performance rating", C: "The final outcome of every future promotion", D: "A guaranteed change to the employee's job title" },
    correct_option: "A",
    explanation: "Confirming practical arrangements helps the employee begin work safely and with the resources and information they need.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "How does an onboarding checklist help an HR team?",
    options: { A: "It tracks required setup and orientation steps so important tasks are not missed", B: "It replaces all conversations with the new employee", C: "It guarantees the employee will never need training", D: "It removes the need to assign a manager" },
    correct_option: "A",
    explanation: "A checklist makes onboarding tasks visible, assignable and easier to verify as complete.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is the typical purpose of assigning a workplace buddy to a new employee?",
    options: { A: "To provide a peer contact for practical questions and informal orientation", B: "To take over the employee's formal performance reviews", C: "To approve all payroll changes", D: "To replace the employee's manager" },
    correct_option: "A",
    explanation: "A buddy can help a new employee navigate everyday practices, while formal supervision remains with the manager.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "How can a manager make a new employee's first-month expectations clear?",
    options: { A: "Agree on initial deliverables, priorities and check-in dates", B: "Wait until the annual review to discuss any work", C: "Give several conflicting sets of instructions", D: "Avoid explaining how success will be assessed" },
    correct_option: "A",
    explanation: "Clear early expectations help the employee understand priorities and provide regular opportunities to clarify progress.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is the purpose of a probation review when an organization uses a probationary period?",
    options: { A: "To discuss progress against role expectations and identify support needs", B: "To bypass applicable employment terms", C: "To make an automatic decision without reviewing performance", D: "To replace routine feedback for all future periods" },
    correct_option: "A",
    explanation: "A review provides structured feedback and a documented assessment under the organization's terms and applicable requirements.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "Why should workplace conduct expectations be covered during onboarding?",
    options: { A: "Employees need to understand expected behavior and where to seek guidance", B: "It removes the need to apply policies consistently", C: "It allows informal rules to override written policies", D: "It guarantees that no workplace concern will arise" },
    correct_option: "A",
    explanation: "Early guidance helps employees understand conduct standards, reporting routes and available support.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Onboarding",
    question_text: "What is the aim of a required right-to-work check during hiring?",
    options: { A: "To verify work authorization as required by applicable rules", B: "To assess a candidate's personal beliefs", C: "To determine an applicant's medical history", D: "To replace role qualification checks" },
    correct_option: "A",
    explanation: "Where required, employers verify a person's authorization to work using the prescribed process and appropriate records.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "What does an HR service-level target define?",
    options: { A: "An expected timeframe or standard for responding to or resolving a request", B: "An employee's guaranteed promotion date", C: "The number of holidays in every country", D: "A replacement for documenting requests" },
    correct_option: "A",
    explanation: "Service-level targets set measurable expectations for handling HR requests and support workload monitoring.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "Why should an HR system record the effective date of a personnel change?",
    options: { A: "To apply and report the change in the correct period", B: "To hide when the change was approved", C: "To make employee records impossible to audit", D: "To avoid updating related systems" },
    correct_option: "A",
    explanation: "The effective date supports accurate history and timely updates to dependent processes such as payroll or benefits.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "What can a position control number help HR track?",
    options: { A: "An authorized position and its status in workforce planning", B: "The employee's personal bank password", C: "The daily temperature of an office", D: "A candidate's interview answers after deletion" },
    correct_option: "A",
    explanation: "A position identifier can connect an approved role to its hiring, occupancy and workforce-planning status.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "Why should duplicate employee profiles be resolved before payroll is processed?",
    options: { A: "Duplicates can lead to incorrect or repeated transactions and records", B: "They make salary calculations automatically more accurate", C: "They eliminate the need for employee identifiers", D: "They prevent all changes to tax records" },
    correct_option: "A",
    explanation: "A single verified employee record helps prevent duplicate payments and inconsistent payroll data.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "What is an HR case-management system primarily used to do?",
    options: { A: "Log, assign and track employee or manager requests through resolution", B: "Publish private employee files publicly", C: "Calculate customer credit scores", D: "Replace every conversation with an employee" },
    correct_option: "A",
    explanation: "Case-management tools provide an organized record of requests, ownership, status and resolution.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "How should HR respond to an authorized request to correct an employee's personal details?",
    options: { A: "Verify the request, update the appropriate record and retain an audit trail", B: "Change unrelated employee records as well", C: "Ignore the request without review", D: "Share the details with all staff before updating them" },
    correct_option: "A",
    explanation: "Verification and documented updates help keep records accurate while protecting personal information.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Operations",
    question_text: "When providing employment verification, what information should HR normally confirm?",
    options: { A: "Accurate, authorized facts within policy, such as employment dates or title", B: "Unverified opinions about the employee's personal life", C: "Another employee's compensation details", D: "Confidential investigation records unrelated to the request" },
    correct_option: "A",
    explanation: "Employment verification should be factual, authorized and limited to information permitted by policy and applicable rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Labour Law Basics",
    question_text: "Why may an employer be required to display specified workplace notices?",
    options: { A: "To make required information about rights, rules or safety accessible", B: "To replace individual employment records", C: "To publish confidential employee data", D: "To avoid communicating policy changes" },
    correct_option: "A",
    explanation: "Some laws require notices so employees can access particular workplace information; applicable requirements vary by location.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Labour Law Basics",
    question_text: "Why does accurate worker classification matter?",
    options: { A: "It helps determine which legal and contractual requirements apply", B: "It lets an employer disregard the actual working arrangement", C: "It guarantees that no employment obligations apply", D: "It replaces payroll recordkeeping" },
    correct_option: "A",
    explanation: "Classification should reflect the working relationship because it can affect rights, benefits, taxes and employer obligations.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Labour Law Basics",
    question_text: "What is the basic purpose of a statutory minimum wage?",
    options: { A: "To establish a legally required lower limit on covered wages", B: "To set the maximum salary for every occupation", C: "To replace all agreed compensation terms", D: "To guarantee identical pay for every role" },
    correct_option: "A",
    explanation: "Minimum-wage rules establish a wage floor for covered workers, subject to the applicable jurisdiction and rules.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Labour Law Basics",
    question_text: "Why should working-time and overtime records be maintained where required?",
    options: { A: "They support accurate pay calculations and demonstrate compliance", B: "They allow hours to be changed without evidence", C: "They replace a written attendance policy", D: "They ensure every employee works overtime" },
    correct_option: "A",
    explanation: "Reliable records help verify hours worked, applicable overtime and compliance with working-time requirements.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Labour Law Basics",
    question_text: "What is a common role of an employee representative body?",
    options: { A: "To provide a channel for employee consultation or collective discussion", B: "To make individual payroll changes without authorization", C: "To replace all safety procedures", D: "To disclose confidential personnel files" },
    correct_option: "A",
    explanation: "Depending on local law and arrangements, representatives can support consultation and communication between employees and management.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Labour Law Basics",
    question_text: "If an internal workplace policy conflicts with applicable labour law, what should HR do?",
    options: { A: "Follow the applicable legal requirement and review the policy", B: "Apply the policy because it is internal", C: "Ask employees to waive the law informally", D: "Ignore both the policy and the law" },
    correct_option: "A",
    explanation: "Internal policies must be administered consistently with applicable law; a conflict should be escalated and corrected.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Labour Law Basics",
    question_text: "Before processing a deduction described as statutory, what should payroll verify?",
    options: { A: "The legal basis, applicable rate and correct employee or pay-period details", B: "Whether the employee's manager prefers the deduction", C: "Whether another employee received a different deduction", D: "Whether the deduction can be hidden from the payslip" },
    correct_option: "A",
    explanation: "Verifying the governing requirement and calculation helps ensure deductions are lawful and accurately recorded.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "What does a payroll variance report help payroll staff identify?",
    options: { A: "Unexpected differences between current payroll results and a comparison baseline", B: "Which candidates should be interviewed", C: "Which office supplies are out of stock", D: "The employee's preferred training format" },
    correct_option: "A",
    explanation: "Variance reporting highlights unusual changes that may need investigation before payroll is finalized.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "Why reconcile payroll totals with the general ledger?",
    options: { A: "To confirm payroll costs are recorded consistently in financial accounts", B: "To change employee attendance without approval", C: "To replace payroll authorization controls", D: "To calculate interview conversion rates" },
    correct_option: "A",
    explanation: "Reconciliation helps detect differences between payroll records and the corresponding accounting entries.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "How should payroll handle an approved retroactive salary adjustment?",
    options: { A: "Calculate the difference for the affected period and apply required adjustments", B: "Apply the new amount only to future periods without review", C: "Delete the earlier payroll records", D: "Pay an estimated amount without documenting it" },
    correct_option: "A",
    explanation: "Payroll should use the approved effective date, recalculate affected amounts and record any required deductions or adjustments.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "What is the purpose of validating payroll inputs before calculation?",
    options: { A: "To check that required data is complete, plausible and correctly formatted", B: "To prevent authorized changes from entering payroll", C: "To approve every change automatically", D: "To remove the need for payroll review" },
    correct_option: "A",
    explanation: "Input validation catches missing or inconsistent information before it can affect payroll results.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "Why should payroll preparation and payroll approval be assigned to separate authorized people where practicable?",
    options: { A: "Segregation of duties reduces the risk of undetected errors or misuse", B: "It ensures payroll is processed without review", C: "It removes the need for access controls", D: "It allows approvers to alter records without a trace" },
    correct_option: "A",
    explanation: "Independent preparation and approval provide an additional control over sensitive payment transactions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "What does a year-to-date payroll amount represent?",
    options: { A: "The cumulative amount recorded from the start of the relevant year through the current period", B: "Only the employee's next scheduled payment", C: "The employee's total expected earnings for their entire career", D: "The prior year's final payroll amount only" },
    correct_option: "A",
    explanation: "Year-to-date figures accumulate relevant payroll values from the beginning of the reporting year.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Payroll Administration",
    question_text: "What should payroll verify before releasing a salary payment file to the bank?",
    options: { A: "Approved totals, employee payment details and required file controls", B: "That the file contains no review or authorization", C: "That every employee uses the same bank account", D: "That the file is sent through a public channel" },
    correct_option: "A",
    explanation: "Pre-release checks help ensure the file is authorized, complete, accurate and transmitted securely.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Attendance Management",
    question_text: "What does an attendance grace period usually define?",
    options: { A: "A policy-defined interval before a late arrival is recorded as tardy", B: "A guaranteed extension of every employee's workday", C: "A period when attendance records are deleted", D: "An automatic approval for overtime" },
    correct_option: "A",
    explanation: "A grace period is a defined attendance rule and should be applied consistently under the organization's policy.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance Management",
    question_text: "How should an approved shift swap be reflected in attendance records?",
    options: { A: "Update the authorized roster so expected hours and assignments are accurate", B: "Leave the original roster unchanged", C: "Record both employees as absent", D: "Change the payroll period without approval" },
    correct_option: "A",
    explanation: "Recording an approved swap keeps schedules and attendance expectations aligned and auditable.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance Management",
    question_text: "What can an attendance exception report highlight?",
    options: { A: "Missing punches, unusual hours or other records needing review", B: "The highest-rated job applicants", C: "Employees' private medical diagnoses", D: "The annual cost of office furniture" },
    correct_option: "A",
    explanation: "Exception reports direct attention to attendance entries that may require verification or correction.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Attendance Management",
    question_text: "Why distinguish approved leave from an absence without approval in attendance records?",
    options: { A: "They have different authorization and may have different policy or payroll treatment", B: "Both must always be recorded as working time", C: "The distinction removes the need to notify a manager", D: "Approved leave should never be documented" },
    correct_option: "A",
    explanation: "Accurate status records support fair policy administration and correct leave and payroll processing.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Attendance Management",
    question_text: "What is the main control purpose of an overtime approval workflow?",
    options: { A: "To confirm overtime is authorized and recorded under applicable rules", B: "To prevent employees from reporting hours worked", C: "To approve overtime after records are deleted", D: "To guarantee that every request is rejected" },
    correct_option: "A",
    explanation: "A documented workflow supports oversight, accurate time records and compliance with applicable overtime requirements.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Attendance Management",
    question_text: "An employee has no clock-out entry. What should HR do before changing the recorded hours?",
    options: { A: "Use the correction process to verify the hours with appropriate evidence", B: "Assume the employee worked the maximum shift", C: "Delete the whole week's attendance", D: "Change the record based on an unrelated employee's schedule" },
    correct_option: "A",
    explanation: "A missing punch should be reviewed and corrected through an authorized, documented process rather than guessed.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is a conflict of interest in a workplace decision?",
    options: { A: "A personal interest that could improperly influence professional judgment", B: "A disagreement about a project deadline", C: "A routine team meeting", D: "An approved employee transfer" },
    correct_option: "A",
    explanation: "A conflict can arise when personal interests may affect, or appear to affect, an employee's impartial work decisions.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "How can HR update a complainant about a review while protecting confidentiality?",
    options: { A: "Share appropriate process status without disclosing private details about others", B: "Send all witness statements to the entire team", C: "Promise a specific outcome before the review", D: "Refuse to acknowledge any communication" },
    correct_option: "A",
    explanation: "Careful status updates support transparency while preserving the privacy and integrity of the process.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is the purpose of an interactive workplace accommodation discussion?",
    options: { A: "To understand the work-related need and consider appropriate options", B: "To disclose the employee's private information to coworkers", C: "To guarantee a particular outcome before review", D: "To bypass applicable policy and legal requirements" },
    correct_option: "A",
    explanation: "A respectful discussion helps identify workable adjustments while handling sensitive information appropriately.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "Why document the actions and agreed follow-up from a workplace mediation?",
    options: { A: "To clarify responsibilities and provide a record of agreed next steps", B: "To publish the discussion to the whole organization", C: "To declare a party at fault without agreement", D: "To prevent either party from raising a future concern" },
    correct_option: "A",
    explanation: "A concise, appropriately restricted record helps participants understand and follow any agreed actions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "What is a workplace non-retaliation rule intended to protect?",
    options: { A: "People who raise concerns in good faith or participate in a review", B: "Managers from all performance feedback", C: "Confidential data from authorized investigators", D: "Employees who falsify business records" },
    correct_option: "A",
    explanation: "Non-retaliation rules discourage adverse treatment for protected reporting or participation, consistent with applicable policy and law.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Employee Relations",
    question_text: "Two employees give conflicting accounts of a workplace incident. What should the manager do first?",
    options: { A: "Gather relevant information impartially before reaching a conclusion", B: "Accept the first account without review", C: "Publicly accuse both employees", D: "Delete the incident record" },
    correct_option: "A",
    explanation: "An impartial fact-finding approach avoids premature conclusions and supports a fair response.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is the purpose of a performance-rating calibration meeting?",
    options: { A: "To review rating consistency against shared standards and evidence", B: "To guarantee every employee receives the same rating", C: "To replace individual performance discussions", D: "To decide ratings without considering work evidence" },
    correct_option: "A",
    explanation: "Calibration helps managers apply standards consistently while preserving differences supported by performance evidence.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "Why distinguish an outcome goal from a behavioral expectation?",
    options: { A: "One describes a result while the other describes how work should be performed", B: "Both are identical measures of attendance", C: "Behavioral expectations make results irrelevant", D: "Outcome goals cannot be reviewed" },
    correct_option: "A",
    explanation: "Considering both results and behaviors provides a more complete view of performance and how outcomes were achieved.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What should a useful quarterly performance check-in cover?",
    options: { A: "Progress, obstacles, priorities and any needed support or adjustments", B: "Only the employee's personal spending", C: "A final rating with no discussion", D: "Unrelated confidential information about coworkers" },
    correct_option: "A",
    explanation: "Regular check-ins allow managers and employees to review progress and address changing needs before a formal review.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What does a competency framework describe?",
    options: { A: "Skills, knowledge and behaviors associated with effective work in roles", B: "The organization's building floor plan", C: "A list of employee bank accounts", D: "The dates of every public holiday" },
    correct_option: "A",
    explanation: "Competency frameworks define capabilities that can guide hiring, development and performance discussions.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "Which feature makes a performance objective easier to measure?",
    options: { A: "A defined indicator, target and timeframe", B: "A vague phrase with no expected result", C: "A target that changes without notice", D: "A personal opinion unrelated to the role" },
    correct_option: "A",
    explanation: "A measurable objective specifies evidence of progress and when the result is expected.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "Why should an employee have an opportunity to comment on a performance review?",
    options: { A: "They can provide context, correct factual errors and discuss next steps", B: "They must be allowed to erase all management records", C: "It guarantees a higher rating", D: "It removes the need for supporting evidence" },
    correct_option: "A",
    explanation: "Employee input can improve factual accuracy and make the review discussion more balanced.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Performance Management",
    question_text: "What is a performance evidence log used for?",
    options: { A: "To record relevant examples and feedback over a review period", B: "To store unrelated personal rumors", C: "To replace agreed goals after the review", D: "To make ratings without reference to work" },
    correct_option: "A",
    explanation: "A timely evidence log supports a review based on work-related examples rather than relying only on recent events or memory.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is blended learning?",
    options: { A: "A planned combination of learning methods such as instructor-led and self-paced study", B: "A course with no learning objectives", C: "A payroll system that combines salaries", D: "A training session attended only by managers" },
    correct_option: "A",
    explanation: "Blended learning combines complementary delivery methods to support the intended learning outcomes.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "Why should training materials be accessible to employees with disabilities?",
    options: { A: "Accessibility enables equitable participation and use of the learning content", B: "It removes the need to check learning outcomes", C: "It guarantees identical learning preferences", D: "It limits training to employees with special approval" },
    correct_option: "A",
    explanation: "Accessible materials help employees participate and may be required by applicable accessibility rules.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What does a learning-transfer measure assess?",
    options: { A: "Whether employees apply learned skills in their work", B: "The number of chairs in a training room", C: "How quickly an employee completes payroll", D: "Whether a course invitation was sent" },
    correct_option: "A",
    explanation: "Learning transfer focuses on applying knowledge or skills on the job after training.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "When training funds are limited, how should HR prioritize proposed courses?",
    options: { A: "Consider role needs, organizational risk and mandatory requirements", B: "Select only the courses with the longest titles", C: "Approve requests without reviewing their purpose", D: "Choose solely by the requester's job level" },
    correct_option: "A",
    explanation: "Prioritization should reflect business capability needs, risk and any applicable mandatory training obligations.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "What is a train-the-trainer approach?",
    options: { A: "Preparing selected facilitators to deliver learning to others", B: "Allowing trainees to approve payroll", C: "Replacing every instructor with a written test", D: "Training employees only by assigning extra work" },
    correct_option: "A",
    explanation: "Train-the-trainer programs build facilitator capability so learning can be delivered consistently to a wider group.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Training and Development",
    question_text: "Why is attendance at a course not, by itself, proof that a skill was mastered?",
    options: { A: "Presence does not show whether the learner understood or can apply the skill", B: "Every attendee automatically passes any assessment", C: "Attendance records are never useful", D: "Skills cannot be evaluated after training" },
    correct_option: "A",
    explanation: "Attendance records participation; assessments or workplace observation may be needed to evaluate learning and application.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Compliance",
    question_text: "What information is commonly maintained in an HR compliance register?",
    options: { A: "Applicable obligations, responsible owners, due dates and evidence", B: "Employees' personal passwords", C: "Unverified allegations about applicants", D: "Only the office seating plan" },
    correct_option: "A",
    explanation: "A compliance register helps assign and monitor obligations and retain evidence of completion.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Compliance",
    question_text: "Why should access to employee medical records be restricted?",
    options: { A: "They contain sensitive personal information that should be available only on a need-to-know basis", B: "Managers should publish them to improve attendance", C: "Medical records are never confidential", D: "Restricting access removes the need for secure storage" },
    correct_option: "A",
    explanation: "Limiting access protects sensitive information and supports privacy and confidentiality obligations.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Compliance",
    question_text: "What is a conflict-of-interest disclosure intended to do?",
    options: { A: "Identify a personal interest that may affect an employee's work decision", B: "Record every employee's annual leave", C: "Replace approval for business expenses", D: "Publish confidential payroll data" },
    correct_option: "A",
    explanation: "Disclosure allows the organization to assess and manage a potential conflict before it affects a decision.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Compliance",
    question_text: "What should HR do first when it suspects employee payroll data was exposed?",
    options: { A: "Follow the incident-response process and notify designated security or privacy contacts", B: "Forward the data to more employees to confirm the issue", C: "Delete all evidence before reporting", D: "Post the affected records publicly" },
    correct_option: "A",
    explanation: "Prompt escalation through the established incident process helps contain exposure, preserve evidence and meet reporting duties.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Compliance",
    question_text: "Why retain evidence that an employee completed required compliance training?",
    options: { A: "To demonstrate completion and support follow-up or audit checks", B: "To replace the training content", C: "To make completion dates impossible to verify", D: "To share employee results publicly" },
    correct_option: "A",
    explanation: "A reliable completion record can demonstrate participation and identify who may still need training.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "HR Compliance",
    question_text: "A required regulatory filing deadline may be missed. What should the responsible HR team do?",
    options: { A: "Escalate the risk promptly and coordinate corrective action with the appropriate owner", B: "Wait until after the deadline to tell anyone", C: "Alter unrelated records to hide the delay", D: "Assume the deadline no longer applies" },
    correct_option: "A",
    explanation: "Early escalation gives the organization time to address the risk and follow applicable notification or remediation procedures.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "HR Compliance",
    question_text: "What does an employee compliance attestation generally record?",
    options: { A: "A person's confirmation that they reviewed or understand specified obligations", B: "An automatic guarantee that no breach can occur", C: "A replacement for every required investigation", D: "An employee's unverified performance rating" },
    correct_option: "A",
    explanation: "An attestation documents a confirmation, but does not replace training, controls or investigation when needed.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety",
    question_text: "What is a safety data sheet used for in a workplace handling chemicals?",
    options: { A: "Providing information about chemical hazards, safe handling and emergency measures", B: "Recording employee performance ratings", C: "Approving salary changes", D: "Listing candidate references" },
    correct_option: "A",
    explanation: "Safety data sheets provide information that helps workers understand and manage chemical-related risks.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety",
    question_text: "Why review patterns in near-miss reports even when no one was injured?",
    options: { A: "They can reveal hazards that should be controlled before harm occurs", B: "They prove that a workplace is completely safe", C: "They should be used to discourage reporting", D: "They replace investigation of actual incidents" },
    correct_option: "A",
    explanation: "Near-miss trends can expose recurring risks and help prioritize preventive controls.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety",
    question_text: "What is the general order represented by the hierarchy of safety controls?",
    options: { A: "Prefer eliminating hazards before relying on less effective administrative measures or protective equipment", B: "Use personal protective equipment before considering any other control", C: "Replace hazard controls with warning signs only", D: "Apply controls only after an injury occurs" },
    correct_option: "A",
    explanation: "The hierarchy prioritizes removing or reducing hazards at their source before relying on measures that depend more on individual behavior.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety",
    question_text: "What should employees generally do when a workplace fire alarm sounds?",
    options: { A: "Follow the emergency procedure and evacuate by the designated safe route", B: "Wait at their desks until a manager visits", C: "Use elevators regardless of the emergency plan", D: "Return for personal belongings before leaving" },
    correct_option: "A",
    explanation: "Employees should follow the site's emergency instructions and proceed to a safe location without delaying evacuation.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety",
    question_text: "Why must emergency exits and access routes be kept clear?",
    options: { A: "People need unobstructed routes to leave safely during an emergency", B: "They are intended for long-term storage", C: "Obstructions improve evacuation flow", D: "Clear routes are needed only during inspections" },
    correct_option: "A",
    explanation: "Keeping exits and routes clear supports timely evacuation and access for emergency response.",
    difficulty: "EASY"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety",
    question_text: "After providing first aid at work, what should the responder generally do?",
    options: { A: "Follow site procedures for escalation and incident documentation", B: "Share the person's medical details with the whole office", C: "Discard all incident information immediately", D: "Make a public diagnosis of the person" },
    correct_option: "A",
    explanation: "The responder should seek further assistance when needed and record the event according to workplace procedure while protecting privacy.",
    difficulty: "MEDIUM"
  },
  {
    role_category: "HR",
    topic: "Workplace Safety",
    question_text: "What is a workplace safety inspection checklist intended to help identify?",
    options: { A: "Hazards, unsafe conditions and whether required controls are in place", B: "Employees who should receive a salary increase", C: "Candidates for a recruitment campaign", D: "Personal opinions about coworkers" },
    correct_option: "A",
    explanation: "A checklist provides a consistent way to inspect conditions and record issues that need corrective action.",
    difficulty: "EASY"
  }
];

// --------------------------------------------------
// HR ROUND QUESTION BANK
// --------------------------------------------------

const hrQuestions = candidateHrQuestions.map((q, index) => ({
  role_category: 'HR_ROUND',
  topic: q.topic,
  question_text: q.question_text,
  options: q.options,
  correct_option: q.correct_option,
  marks: 1,
  is_active: true
}));

if (hrQuestions.length !== 100) {
  throw new Error(
    `Expected 100 HR questions, found ${hrQuestions.length}`
  );
}

QUESTIONS.push(...hrQuestions);

async function seedCandidateAssessmentQuestions() {
  const bankingCount = QUESTIONS.filter(q => q.role_category === 'BANKING').length;
  const hrCount = QUESTIONS.filter(q => q.role_category === 'HR').length;

    if (bankingCount < 500 || hrCount < 500) {
    throw new Error(
      `Question bank incomplete. BANKING: ${bankingCount}/500, HR: ${hrCount}/500`
    );
  }

  const seen = new Set();

  for (const q of QUESTIONS) {
    const key = `${q.role_category}:${q.question_text.trim().toLowerCase()}`;

    if (seen.has(key)) {
      throw new Error(`Duplicate question: ${q.question_text}`);
    }
    seen.add(key);

    if (
      !q.topic ||
      !q.question_text ||
      !q.options ||
      !['A', 'B', 'C', 'D'].every(k => q.options[k]) ||
      !['A', 'B', 'C', 'D'].includes(q.correct_option)
    ) {
      throw new Error(`Invalid question: ${q.question_text}`);
    }
  }

  const client = await getClient();

  try {
    await client.query('BEGIN');

    for (const q of QUESTIONS) {
      await client.query(
        `INSERT INTO candidate_assessment_questions
            (role_category, topic, question_text, options,
            correct_option, explanation, difficulty, is_active)
            SELECT $1::varchar,$2::varchar,$3::text,$4::jsonb,
                    $5::varchar,$6::text,$7::varchar,TRUE
            WHERE NOT EXISTS (
            SELECT 1 FROM candidate_assessment_questions
            WHERE role_category=$1::varchar
                AND LOWER(TRIM(question_text))=LOWER(TRIM($3::text))
            )`,
        [
          q.role_category,
          q.topic,
          q.question_text.trim(),
          JSON.stringify(q.options),
          q.correct_option,
          q.explanation || '',
          q.difficulty || 'MEDIUM'
        ]
      );
    }

    const { rows } = await client.query(
      `SELECT role_category, COUNT(*)::int AS total
       FROM candidate_assessment_questions
       WHERE is_active = TRUE
         AND role_category IN ('BANKING', 'HR', 'HR_ROUND')
       GROUP BY role_category`
    );

    const counts = Object.fromEntries(
      rows.map(row => [row.role_category, row.total])
    );

    if ((counts.BANKING || 0) < 500 || (counts.HR || 0) < 500) {
      throw new Error(
        `Active question count insufficient. BANKING: ${counts.BANKING || 0}, HR: ${counts.HR || 0}`
      );
    }

    await client.query('COMMIT');
    console.log('Candidate question bank seeded:', counts);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { seedCandidateAssessmentQuestions };

if (require.main === module) {
  seedCandidateAssessmentQuestions()
    .then(() => process.exit(0))
    .catch(error => {
      console.error('Question bank seeding failed:', error);
      process.exit(1);
    });
}
