import React from 'react';
import { BookOpen, Download, FolderOpen } from 'lucide-react';
import { useInstallApp } from '../../utils/installApp';

interface ViewerEmptyStateProps {
  onOpenFile: () => void;
  onOpenLabs: () => void;
}

const BUTTON =
  'inline-flex h-11 w-full items-center justify-center gap-2 rounded-md border px-3 text-[13px] font-semibold transition motion-reduce:transition-none focus-visible:outline-none focus-visible:shadow-focus';
const PRIMARY = `${BUTTON} border-brand bg-brand text-on-brand hover:bg-brand-strong hover:border-brand-strong`;
const SECONDARY = `${BUTTON} border-border-strong bg-surface text-ink hover:bg-surface-hover`;

/** The start screen of the view-only viewer: open a received circuit, try an example, keep the app for offline use. */
export const ViewerEmptyState: React.FC<ViewerEmptyStateProps> = ({ onOpenFile, onOpenLabs }) => {
  const { install, installed, manualIos, offlineReady } = useInstallApp();

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 text-left shadow-2">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-lg font-semibold leading-tight">View a circuit</h2>
        <p className="m-0 text-[13px] leading-relaxed text-ink-muted">Look around, read the findings and run the simulation. Editing is off in this view.</p>
      </div>
      <button type="button" onClick={onOpenFile} className={PRIMARY}>
        <FolderOpen className="h-4 w-4" />
        Open circuit file
      </button>
      <button type="button" onClick={onOpenLabs} className={SECONDARY}>
        <BookOpen className="h-4 w-4" />
        Browse examples
      </button>
      <p className="m-0 text-xs leading-relaxed text-ink-muted">Got a .wirewise file in a chat or email? Save it to this device first, then open it here.</p>
      {(offlineReady || install || manualIos || installed) && (
        <div className="flex flex-col gap-2 border-t border-border pt-3 text-xs leading-relaxed text-ink-muted">
          {offlineReady && (
            <p className="m-0">
              <strong className="text-ok">Ready offline.</strong> This app opens without a connection on this device.
            </p>
          )}
          {install && (
            <>
              <button type="button" onClick={install} className={SECONDARY}>
                <Download className="h-4 w-4" />
                Install app
              </button>
              <p className="m-0">Once installed on Android, you can also share a circuit file straight to WireWise.</p>
            </>
          )}
          {manualIos && <p className="m-0">To keep it on your home screen: tap Share, then Add to Home Screen.</p>}
          {installed && <p className="m-0">Installed on this device.</p>}
        </div>
      )}
    </div>
  );
};
