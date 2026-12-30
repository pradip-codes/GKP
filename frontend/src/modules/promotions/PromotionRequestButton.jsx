import { useState } from 'react';
import { TrendingUp } from 'lucide-react';
import PromotionFormModal from './PromotionFormModal';
import { Button, Dialog, Note } from './PromotionParts';

/** Opens the promotion form. mode: 'self' for the own profile, 'request' for Senior Manager, HR and Senior HR. */
export default function PromotionRequestButton({ mode, style }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState('');
  return (
    <>
      <Button style={style} data-promotion-button={mode} onClick={() => setOpen(true)}><TrendingUp size={16} aria-hidden="true" /> {mode === 'self' ? 'Request Promotion' : 'Promotion Request'}</Button>
      {open && <PromotionFormModal mode={mode} onClose={() => setOpen(false)} onSaved={(message) => { setOpen(false); setSaved(message); }} />}
      {saved && (
        <Dialog title="Request sent" width={440} onClose={() => setSaved('')}>
          <Note tone="good" role="status">{saved}</Note>
          <Button kind="primary" onClick={() => setSaved('')}>OK</Button>
        </Dialog>
      )}
    </>
  );
}
