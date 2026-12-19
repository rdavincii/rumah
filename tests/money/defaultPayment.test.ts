import { describe, expect, it } from 'vitest';
import { defaultPaymentLabel, normalizePrefs, removeName, renameName, setDefaultPayment } from '@/lib/moneyForm';

describe('default payment', () => {
  it('is read safely from the Sheet', () => {
    expect(normalizePrefs({ defaultPayment: ' QR ', defaultAccount: 3 })).toMatchObject({ defaultPayment: 'QR', defaultAccount: '' });
    expect(normalizePrefs(null).defaultPayment).toBe('');
  });
  it('sets and labels the default', () => {
    const p = setDefaultPayment({}, 'QR', 'Maybank');
    expect(p).toMatchObject({ defaultPayment: 'QR', defaultAccount: 'Maybank' });
    expect(defaultPaymentLabel(p)).toBe('QR · Maybank');
    expect(defaultPaymentLabel(setDefaultPayment(p, '', 'Maybank'))).toBe('Maybank');
    expect(defaultPaymentLabel({})).toBe('');
  });
  it('follows a renamed chip and clears with a removed one', () => {
    const p = setDefaultPayment({ payments: ['GrabPay'], accounts: ['Maybank'] }, 'GrabPay', 'Maybank');
    expect(renameName(p, 'payments', 'GrabPay', 'Grab').defaultPayment).toBe('Grab');
    expect(removeName(p, 'accounts', 'maybank').defaultAccount).toBe('');
    expect(removeName(p, 'payments', 'Other').defaultPayment).toBe('GrabPay');
  });
});
