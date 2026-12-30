import { useState } from 'react';
import { Plus, TrendingUp } from 'lucide-react';
import PromotionFormModal from './PromotionFormModal';
import { Button, Dialog, Note } from './PromotionParts';

/** Opens the promotion form. mode: 'self' for the own promotion, 'request' for Senior Manager, HR and Senior HR. onDone: after a request was sent. */
export default function PromotionRequestButton({ mode, label = mode === 'self' ? 'Request Promotion' : 'Promotion Request', plus = false, kind = 'plain', onDone, style }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState('');
  const Icon = plus ? Plus : TrendingUp;
  return (
    <>
      <Button kind={kind} style={style} data-promotion-button={mode} onClick={() => setOpen(true)}><Icon size={16} aria-hidden="true" /> {label}</Button>
      {open && <PromotionFormModal mode={mode} onClose={() => setOpen(false)} onSaved={(message) => { setOpen(false); setSaved(message); onDone?.(); }} />}
      {saved && (
        <Dialog title="Request sent" width={440} onClose={() => setSaved('')}>
          <Note tone="good" role="status">{saved}</Note>
          <Button kind="primary" onClick={() => setSaved('')}>OK</Button>
        </Dialog>
      )}
    </>
  );
}
