import { Home, Sun, User, UtensilsCrossed, Wallet } from 'lucide-react';
import { applyOrder, useListOrder } from '@/lib/order';
import { ArrangeSheet } from './Arrange';

export const TAB_KEYS = ['today', 'home', 'food', 'me', 'money'] as const;
export type TabKey = (typeof TAB_KEYS)[number];

const ENTRIES = [
  { key: 'today', label: 'Today', icon: <Sun size={20} /> },
  { key: 'home', label: 'Home', icon: <Home size={20} /> },
  { key: 'food', label: 'Food', icon: <UtensilsCrossed size={20} /> },
  { key: 'me', label: 'Me', icon: <User size={20} /> },
  { key: 'money', label: 'Money', icon: <Wallet size={20} /> },
];

/** The bottom tab bar order for this device (left to right). */
export function useTabOrder() {
  const { order, save, reset } = useListOrder('tabs');
  const keys = applyOrder(TAB_KEYS, order, (k) => k);
  return { keys, save, reset };
}

/** "Arrange tabs": drag the bottom tabs into the order you like. Opened by long-pressing a tab, or from Settings. */
export function TabOrderSheet({ onClose }: { onClose: () => void }) {
  const { keys, save, reset } = useTabOrder();
  return (
    <ArrangeSheet
      title="Arrange tabs"
      hint="Drag the handles to change the order of the tabs at the bottom. Top is leftmost."
      entries={ENTRIES}
      order={keys}
      onReorder={(ids) => save(ids)}
      onReset={reset}
      onClose={onClose}
    />
  );
}
