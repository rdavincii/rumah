// Arrange sheet for the Money page: section order / visibility plus category order.
import { ArrangeSheet } from '@/components/Arrange';
import { SORT_ITEM, SortRow, SortableList } from '@/components/Sortable';
import { Card } from '@/components/ui';
import { useExpenseCategories } from '@/lib/categoryOrder';
import { toggleHidden, type SectionLayout } from '@/lib/order';

export const MONEY_SECTIONS = ['chart', 'breakdown', 'budgets', 'summary', 'bills', 'week', 'allspends', 'compare', 'payment', 'biggest', 'topitems', 'wasted', 'receipts', 'statements'] as const;
export type MoneySection = (typeof MONEY_SECTIONS)[number];

const LABELS: Record<MoneySection, string> = {
  summary: 'Income, spent and net',
  week: 'This week',
  chart: 'Months',
  budgets: 'Budgets',
  bills: 'Bills',
  compare: 'Compared with last month',
  breakdown: 'By category or shop',
  payment: 'By payment method',
  biggest: 'Biggest spends',
  topitems: 'Top items',
  allspends: 'All spends',
  wasted: 'Wasted',
  receipts: 'Receipts',
  statements: 'Bank statements',
};

export function MoneyArrangeSheet({
  layout,
  saveLayout,
  onClose,
}: {
  layout: SectionLayout<MoneySection>;
  saveLayout: (change: (l: SectionLayout<MoneySection>) => SectionLayout<MoneySection>) => void;
  onClose: () => void;
}) {
  const cats = useExpenseCategories();
  return (
    <ArrangeSheet
      title="Arrange Money"
      entries={MONEY_SECTIONS.map((k) => ({ key: k, label: LABELS[k] }))}
      order={layout.order}
      hidden={layout.hidden}
      onReorder={(ids) => saveLayout((l) => ({ ...l, order: ids as MoneySection[] }))}
      onToggle={(k) => saveLayout((l) => toggleHidden(l, k as MoneySection))}
      onReset={() => {
        saveLayout(() => ({ order: [...MONEY_SECTIONS], hidden: [] }));
        cats.reset();
      }}
      onClose={onClose}
    >
      <h3 className="mb-1 mt-5 text-sm font-semibold text-ink-2">Categories</h3>
      <p className="mb-2 text-xs text-ink-3">The order categories appear in when you add a spend, a bill or a budget.</p>
      <Card className="bg-muted/40">
        <SortableList
          className="divide-y divide-line"
          itemClassName={SORT_ITEM}
          items={cats.list}
          getId={(c) => c}
          getLabel={(c) => c}
          onReorder={(ids) => cats.save(ids)}
          renderItem={(c, { handle }) => <SortRow title={c} handle={handle} />}
        />
      </Card>
    </ArrangeSheet>
  );
}
