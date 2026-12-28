import { useEffect, useState } from 'react';
import { FaCog, FaEnvelopeOpenText, FaFileAlt, FaPaperPlane, FaUserCheck, FaWhatsapp } from 'react-icons/fa';
import api from '../../../services/api';
import SendWhatsAppModal from '../../../components/whatsapp/SendWhatsAppModal';
import ConsentsPanel from './ConsentsPanel';
import MessagesPanel from './MessagesPanel';
import SettingsPanel from './SettingsPanel';
import TemplatesPanel from './TemplatesPanel';
import { Notice } from './WhatsAppParts';
import { errorText, useUi } from './whatsappUi';

const TABS = [
  ['messages', 'Messages', FaEnvelopeOpenText], ['templates', 'Templates', FaFileAlt], ['consents', 'Consents', FaUserCheck], ['settings', 'Settings', FaCog]
];

export default function SuperAdminWhatsApp() {
  const { C, card, row, button } = useUi();
  const [tab, setTab] = useState('messages');
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [sending, setSending] = useState(null); // details for the send form while it is open

  useEffect(() => {
    let current = true;
    api.get('/whatsapp/dashboard')
      .then(res => { if (current) { setMetrics(res.data.data); setError(''); } })
      .catch(err => { if (current) setError(errorText(err, 'Could not load the message figures.')); });
    return () => { current = false; };
  }, [refresh]);

  const reload = () => setRefresh(count => count + 1);
  const sendAgain = (message) => setSending({
    recipientMobile: message.recipient_mobile || '', recipientName: message.recipient_name || '', applicationId: message.application_number || message.application_id || null,
    leadId: message.lead_id || null, customerId: message.customer_id || null, documentName: message.document_name || '', documentUrl: message.document_url || '',
    initialVariables: message.template_variables || {}
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0, color: C.text }}>
      <div style={{ ...card, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '10px 14px' }}>
        <div style={row}>
          <FaWhatsapp size={22} color="#25D366" />
          <h1 style={{ margin: '0 8px 0 0', fontSize: '18px', fontWeight: 800 }}>WhatsApp</h1>
          <div role="tablist" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
            {TABS.map(([id, label, Icon]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                style={{ ...button(false), border: 'none', background: tab === id ? C.accentLight : 'transparent', color: tab === id ? C.primary : C.textLight }}>
                <Icon size={12} /> {label}
              </button>
            ))}
          </div>
        </div>
        <button type="button" onClick={() => setSending({})} style={button(true)}><FaPaperPlane size={12} /> Send Message</button>
      </div>

      {error && <Notice notice={{ error: true, text: error }} />}
      {tab === 'messages' && <MessagesPanel metrics={metrics} refresh={refresh} onRefresh={reload} onSend={sendAgain} />}
      {tab === 'templates' && <TemplatesPanel />}
      {tab === 'consents' && <ConsentsPanel />}
      {tab === 'settings' && <SettingsPanel metrics={metrics} onChanged={reload} />}

      <SendWhatsAppModal isOpen={Boolean(sending)} {...(sending || {})} onClose={() => setSending(null)} onSuccess={reload} />
    </div>
  );
}
