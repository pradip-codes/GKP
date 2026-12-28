import React, { useRef, useState } from 'react';
import apiClient from '../services/api';
import { OtpVerify } from './OtpVerify';

interface AadhaarVerifyProps {
  /** Pass it as `key` too, so editing it starts again. */
  aadhaar: string;
  /** Email and its proof, for someone who is still registering. */
  identity?: { email?: string; email_proof?: string };
}

const LONG = { timeout: 60000 };
const fail = (err: any) => { throw new Error(err?.response?.data?.message || err?.message || 'Please try again.'); };

/** Aadhaar OTP, shown under the field that takes the number. */
export const AadhaarVerify: React.FC<AadhaarVerifyProps> = ({ aadhaar, identity }) => {
  const [verified, setVerified] = useState(false);
  const refId = useRef('');
  if (!/^[2-9]\d{11}$/.test(aadhaar)) return null;
  return (
    <OtpVerify
      target={aadhaar}
      valid
      verified={verified}
      hint="Enter the OTP sent to the mobile number linked with this Aadhaar."
      send={async () => {
        const res = await apiClient.post('/verification/aadhaar/otp', { aadhaar, ...identity }, LONG).catch(fail);
        if (res?.data?.data?.verified) setVerified(true);
        refId.current = res?.data?.data?.ref_id || '';
      }}
      verify={(_target, otp) => apiClient.post('/verification/aadhaar/verify', { aadhaar, ref_id: refId.current, otp, ...identity }, LONG).catch(fail)}
      onVerified={() => setVerified(true)}
    />
  );
};
