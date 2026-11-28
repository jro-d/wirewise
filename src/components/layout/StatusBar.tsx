import React from 'react';
import { Activity, FileText, TrendingUp, Volume2, VolumeX, Wrench, Zap } from 'lucide-react';
import { CodeStandard } from '../../types/electrical';
import { useCadStatus } from '../../utils/cadStatusStore';
import { useKeybinds } from '../../utils/shortcuts';
import { toggleSound } from '../../utils/soundFx';
import { useSoundMuted } from '../../utils/soundSettings';

export type SnapSize = 10 | 5 | 0;

interface StatusBarProps {
  /** Phone: only the grid summary and the sound switch */
  compact?: boolean;
  standard: CodeStandard;
  gridVoltage: number;
  gridFrequency: number;
  isSimulating: boolean;
  snapSize: SnapSize;
  onSnapChange: (snap: SnapSize) => void;
  totalWatts: number;
  totalAmps: number;
  /** Troubleshooting mode toggle (hidden faults, symptoms only) */
  troubleshootMode?: boolean;
  onToggleTroubleshoot?: () => void;
  /** Timing diagram recorder dock */
  recorderOpen?: boolean;
  onToggleRecorder?: () => void;
  /** Time-current coordination curves dock */
  curvesOpen?: boolean;
  onToggleCurves?: () => void;
  /** Reports: load schedule, bill of materials and the other planning documents */
  onOpenReports?: () => void;
  /** Short-circuit check: fault levels overlay */
  faultLevelsOn?: boolean;
  onToggleFaultLevels?: () => void;
  /** Open keyboard shortcuts editor */
  onOpenKeybinds?: () => void;
}

const SNAP_CYCLE: SnapSize[] = [10, 5, 0];

/**
 * Slim CAD status bar: live cursor world coordinates, zoom, snap, active mode, and grid summary.
 * Cursor/zoom/mode values come from a tiny external store so mouse moves never re-render <App/>.
 */
export const StatusBar: React.FC<StatusBarProps> = ({
  compact = false,
  standard,
  gridVoltage,
  gridFrequency,
  isSimulating,
  snapSize,
  onSnapChange,
  totalWatts,
  totalAmps,
  troubleshootMode = false,
  onToggleTroubleshoot,
  recorderOpen = false,
  onToggleRecorder,
  curvesOpen = false,
  onToggleCurves,
  faultLevelsOn = false,
  onToggleFaultLevels,
  onOpenReports,
  onOpenKeybinds,
}) => {
  const { cursorX, cursorY, zoom, wiring } = useCadStatus();
  const { getLabel } = useKeybinds();
  const soundMuted = useSoundMuted();
  const SoundIcon = soundMuted ? VolumeX : Volume2;

  const mode = wiring ? 'Wiring Conductor' : isSimulating ? 'Live Simulation' : 'Selection / Edit';
  const standardLabel = standard === 'PEC' ? 'PEC 2017' : 'IEC 60364';

  const cycleSnap = () => {
    const next = SNAP_CYCLE[(SNAP_CYCLE.indexOf(snapSize) + 1) % SNAP_CYCLE.length];
    onSnapChange(next);
  };

  if (compact) {
    return (
      <footer data-tour="statusbar" className="min-h-8 shrink-0 flex items-center gap-2 px-3 pb-[env(safe-area-inset-bottom)] bg-surface-sunken border-t border-border text-[11px] font-mono text-ink-muted select-none z-20">
        <span className="min-w-0 flex-1 truncate font-semibold text-ink">
          {standardLabel} • {gridVoltage}V • {Math.round(totalWatts)}W ({totalAmps.toFixed(2)}A)
        </span>
        <button
          type="button"
          onClick={() => toggleSound()}
          aria-pressed={!soundMuted}
          aria-label="Sound effects"
          className="flex h-8 w-10 shrink-0 items-center justify-center rounded focus-visible:outline-none focus-visible:shadow-focus"
        >
          <SoundIcon className="w-4 h-4" />
        </button>
      </footer>
    );
  }

  return (
    <footer data-tour="statusbar" className="h-7 shrink-0 flex items-center justify-between gap-4 px-3 bg-surface-sunken border-t border-border text-[11px] font-mono text-ink-muted select-none z-20">
      <div className="flex items-center gap-4 min-w-0">
        <span className="hidden xl:inline w-28 shrink-0 whitespace-nowrap tabular-nums" title="Cursor position in workbench units">
          X: {Math.round(cursorX)}, Y: {Math.round(cursorY)}
        </span>
        <span className="hidden lg:inline w-20 shrink-0 whitespace-nowrap tabular-nums">Zoom: {Math.round(zoom * 100)}%</span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={cycleSnap}
            className="px-2 py-0.5 rounded border border-border-strong bg-surface hover:bg-surface-sunken font-bold text-ink whitespace-nowrap transition"
            title="Cycle grid snapping: 10px → 5px → OFF"
          >
            Snap: {snapSize === 0 ? 'OFF' : `${snapSize}px`}
          </button>
          <button
            type="button"
            onClick={() => toggleSound()}
            aria-pressed={!soundMuted}
            aria-label="Sound effects"
            title={`Sound effects ${soundMuted ? 'off' : 'on'} (${getLabel('sound.toggle')})`}
            className={`h-5 w-7 shrink-0 flex items-center justify-center rounded border border-border-strong bg-surface hover:bg-surface-sunken transition ${
              soundMuted ? 'text-ink-muted' : 'text-ink'
            }`}
          >
            <SoundIcon className="w-3.5 h-3.5" />
          </button>
        </div>
        <span className="hidden xl:flex items-center gap-1.5 font-semibold truncate">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              wiring ? 'bg-probe' : isSimulating ? 'bg-ok animate-pulse' : 'bg-warning-fill'
            }`}
          />
          Mode: {mode}
        </span>
      </div>

      <div className="hidden min-[1720px]:flex shrink-[100] min-w-0 items-center gap-2 text-[10px] text-ink-muted truncate" title="Keyboard shortcuts">
        {[
          [getLabel('tool.pan'), 'pan'],
          [getLabel('canvas.fit'), 'fit'],
          [getLabel('edit.rotate'), 'rotate'],
          [getLabel('edit.delete'), 'delete'],
          [getLabel('edit.undo'), 'undo'],
          ['Space+drag', 'pan'],
        ].map(([k, v]) => (
          <span key={`${k}-${v}`} className="flex items-center gap-1">
            <kbd className="px-1 py-px rounded-xs border border-border bg-surface text-ink-muted font-semibold">{k}</kbd>
            {v}
          </span>
        ))}
        {onOpenKeybinds && (
          <button
            type="button"
            onClick={onOpenKeybinds}
            className="px-1.5 py-px rounded-xs border border-border bg-surface hover:bg-surface-hover text-ink font-semibold transition"
            title={`Customize keyboard shortcuts (${getLabel('panel.keybinds')})`}
          >
            Keybinds
          </button>
        )}
      </div>

      {onToggleRecorder && (
        <button
          onClick={onToggleRecorder}
          aria-label="Recorder"
          title="Timing diagram recorder: plot coils, contacts, lamps, voltages and currents against time"
          className={`mr-2 flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 transition ${recorderOpen ? 'bg-probe text-on-probe border-probe' : 'bg-surface border-border text-ink hover:bg-surface-hover'}`}
        >
          <Activity className="w-3 h-3 shrink-0" /><span className="hidden xl:inline">Recorder</span>
        </button>
      )}

      {onToggleFaultLevels && (
        <button
          onClick={onToggleFaultLevels}
          aria-label="Fault levels"
          title="Fault levels: prospective short-circuit current at every device and the interrupting-rating check"
          className={`mr-2 flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 transition ${faultLevelsOn ? 'bg-probe text-on-probe border-probe' : 'bg-surface border-border text-ink hover:bg-surface-hover'}`}
        >
          <Zap className="w-3 h-3 shrink-0" /><span className="hidden xl:inline">Fault levels</span>
        </button>
      )}

      {onOpenReports && (
        <button
          onClick={onOpenReports}
          aria-label="Reports"
          title="Reports: load schedule, bill of materials, wire numbering, energy and billing, share link"
          className="mr-2 flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 transition bg-surface border-border text-ink hover:bg-surface-hover"
        >
          <FileText className="w-3 h-3 shrink-0" /><span className="hidden xl:inline">Reports</span>
        </button>
      )}

      {onToggleCurves && (
        <button
          onClick={onToggleCurves}
          aria-label="Curves"
          title="Time-current curves: check selectivity between breakers, fuses and overload relays, motor start and cable damage limits"
          className={`mr-2 flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 transition ${curvesOpen ? 'bg-probe text-on-probe border-probe' : 'bg-surface border-border text-ink hover:bg-surface-hover'}`}
        >
          <TrendingUp className="w-3 h-3 shrink-0" /><span className="hidden xl:inline">Curves</span>
        </button>
      )}

      {onToggleTroubleshoot && (
        <button
          onClick={onToggleTroubleshoot}
          aria-label="Troubleshoot"
          title="Troubleshooting mode: hidden faults, symptoms only, hints and a score"
          className={`mr-3 flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 transition ${troubleshootMode ? 'bg-probe text-on-probe border-probe' : 'bg-surface border-border text-ink hover:bg-surface-hover'}`}
        >
          <Wrench className="w-3 h-3 shrink-0" /><span className="hidden xl:inline">Troubleshoot</span>
        </button>
      )}

      <div className="font-semibold text-ink truncate">
        {standardLabel} • {gridVoltage}V {gridFrequency}Hz • Connected: {Math.round(totalWatts)}W ({totalAmps.toFixed(2)}A)
      </div>
    </footer>
  );
};
