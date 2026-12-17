const candidateHrQuestions = [
  {
    topic: 'Workplace Ethics',
    question_text: 'You notice a colleague sharing confidential customer information with an unauthorised person. What should you do?',
    options: {
      A: 'Ignore it',
      B: 'Report it through the proper channel',
      C: 'Share the information yourself',
      D: 'Discuss it publicly'
    },
    correct_option: 'B'
  },
  {
    topic: 'Communication',
    question_text: 'What is the best way to handle an instruction you do not understand?',
    options: {
      A: 'Guess what is required',
      B: 'Ignore the instruction',
      C: 'Politely ask for clarification',
      D: 'Ask an unrelated colleague'
    },
    correct_option: 'C'
  },
  {
    topic: 'Time Management',
    question_text: 'You have two urgent tasks with similar deadlines. What should you do first?',
    options: {
      A: 'Prioritise based on urgency and impact',
      B: 'Complete the easiest task only',
      C: 'Postpone both tasks',
      D: 'Wait for someone else'
    },
    correct_option: 'A'
  },
  {
    topic: 'Teamwork',
    question_text: 'A teammate is struggling to complete an assigned task. What is the best response?',
    options: {
      A: 'Blame the teammate',
      B: 'Ignore the situation',
      C: 'Take credit for their work',
      D: 'Offer appropriate support'
    },
    correct_option: 'D'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer is angry about a delay. What should you do?',
    options: {
      A: 'Argue with the customer',
      B: 'Listen calmly and explain the next steps',
      C: 'Disconnect the call',
      D: 'Make an unrealistic promise'
    },
    correct_option: 'B'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What is the primary purpose of KYC in banking?',
    options: {
      A: 'To increase transaction charges',
      B: 'To promote a bank product',
      C: 'To verify a customer’s identity',
      D: 'To guarantee loan approval'
    },
    correct_option: 'C'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'A customer is not eligible for a financial product. What should you do?',
    options: {
      A: 'Explain the eligibility criteria honestly',
      B: 'Submit false information',
      C: 'Promise guaranteed approval',
      D: 'Use another customer’s documents'
    },
    correct_option: 'A'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'Which factor should primarily guide a fair recruitment decision?',
    options: {
      A: 'Personal friendship',
      B: 'Candidate appearance',
      C: 'Unverified rumours',
      D: 'Skills and role requirements'
    },
    correct_option: 'D'
  },
  {
    topic: 'Problem Solving',
    question_text: 'You discover an error in a report you have already submitted. What should you do?',
    options: {
      A: 'Hide the error',
      B: 'Inform the concerned person and submit a correction',
      C: 'Blame another employee',
      D: 'Delete the original records'
    },
    correct_option: 'B'
  },
  {
    topic: 'Digital Safety',
    question_text: 'You receive an email asking for your company password through an unfamiliar link. What should you do?',
    options: {
      A: 'Click the link immediately',
      B: 'Share the password',
      C: 'Avoid the link and report the suspicious email',
      D: 'Forward it to everyone'
    },
    correct_option: 'C'
  },
  {
    topic: 'Workplace Ethics',
    question_text: 'What should an employee do when they have a conflict of interest?',
    options: {
      A: 'Disclose it to the appropriate authority',
      B: 'Keep it hidden',
      C: 'Use it for personal benefit',
      D: 'Ask a customer to decide'
    },
    correct_option: 'A'
  },
  {
    topic: 'Communication',
    question_text: 'Which approach demonstrates active listening?',
    options: {
      A: 'Interrupting frequently',
      B: 'Checking unrelated messages',
      C: 'Changing the subject',
      D: 'Paying attention and confirming understanding'
    },
    correct_option: 'D'
  },
  {
    topic: 'Time Management',
    question_text: 'What is the best way to avoid missing important deadlines?',
    options: {
      A: 'Depend only on memory',
      B: 'Maintain a task schedule and track progress',
      C: 'Start every task at the last minute',
      D: 'Avoid planning'
    },
    correct_option: 'B'
  },
  {
    topic: 'Teamwork',
    question_text: 'Two team members disagree about how to complete a task. What is the best approach?',
    options: {
      A: 'Escalate the argument publicly',
      B: 'Stop working',
      C: 'Discuss the options professionally and agree on a solution',
      D: 'Ignore the project'
    },
    correct_option: 'C'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer asks a question to which you do not know the answer. What should you do?',
    options: {
      A: 'Admit you need to verify and provide accurate information',
      B: 'Invent an answer',
      C: 'End the conversation',
      D: 'Give unrelated information'
    },
    correct_option: 'A'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What does a nominee generally represent in a bank account?',
    options: {
      A: 'The bank manager',
      B: 'The account auditor',
      C: 'The person who approves transactions',
      D: 'The person nominated to receive funds in applicable circumstances'
    },
    correct_option: 'D'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'Why should product charges be explained before a customer agrees to purchase?',
    options: {
      A: 'To make the conversation longer',
      B: 'To ensure informed customer consent',
      C: 'To avoid answering questions',
      D: 'To increase pressure on the customer'
    },
    correct_option: 'B'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'What is the purpose of an employee induction programme?',
    options: {
      A: 'To replace the employment agreement',
      B: 'To evaluate customers',
      C: 'To familiarise new employees with the organisation and role',
      D: 'To avoid training'
    },
    correct_option: 'C'
  },
  {
    topic: 'Problem Solving',
    question_text: 'When a problem keeps recurring, what should be investigated?',
    options: {
      A: 'Its root cause',
      B: 'Only the person reporting it',
      C: 'How to conceal it',
      D: 'Unrelated activities'
    },
    correct_option: 'A'
  },
  {
    topic: 'Digital Safety',
    question_text: 'What should you do before opening an unexpected attachment?',
    options: {
      A: 'Disable security software',
      B: 'Forward it to colleagues',
      C: 'Download it on every device',
      D: 'Verify the sender and check whether the attachment is safe'
    },
    correct_option: 'D'
  },
    // 21
  {
    topic: 'Workplace Ethics',
    question_text: 'An employee accidentally receives a confidential salary sheet. What should they do?',
    options: {
      A: 'Share it with friends',
      B: 'Keep a personal copy',
      C: 'Inform the sender and avoid sharing it',
      D: 'Post it in the team group'
    },
    correct_option: 'C'
  },
  {
    topic: 'Communication',
    question_text: 'Which communication method is most suitable for documenting an important work decision?',
    options: {
      A: 'A documented email or approved work platform',
      B: 'An informal rumour',
      C: 'A personal social media post',
      D: 'An undocumented verbal comment'
    },
    correct_option: 'A'
  },
  {
    topic: 'Time Management',
    question_text: 'What should you do when an unexpected urgent task affects your existing schedule?',
    options: {
      A: 'Ignore the new task',
      B: 'Miss all deadlines silently',
      C: 'Stop communicating',
      D: 'Reprioritise tasks and inform the concerned person'
    },
    correct_option: 'D'
  },
  {
    topic: 'Teamwork',
    question_text: 'What makes delegation effective?',
    options: {
      A: 'Giving unclear instructions',
      B: 'Assigning responsibility with clear expectations',
      C: 'Avoiding follow-up',
      D: 'Assigning work without considering skills'
    },
    correct_option: 'B'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer repeatedly interrupts while you explain a process. What should you do?',
    options: {
      A: 'Raise your voice',
      B: 'End the call immediately',
      C: 'Remain calm and allow the customer to explain their concern',
      D: 'Refuse further assistance'
    },
    correct_option: 'C'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What does IFSC help identify?',
    options: {
      A: 'A bank branch for electronic fund transfers',
      B: 'A customer’s credit score',
      C: 'A debit card PIN',
      D: 'A loan repayment date'
    },
    correct_option: 'A'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'A customer asks whether a financial product has any risk. What should you do?',
    options: {
      A: 'Say every product is risk-free',
      B: 'Avoid discussing risks',
      C: 'Guarantee returns without evidence',
      D: 'Explain relevant risks accurately'
    },
    correct_option: 'D'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'What is the best way to conduct a structured interview?',
    options: {
      A: 'Ask unrelated personal questions',
      B: 'Use consistent role-related questions and evaluation criteria',
      C: 'Select a candidate before the interview',
      D: 'Ignore the job requirements'
    },
    correct_option: 'B'
  },
  {
    topic: 'Problem Solving',
    question_text: 'You have identified several possible solutions to a work problem. What should guide your choice?',
    options: {
      A: 'Personal convenience alone',
      B: 'The most expensive option',
      C: 'Effectiveness, feasibility and impact',
      D: 'The first suggestion received'
    },
    correct_option: 'C'
  },
  {
    topic: 'Digital Safety',
    question_text: 'Why should employees use strong, unique passwords?',
    options: {
      A: 'To reduce the risk of unauthorised account access',
      B: 'To make passwords easier to share',
      C: 'To avoid software updates',
      D: 'To increase internet speed'
    },
    correct_option: 'A'
  },

  // 31
  {
    topic: 'Workplace Ethics',
    question_text: 'You observe an employee falsifying attendance records. What is the appropriate response?',
    options: {
      A: 'Copy the behaviour',
      B: 'Ignore it in every situation',
      C: 'Publicly shame the employee',
      D: 'Report the matter through the authorised process'
    },
    correct_option: 'D'
  },
  {
    topic: 'Communication',
    question_text: 'What is the purpose of constructive feedback?',
    options: {
      A: 'To embarrass an employee',
      B: 'To help improve performance through specific guidance',
      C: 'To create conflict',
      D: 'To discourage questions'
    },
    correct_option: 'B'
  },
  {
    topic: 'Time Management',
    question_text: 'Which task should generally receive priority?',
    options: {
      A: 'An urgent task with significant business impact',
      B: 'A task with no deadline',
      C: 'A task unrelated to your responsibilities',
      D: 'A task chosen randomly'
    },
    correct_option: 'A'
  },
  {
    topic: 'Teamwork',
    question_text: 'A colleague receives recognition for a task you both completed. What is the professional response?',
    options: {
      A: 'Argue in front of customers',
      B: 'Stop cooperating',
      C: 'Discuss contributions respectfully with the manager',
      D: 'Spread negative comments'
    },
    correct_option: 'C'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer provides incomplete documents. What should you do?',
    options: {
      A: 'Submit the application with invented details',
      B: 'Explain which documents are missing',
      C: 'Reject the customer without explanation',
      D: 'Use another person’s documents'
    },
    correct_option: 'B'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What is the main purpose of a bank statement?',
    options: {
      A: 'To guarantee a loan',
      B: 'To create a debit card PIN',
      C: 'To verify employee attendance',
      D: 'To show account transactions over a period'
    },
    correct_option: 'D'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'A customer is unsure about buying a product. What should a sales employee do?',
    options: {
      A: 'Provide clear information and allow an informed decision',
      B: 'Threaten the customer',
      C: 'Hide important conditions',
      D: 'Create false urgency'
    },
    correct_option: 'A'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'Why should candidate information be kept confidential?',
    options: {
      A: 'To prevent candidates from applying elsewhere',
      B: 'To avoid maintaining records',
      C: 'To protect personal information and privacy',
      D: 'To make recruitment slower'
    },
    correct_option: 'C'
  },
  {
    topic: 'Problem Solving',
    question_text: 'A process is taking longer than expected because of repeated errors. What is the best first step?',
    options: {
      A: 'Blame the newest employee',
      B: 'Identify where and why the errors occur',
      C: 'Stop recording errors',
      D: 'Ignore the delays'
    },
    correct_option: 'B'
  },
  {
    topic: 'Digital Safety',
    question_text: 'What is phishing?',
    options: {
      A: 'A method of backing up files',
      B: 'A legitimate software update',
      C: 'A secure payment method',
      D: 'A deceptive attempt to obtain sensitive information'
    },
    correct_option: 'D'
  },

  // 41
  {
    topic: 'Workplace Ethics',
    question_text: 'An employee is offered a personal gift by a vendor in exchange for favourable treatment. What should they do?',
    options: {
      A: 'Accept it secretly',
      B: 'Request a larger gift',
      C: 'Follow company policy and disclose the offer',
      D: 'Change the vendor records'
    },
    correct_option: 'C'
  },
  {
    topic: 'Communication',
    question_text: 'What should a professional email subject line do?',
    options: {
      A: 'Clearly describe the email topic',
      B: 'Contain unrelated jokes',
      C: 'Be left blank every time',
      D: 'Include confidential passwords'
    },
    correct_option: 'A'
  },
  {
    topic: 'Time Management',
    question_text: 'What is a useful purpose of breaking a large assignment into smaller tasks?',
    options: {
      A: 'To avoid accountability',
      B: 'To make tracking progress easier',
      C: 'To increase unnecessary work',
      D: 'To remove deadlines'
    },
    correct_option: 'B'
  },
  {
    topic: 'Teamwork',
    question_text: 'A team member suggests a better way to complete a process. What should you do?',
    options: {
      A: 'Reject it without consideration',
      B: 'Take credit for the idea',
      C: 'Discourage the person',
      D: 'Evaluate the suggestion objectively'
    },
    correct_option: 'D'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer requests an update on an application. What should you do?',
    options: {
      A: 'Provide a verified status through the approved process',
      B: 'Guess the outcome',
      C: 'Promise approval',
      D: 'Share another customer’s status'
    },
    correct_option: 'A'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What is the full form of ATM?',
    options: {
      A: 'Automated Transfer Method',
      B: 'Account Transaction Machine',
      C: 'Automated Teller Machine',
      D: 'Automatic Tax Management'
    },
    correct_option: 'C'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'Why is customer consent important before processing a financial application?',
    options: {
      A: 'It is optional in every case',
      B: 'It confirms the customer agrees to the process',
      C: 'It replaces identity verification',
      D: 'It guarantees approval'
    },
    correct_option: 'B'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'What should an interviewer do if a candidate asks about the job responsibilities?',
    options: {
      A: 'Avoid answering',
      B: 'Give an unrelated answer',
      C: 'Promise an unapproved promotion',
      D: 'Explain the role accurately'
    },
    correct_option: 'D'
  },
  {
    topic: 'Problem Solving',
    question_text: 'A customer complaint reveals a recurring process gap. What should the team do?',
    options: {
      A: 'Investigate the process and implement corrective action',
      B: 'Delete the complaint',
      C: 'Blame the customer',
      D: 'Ignore future complaints'
    },
    correct_option: 'A'
  },
  {
    topic: 'Digital Safety',
    question_text: 'Why should employees lock their computers when leaving their desks?',
    options: {
      A: 'To save typing time',
      B: 'To improve screen brightness',
      C: 'To prevent unauthorised access',
      D: 'To delete work records'
    },
    correct_option: 'C'
  },

  // 51
  {
    topic: 'Workplace Ethics',
    question_text: 'You made a mistake that affected a customer record. What should you do?',
    options: {
      A: 'Delete the audit trail',
      B: 'Report it and follow the correction procedure',
      C: 'Blame the customer',
      D: 'Create a duplicate record'
    },
    correct_option: 'B'
  },
  {
    topic: 'Communication',
    question_text: 'When communicating a delay to a manager, what is most useful?',
    options: {
      A: 'Only saying that the work is late',
      B: 'Giving an excuse without details',
      C: 'Avoiding the conversation',
      D: 'Explaining the reason, impact and revised completion time'
    },
    correct_option: 'D'
  },
  {
    topic: 'Time Management',
    question_text: 'What is the benefit of reviewing your task list at the start of the workday?',
    options: {
      A: 'It helps plan priorities and deadlines',
      B: 'It removes the need to work',
      C: 'It guarantees no interruptions',
      D: 'It replaces team communication'
    },
    correct_option: 'A'
  },
  {
    topic: 'Teamwork',
    question_text: 'What is the best way to handle a disagreement with your reporting manager?',
    options: {
      A: 'Refuse all assigned work',
      B: 'Complain to customers',
      C: 'Discuss the issue respectfully using relevant facts',
      D: 'Spread rumours'
    },
    correct_option: 'C'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer speaks a language you do not understand well. What should you do?',
    options: {
      A: 'Pretend to understand',
      B: 'Use an approved language support option where available',
      C: 'End the interaction without explanation',
      D: 'Ask for the customer’s password'
    },
    correct_option: 'B'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What does EMI stand for?',
    options: {
      A: 'Electronic Money Index',
      B: 'Estimated Monthly Interest',
      C: 'External Money Investment',
      D: 'Equated Monthly Instalment'
    },
    correct_option: 'D'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'A customer asks you to alter their income details to meet product eligibility. What should you do?',
    options: {
      A: 'Refuse and explain that information must be accurate',
      B: 'Change the details',
      C: 'Use another customer’s income',
      D: 'Submit the form without checking'
    },
    correct_option: 'A'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'What is the purpose of a probation period?',
    options: {
      A: 'To avoid defining job responsibilities',
      B: 'To guarantee immediate promotion',
      C: 'To assess role suitability and performance under applicable terms',
      D: 'To remove all employee rights'
    },
    correct_option: 'C'
  },
  {
    topic: 'Problem Solving',
    question_text: 'A task cannot be completed because a required approval is pending. What should you do?',
    options: {
      A: 'Mark it completed anyway',
      B: 'Follow up with the authorised approver and update the status',
      C: 'Create a false approval',
      D: 'Delete the task'
    },
    correct_option: 'B'
  },
  {
    topic: 'Digital Safety',
    question_text: 'What is multi-factor authentication?',
    options: {
      A: 'Using the same password everywhere',
      B: 'Sharing a password with a colleague',
      C: 'Logging in without verification',
      D: 'Using two or more verification factors'
    },
    correct_option: 'D'
  },

  // 61
  {
    topic: 'Workplace Ethics',
    question_text: 'A manager asks you to hide a genuine customer complaint. What should you do?',
    options: {
      A: 'Follow the authorised complaint-handling and escalation policy',
      B: 'Delete the complaint',
      C: 'Alter the customer statement',
      D: 'Ask the customer to withdraw it dishonestly'
    },
    correct_option: 'A'
  },
  {
    topic: 'Communication',
    question_text: 'Which is an example of professional workplace communication?',
    options: {
      A: 'Using insulting language',
      B: 'Sharing unverified allegations',
      C: 'Using respectful, clear and relevant language',
      D: 'Sending repeated messages without context'
    },
    correct_option: 'C'
  },
  {
    topic: 'Time Management',
    question_text: 'What should you do if you consistently cannot finish your assigned workload?',
    options: {
      A: 'Stop reporting progress',
      B: 'Discuss workload and priorities with your manager',
      C: 'Mark unfinished tasks as complete',
      D: 'Ignore quality checks'
    },
    correct_option: 'B'
  },
  {
    topic: 'Teamwork',
    question_text: 'Why is sharing relevant work updates with teammates important?',
    options: {
      A: 'It creates unnecessary competition',
      B: 'It removes individual responsibility',
      C: 'It prevents managers from knowing progress',
      D: 'It helps coordinate work and avoid duplication'
    },
    correct_option: 'D'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer requests information that you are not authorised to disclose. What should you do?',
    options: {
      A: 'Follow privacy rules and direct the request appropriately',
      B: 'Share it informally',
      C: 'Send the information to a personal email',
      D: 'Ask another customer'
    },
    correct_option: 'A'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What is a fixed deposit generally used for?',
    options: {
      A: 'Making unlimited cash withdrawals',
      B: 'Avoiding all financial risk',
      C: 'Depositing money for a specified period at agreed terms',
      D: 'Replacing identity documents'
    },
    correct_option: 'C'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'What should you do if a customer misunderstands a product feature?',
    options: {
      A: 'Allow the misunderstanding',
      B: 'Clarify the feature before proceeding',
      C: 'Use the confusion to close the sale',
      D: 'Avoid answering questions'
    },
    correct_option: 'B'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'Which information is most relevant when evaluating a candidate for a role?',
    options: {
      A: 'Unrelated personal preferences',
      B: 'Family background',
      C: 'Social media popularity alone',
      D: 'Relevant qualifications, skills and experience'
    },
    correct_option: 'D'
  },
  {
    topic: 'Problem Solving',
    question_text: 'A new system process is producing unexpected results. What should you do first?',
    options: {
      A: 'Verify the inputs and document the issue',
      B: 'Delete all system records',
      C: 'Assume the system is always wrong',
      D: 'Continue without checking'
    },
    correct_option: 'A'
  },
  {
    topic: 'Digital Safety',
    question_text: 'Why should company files not be uploaded to unapproved personal cloud storage?',
    options: {
      A: 'It increases screen resolution',
      B: 'It improves keyboard speed',
      C: 'It may expose confidential information',
      D: 'It automatically verifies documents'
    },
    correct_option: 'C'
  },

  // 71
  {
    topic: 'Workplace Ethics',
    question_text: 'You are asked to approve work you have not checked. What is the right response?',
    options: {
      A: 'Approve it immediately',
      B: 'Verify the work before approving',
      C: 'Ask someone to use your credentials',
      D: 'Ignore the approval request'
    },
    correct_option: 'B'
  },
  {
    topic: 'Communication',
    question_text: 'What should you do after receiving an important work instruction?',
    options: {
      A: 'Assume all details',
      B: 'Forward it without reading',
      C: 'Ignore the deadline',
      D: 'Confirm your understanding and expected outcome'
    },
    correct_option: 'D'
  },
  {
    topic: 'Time Management',
    question_text: 'What is the purpose of setting realistic deadlines?',
    options: {
      A: 'To support planning and timely completion',
      B: 'To avoid measuring progress',
      C: 'To create unnecessary pressure',
      D: 'To eliminate accountability'
    },
    correct_option: 'A'
  },
  {
    topic: 'Teamwork',
    question_text: 'A new employee joins your team. How can you help them settle in?',
    options: {
      A: 'Withhold important information',
      B: 'Give them all tasks without guidance',
      C: 'Explain team processes and offer reasonable support',
      D: 'Discourage them from asking questions'
    },
    correct_option: 'C'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer claims that incorrect information was previously provided. What should you do?',
    options: {
      A: 'Argue without checking',
      B: 'Review the available records and address the concern',
      C: 'Delete the interaction history',
      D: 'Blame another department'
    },
    correct_option: 'B'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What is the purpose of a debit card?',
    options: {
      A: 'To guarantee a loan',
      B: 'To increase a credit score automatically',
      C: 'To open an account without verification',
      D: 'To access funds in a linked bank account'
    },
    correct_option: 'D'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'What should be done when a customer declines a product?',
    options: {
      A: 'Respect the decision and avoid undue pressure',
      B: 'Continue calling repeatedly against policy',
      C: 'Submit an application without consent',
      D: 'Threaten to withdraw other services'
    },
    correct_option: 'A'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'Why should interview feedback be recorded consistently?',
    options: {
      A: 'To favour familiar candidates',
      B: 'To avoid comparing candidates',
      C: 'To support fair and evidence-based decisions',
      D: 'To replace the interview'
    },
    correct_option: 'C'
  },
  {
    topic: 'Problem Solving',
    question_text: 'A customer application is rejected due to a missing document. What is the best next step?',
    options: {
      A: 'Change the rejection reason',
      B: 'Explain the missing requirement and the permitted next steps',
      C: 'Submit false documents',
      D: 'Promise automatic approval'
    },
    correct_option: 'B'
  },
  {
    topic: 'Digital Safety',
    question_text: 'What should you do if you suspect your work account has been compromised?',
    options: {
      A: 'Ignore the warning',
      B: 'Share your password for help',
      C: 'Delete the security alert',
      D: 'Report it immediately and follow security instructions'
    },
    correct_option: 'D'
  },

  // 81
  {
    topic: 'Workplace Ethics',
    question_text: 'Why should company resources be used responsibly?',
    options: {
      A: 'To protect organisational assets and maintain accountability',
      B: 'To avoid all supervision',
      C: 'To allow personal use without limits',
      D: 'To replace company policies'
    },
    correct_option: 'A'
  },
  {
    topic: 'Communication',
    question_text: 'What is the best way to communicate a complex process to a new employee?',
    options: {
      A: 'Use unexplained technical terms',
      B: 'Provide no examples',
      C: 'Explain it in clear steps and check understanding',
      D: 'Ask them to guess'
    },
    correct_option: 'C'
  },
  {
    topic: 'Time Management',
    question_text: 'What should you do when a task depends on input from another department?',
    options: {
      A: 'Wait indefinitely',
      B: 'Coordinate early and follow up on the dependency',
      C: 'Mark it complete',
      D: 'Ignore the dependency'
    },
    correct_option: 'B'
  },
  {
    topic: 'Teamwork',
    question_text: 'What is a constructive response when a teammate gives feedback on your work?',
    options: {
      A: 'Reject all feedback',
      B: 'Respond with personal criticism',
      C: 'Avoid the teammate',
      D: 'Consider the feedback and make appropriate improvements'
    },
    correct_option: 'D'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer asks you to bypass a required verification step. What should you do?',
    options: {
      A: 'Follow the required verification procedure',
      B: 'Skip verification to save time',
      C: 'Use another person’s identity',
      D: 'Approve the request without checks'
    },
    correct_option: 'A'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What does a credit score generally indicate?',
    options: {
      A: 'The amount of cash in a bank branch',
      B: 'The number of accounts a person has',
      C: 'An indication of credit history and creditworthiness',
      D: 'A guaranteed loan approval'
    },
    correct_option: 'C'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'A product has conditions that may not suit a customer. What should you do?',
    options: {
      A: 'Hide the conditions',
      B: 'Explain the conditions and suitability honestly',
      C: 'Pressure the customer to sign',
      D: 'Change the product terms'
    },
    correct_option: 'B'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'What is an important part of onboarding a new employee?',
    options: {
      A: 'Keeping policies undisclosed',
      B: 'Skipping role orientation',
      C: 'Avoiding documentation',
      D: 'Explaining responsibilities, policies and work processes'
    },
    correct_option: 'D'
  },
  {
    topic: 'Problem Solving',
    question_text: 'A process improvement has been introduced. How should its success be evaluated?',
    options: {
      A: 'Compare relevant performance measures before and after implementation',
      B: 'Rely only on assumptions',
      C: 'Ignore employee feedback',
      D: 'Stop collecting data'
    },
    correct_option: 'A'
  },
  {
    topic: 'Digital Safety',
    question_text: 'What is the safest way to share a confidential work document?',
    options: {
      A: 'Post it publicly',
      B: 'Send it to an unknown address',
      C: 'Use an approved secure sharing method with authorised access',
      D: 'Upload it to a public link'
    },
    correct_option: 'C'
  },

  // 91
  {
    topic: 'Workplace Ethics',
    question_text: 'You discover that a work report contains deliberately misleading figures. What should you do?',
    options: {
      A: 'Approve it to avoid conflict',
      B: 'Raise the concern through the appropriate reporting channel',
      C: 'Copy the figures into another report',
      D: 'Share it outside the organisation'
    },
    correct_option: 'B'
  },
  {
    topic: 'Communication',
    question_text: 'Which response is most appropriate when a manager asks for a progress update?',
    options: {
      A: 'Say everything is complete when it is not',
      B: 'Avoid replying',
      C: 'Give an unrelated explanation',
      D: 'Provide the current status, completed work and pending items'
    },
    correct_option: 'D'
  },
  {
    topic: 'Time Management',
    question_text: 'What should you do after completing a high-priority task?',
    options: {
      A: 'Review the remaining priorities and proceed accordingly',
      B: 'Stop checking your workload',
      C: 'Delete your task list',
      D: 'Wait without informing anyone'
    },
    correct_option: 'A'
  },
  {
    topic: 'Teamwork',
    question_text: 'Why is accountability important in a team?',
    options: {
      A: 'It makes collaboration unnecessary',
      B: 'It removes shared goals',
      C: 'It ensures people take responsibility for their commitments',
      D: 'It discourages communication'
    },
    correct_option: 'C'
  },
  {
    topic: 'Customer Handling',
    question_text: 'A customer asks for a service that your organisation does not provide. What should you do?',
    options: {
      A: 'Pretend the service is available',
      B: 'Explain the limitation honestly and suggest an appropriate alternative if available',
      C: 'Collect payment anyway',
      D: 'Make an unsupported promise'
    },
    correct_option: 'B'
  },
  {
    topic: 'Banking Awareness',
    question_text: 'What is the main purpose of a savings bank account?',
    options: {
      A: 'To guarantee investment profits',
      B: 'To provide unlimited credit',
      C: 'To replace all financial records',
      D: 'To deposit money and carry out permitted banking transactions'
    },
    correct_option: 'D'
  },
  {
    topic: 'Sales Ethics',
    question_text: 'What should an employee do before submitting a customer application?',
    options: {
      A: 'Check that information is accurate and the customer has consented',
      B: 'Fill missing details with guesses',
      C: 'Use another person’s contact details',
      D: 'Skip required disclosures'
    },
    correct_option: 'A'
  },
  {
    topic: 'HR and Recruitment',
    question_text: 'A candidate requests an update after an interview. What is the appropriate response?',
    options: {
      A: 'Share another candidate’s feedback',
      B: 'Promise selection without approval',
      C: 'Provide an appropriate update based on the recruitment process',
      D: 'Ignore every follow-up'
    },
    correct_option: 'C'
  },
  {
    topic: 'Problem Solving',
    question_text: 'You are unsure whether a proposed solution complies with company policy. What should you do?',
    options: {
      A: 'Proceed without checking',
      B: 'Verify the policy or consult the authorised person',
      C: 'Ask a customer to approve it',
      D: 'Ignore the policy'
    },
    correct_option: 'B'
  },
  {
    topic: 'Digital Safety',
    question_text: 'Why should employees install software updates approved by the organisation?',
    options: {
      A: 'To remove all work requirements',
      B: 'To share passwords more easily',
      C: 'To disable security controls',
      D: 'To receive security fixes and supported improvements'
    },
    correct_option: 'D'
  }
];

module.exports = candidateHrQuestions;