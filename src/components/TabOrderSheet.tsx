import { applyOrder, useListOrder } from '@/lib/order';
import { ArrangeSheet } from './Arrange';
import { TAB_ICON } from './tabs';

/** `home` is Kitchen: the key keeps its old name so orders people saved before still work. */
export const TAB_KEYS = ['today', 'home', 'me', 'money'] as const;
export type TabKey = (typeof TAB_KEYS)[number];

const ENTRIES = [
  { key: 'today', label: 'Today', icon: <TAB_ICON.today size={20} /> },
  { key: 'home', label: 'Kitchen', icon: <TAB_ICON.home size={20} /> },
  { key: 'me', label: 'Me', icon: <TAB_ICON.me size={20} /> },
  { key: 'money', label: 'Money', icon: <TAB_ICON.money size={20} /> },
];

/** The tab order for this device (left to right on a phone, top to bottom on a laptop). */
export function useTabOrder() {
  const { order, save, reset } = useListOrder('tabs');
  const keys = applyOrder(TAB_KEYS, order, (k) => k);
  return { keys, save, reset };
}

/** "Arrange tabs": drag the tabs into the order you like. Opened by long-pressing a tab, or from Settings. */
export function TabOrderSheet({ onClose }: { onClose: () => void }) {
  const { keys, save, reset } = useTabOrder();
  return (
    <ArrangeSheet
      title="Arrange tabs"
      hint="Drag the handles to change the order. Top is leftmost. The Add button always stays in the middle."
      entries={ENTRIES}
      order={keys}
      onReorder={(ids) => save(ids)}
      onReset={reset}
      onClose={onClose}
    />
  );
}
