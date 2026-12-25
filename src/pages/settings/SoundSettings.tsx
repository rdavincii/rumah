import { Card, Segmented, Switch } from '@/components/ui';
import { play, setSfxPrefs, useSfxPrefs, type SfxVolume } from '@/lib/sfx';

/** Sounds on or off, and how loud. Changing the volume plays a sample. */
export function SoundSettings() {
  const { on, vol } = useSfxPrefs();
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block">Soft taps</span>
          <span className="block text-[13px] text-ink-3">Tabs, typing, scans, water, habits and saving. Silent mode on the phone mutes them.</span>
        </span>
        <Switch
          aria-label="Sounds"
          checked={on}
          onChange={(v) => {
            setSfxPrefs({ on: v });
            if (v) play('save');
          }}
        />
      </div>
      {on && (
        <div className="mt-4">
          <Segmented<SfxVolume>
            aria-label="How loud"
            value={vol}
            onChange={(v) => {
              setSfxPrefs({ vol: v });
              play('tick');
            }}
            options={[
              { value: 'low', label: 'Quiet' },
              { value: 'medium', label: 'Normal' },
              { value: 'high', label: 'Loud' },
            ]}
          />
        </div>
      )}
    </Card>
  );
}
