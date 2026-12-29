import { useState } from 'react';
import { CheckCircle2, CreditCard, Landmark, Lock, QrCode, ShieldCheck } from 'lucide-react';
import { Button, Input, Modal, Select } from '../ui';

export function RazorpayCheckoutModal({
  open,
  onClose,
  amount = 0,
  pharmacyName = 'MediFind Pharmacy',
  customerPhone = '',
  initialMethod = 'upi',
  onSuccess,
}) {
  const [tab, setTab] = useState(
    ['upi', 'card', 'net_banking'].includes(initialMethod) ? initialMethod : 'upi'
  );
  const [upiId, setUpiId] = useState('');
  const [cardNo, setCardNo] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [bank, setBank] = useState('SBI');
  const [step, setStep] = useState('form'); // 'form' | 'processing' | 'success'
  const [paymentId, setPaymentId] = useState('');

  const handlePay = (e) => {
    e.preventDefault();
    setStep('processing');
    const generatedId = `pay_RZP${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    setTimeout(() => {
      setPaymentId(generatedId);
      setStep('success');
      setTimeout(() => {
        onSuccess?.({ paymentMethod: tab, paymentId: generatedId });
        setStep('form');
      }, 900);
    }, 1100);
  };

  return (
    <Modal
      open={open}
      onClose={step === 'processing' ? undefined : onClose}
      title="Razorpay Checkout • MediFind"
      description={`${pharmacyName} • Delivery Fee: Rs. 0.00 (Free)`}
    >
      {step === 'processing' ? (
        <div style={{ padding: '28px 12px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' }}>
          <ShieldCheck size={36} style={{ color: 'var(--mf-primary)' }} />
          <div style={{ fontWeight: 700, fontSize: 'var(--mf-text-base)' }}>
            Verifying Payment...
          </div>
          <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
            Please approve the request in your UPI app or wait a moment.
          </div>
        </div>
      ) : step === 'success' ? (
        <div style={{ padding: '28px 12px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' }}>
          <CheckCircle2 size={40} style={{ color: 'var(--mf-primary)' }} />
          <div style={{ fontWeight: 700, fontSize: 'var(--mf-text-base)' }}>
            Payment Successful ✓
          </div>
          <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
            Transaction ID: <strong>{paymentId}</strong>
          </div>
        </div>
      ) : (
        <form onSubmit={handlePay} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              padding: '12px',
              borderRadius: 'var(--mf-radius-md)',
              background: 'linear-gradient(135deg, #072654 0%, #0f4c81 100%)',
              color: '#ffffff',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontSize: '11px', opacity: 0.85 }}>PAYABLE AMOUNT</div>
              <div style={{ fontSize: 'var(--mf-text-xl)', fontWeight: 700 }}>
                Rs. {Number(amount || 0).toFixed(2)}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '11px', opacity: 0.9 }}>
              <div>Razorpay Trusted</div>
              <div>{customerPhone || 'Verified Customer'}</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
            <Button
              type="button"
              size="sm"
              variant={tab === 'upi' ? 'primary' : 'secondary'}
              leftIcon={<QrCode size={14} />}
              onClick={() => setTab('upi')}
            >
              UPI / QR
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tab === 'card' ? 'primary' : 'secondary'}
              leftIcon={<CreditCard size={14} />}
              onClick={() => setTab('card')}
            >
              Card
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tab === 'net_banking' ? 'primary' : 'secondary'}
              leftIcon={<Landmark size={14} />}
              onClick={() => setTab('net_banking')}
            >
              NetBanking
            </Button>
          </div>

          {tab === 'upi' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div
                style={{
                  padding: '12px',
                  borderRadius: 'var(--mf-radius-md)',
                  border: '1px solid var(--mf-border)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  backgroundColor: 'var(--mf-surface-subtle)',
                }}
              >
                <div
                  style={{
                    width: '68px',
                    height: '68px',
                    borderRadius: '8px',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <QrCode size={48} />
                </div>
                <div style={{ fontSize: 'var(--mf-text-xs)' }}>
                  <div style={{ fontWeight: 700 }}>Scan &amp; Pay with any UPI App</div>
                  <div style={{ color: 'var(--mf-text-muted)', marginTop: '2px' }}>
                    GPay • PhonePe • Paytm • BHIM
                  </div>
                </div>
              </div>
              <Input
                label="Or enter UPI ID / VPA"
                placeholder="yourname@okicici"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                required
              />
            </div>
          )}

          {tab === 'card' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <Input
                label="Card Number"
                placeholder="4242 4242 4242 4242"
                value={cardNo}
                onChange={(e) => setCardNo(e.target.value)}
                required
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <Input
                  label="Expiry (MM/YY)"
                  placeholder="12/28"
                  value={cardExpiry}
                  onChange={(e) => setCardExpiry(e.target.value)}
                  required
                />
                <Input
                  label="CVV"
                  type="password"
                  placeholder="123"
                  value={cardCvv}
                  onChange={(e) => setCardCvv(e.target.value)}
                  required
                />
              </div>
            </div>
          )}

          {tab === 'net_banking' && (
            <Select
              label="Select Your Bank"
              value={bank}
              onChange={(e) => setBank(e.target.value)}
              options={[
                { value: 'SBI', label: 'State Bank of India (SBI)' },
                { value: 'HDFC', label: 'HDFC Bank' },
                { value: 'ICICI', label: 'ICICI Bank' },
                { value: 'Axis', label: 'Axis Bank' },
                { value: 'Kotak', label: 'Kotak Mahindra Bank' },
              ]}
            />
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
            <span style={{ fontSize: '11px', color: 'var(--mf-text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Lock size={12} /> Secured by Razorpay
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                Pay Rs. {Number(amount || 0).toFixed(2)}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
