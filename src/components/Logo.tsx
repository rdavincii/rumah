/** The wax seal. Always next to the name "Rumah", so it needs no words of its own. */
export function Logo({ size }: { size: number }) {
  return <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width={size} height={size} className="shrink-0" draggable={false} />;
}
