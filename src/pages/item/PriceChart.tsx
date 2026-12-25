import { LineGraph, Readout, useScrub } from '@/components/Chart';
import { formatPriceInput, rm } from '@/lib/format';

/** Price over time for one item (Item detail). Slide across to read each time you bought it. */
export function PriceChart({ data }: { data: { date: string; price: number }[] }) {
  const scrub = useScrub(data.length);
  const at = data[scrub.at ?? data.length - 1];
  if (!at) return null;
  return (
    <>
      <Readout figure={rm(at.price)} note={scrub.at == null ? `last paid, ${at.date}` : at.date} />
      <LineGraph label="Price paid" points={data.map((d) => ({ label: d.date, value: d.price, spoken: `${d.date}: ${rm(d.price)}` }))} scrub={scrub} tickText={(v) => formatPriceInput(v)} height={112} />
    </>
  );
}
