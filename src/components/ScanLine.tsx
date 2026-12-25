/** A row of gold dots going up and down over the camera picture. Stands still when the phone asks for less motion. */
export function ScanLine() {
  return (
    <div className="scan-line absolute inset-0" aria-hidden="true">
      <svg className="absolute inset-x-2 bottom-0 h-1 w-[calc(100%-1rem)] overflow-visible text-cam">
        <line x1="0" y1="2" x2="100%" y2="2" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeDasharray="0 8" />
      </svg>
    </div>
  );
}
