import React, { useRef, useState } from 'react';
import apiClient from '../services/api';
import { OtpVerify } from './OtpVerify';

interface AadhaarVerifyProps {
  /** Pass it as `key` too, so editing it starts again. */
  aadhaar: string;
  /** Email and its proof, for someone who is still registering. */
  identity?: { email?: string; email_proof?: string };
  /** Where the OTP is checked. The partner KYC page also saves the number. */
  verifyUrl?: string;
  onDone?: () => void;
  onFailed?: (message: string) => void;
}

const LONG = { timeout: 60000 };
const fail = (err: any) => { throw new Error(err?.response?.data?.message || err?.message || 'Please try again.'); };

/** Aadhaar OTP, shown under the field that takes the number. */
export const AadhaarVerify: React.FC<AadhaarVerifyProps> = ({ aadhaar, identity, verifyUrl = '/verification/aadhaar/verify', onDone, onFailed }) => {
  const [verified, setVerified] = useState(false);
  const refId = useRef('');
  const done = () => { setVerified(true); onDone?.(); };
  const check = (otp?: string) => apiClient.post(verifyUrl, { aadhaar, ref_id: refId.current, otp, ...identity }, LONG);
  if (!/^[2-9]\d{11}$/.test(aadhaar)) return null;
  return (
    <OtpVerify
      target={aadhaar}
      valid
      verified={verified}
      hint="Enter the OTP sent to the mobile number linked with this Aadhaar."
      send={async () => {
        const res = await apiClient.post('/verification/aadhaar/otp', { aadhaar, ...identity }, LONG).catch(fail);
        if (res?.data?.data?.verified) {
          // Verified earlier: no OTP is needed, but the KYC page still has to save the number
          if (onDone) await check().catch(fail);
          done();
        }
        refId.current = res?.data?.data?.ref_id || '';
      }}
      verify={(_target, otp) => check(otp).catch((err) => {
        if (err?.response?.status === 422) onFailed?.(err.response.data?.message || 'Aadhaar verification failed.');
        return fail(err);
      })}
      onVerified={done}
    />
  );
};
