import { useState, useEffect } from 'react';
import { preloadMsg91SDK, initMsg91Widget, onSdkChange, offSdkChange, isSdkReady } from '../app/msg91Init';

/**
 * Shared React hook for MSG91 OTP integration.
 *
 * Lazily loads the MSG91 SDK script (and its hCaptcha dependency) only when
 * an OTP flow (Login, Register, Apply, Interview) actually mounts.
 *
 * @returns {{ sdkReady: boolean }}
 */
export function useMsg91OTP() {
  const [sdkReady, setSdkReady] = useState(isSdkReady());

  // Lazily load SDK script and initialise widget once on demand
  useEffect(() => {
    preloadMsg91SDK();
    initMsg91Widget();
  }, []);

  // Subscribe to SDK readiness state
  useEffect(() => {
    const handler = ({ sdkReady: ready }) => {
      setSdkReady(ready);
    };
    onSdkChange(handler);
    return () => offSdkChange(handler);
  }, []);

  return { sdkReady };
}
