import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { ElectricalProject, ElectricalDevice, ElectricalWire, CodeStandard, DeviceType, RecorderChannel } from './types/electrical';
import { CodeViolation } from './types/codes';
import { SparkEvent } from './types/simulation';
import { LabLesson, createBlankProject } from './data/labTemplates';
import { createDeviceFromCatalog } from './data/defaultComponents';
import { COLOR_STANDARDS, getDefaultWireGauge } from './data/standardsData';
import { solveCircuit, createDeEnergizedSolution, SolvedCircuit } from './core/circuitSolver';
import { analyzeCodeCompliance } from './core/codeCompliance';
import { TopNavBar } from './components/layout/TopNavBar';
import { ComponentDrawer } from './components/layout/ComponentDrawer';
import { ConductorToolDock } from './components/layout/ConductorToolDock';
import { StatusBar, SnapSize } from './components/layout/StatusBar';
import { CodeInspectorHUD } from './components/layout/CodeInspectorHUD';
import { DevicePropertiesPanel } from './components/layout/DevicePropertiesPanel';
import { LabSelectorModal } from './components/layout/LabSelectorModal';
import { WiringCanvas } from './components/canvas/WiringCanvas';
import { SchematicCanvas } from './components/canvas/SchematicCanvas';
import { SingleLineCanvas } from './components/canvas/SingleLineCanvas';
import { LadderCanvas } from './components/canvas/LadderCanvas';
import { LadderRung } from './types/ladder';
import { coilTransitions, deviceToggleSound, playSound, toggleSound } from './utils/soundFx';
import { PROJECT_FILE_ACCEPT, PROJECT_FILE_MIME, ProjectFileError, parseProjectFile, projectFileName, serializeProjectFile } from './utils/projectFile';
import { TroubleshootPanel } from './components/layout/TroubleshootPanel';
import { newDiagState, type DiagState } from './core/troubleshootSession';
import type { TroubleshootScenario } from './data/troubleshootScenarios';
import { measureInsulation, measureEarthResistance, measureRotation, measureContinuity, type InstrumentId } from './core/instruments';
import { replaceBlownFuse, resetTripState, toEditModeDevices } from './utils/deviceState';
import { migrateLegacyProject } from './utils/projectMigration';
import { inferConductorRole } from './core/conductorRole';
import { DEFAULT_PROCESS, tickProcess } from './core/process';
import { Recorder } from './core/recorder';
import { RecorderPanel } from './components/layout/RecorderPanel';
import { CurvesPanel } from './components/layout/CurvesPanel';
import { FaultLevelsPanel } from './components/layout/FaultLevelsPanel';
import { ReportsPanel } from './components/layout/ReportsPanel';
import { PlanView } from './components/canvas/PlanView';
import { decodeShare, isShareHash } from './utils/shareLink';
import { simulateGate } from './core/safeIsolation';
import { accumulateEnergy, emptyLedger, DEFAULT_ENERGY, type EnergyLedger } from './core/energy';
import { computeFaultLevels, checkInterruptingRatings, DEFAULT_SHORT_CIRCUIT } from './core/shortCircuit';
import { PlcEditor } from './components/canvas/PlcEditor';
import { applyProtectiveOutcome, needsTick, tickSimulation, TICK_SECONDS } from './core/simulationTick';
import { EMBEDDED_PROJECT_ID, NOT_EMBEDDED_PROJECT, LEGACY_EMBEDDED_PROJECT_ID, VIEW_ONLY_ATTRIBUTE, isEmbeddedViewOnly, readEmbeddedProject } from './utils/embeddedProject';
import { isSharedLaunch, takeSharedFile } from './utils/sharedFile';
import { ViewerEmptyState } from './components/viewer/ViewerEmptyState';
import { useBreakpoint } from './hooks/useBreakpoint';
import { UpdateBanner } from './components/layout/UpdateBanner';
import { KeybindsModal } from './components/layout/KeybindsModal';
import { getShortcutCombo, isEditableEventTarget, matchesShortcutAction, resetAllShortcuts } from './utils/shortcuts';
import type { DesktopUpdateStatus } from './types/desktop';
import { HelpPanel } from './components/help/HelpPanel';
import { UpdateLogsModal, WhatsNewModal } from './components/help/ReleaseNotes';
import { Walkthrough, WalkthroughExit } from './components/help/Walkthrough';
import type { HelpSectionId } from './data/helpContent';
import { ReferencesPanel } from './components/references/ReferencesPanel';
import type { ReferenceTarget } from './data/standards';
import type { TourAction } from './data/walkthroughSteps';
import { RELEASES } from './data/changelog';
import { APP_VERSION } from './utils/appVersion';
import { guideStore, planLaunch } from './utils/guideStorage';

const LOCKED_MESSAGE = 'Stop simulation (■) to modify wiring';
/** Delay before the first-run walkthrough, so the canvas has painted */
const WALKTHROUGH_DELAY_MS = 600;
const CURRENT_RELEASE = RELEASES.find((r) => r.version === APP_VERSION);

type ViewMode = 'realistic' | 'split' | 'ladder' | 'schematic' | 'plc' | 'plan';
/** Help, What's New and Update Logs: one open at a time */
type GuidePanel = { kind: 'help'; section: HelpSectionId } | { kind: 'references'; target?: ReferenceTarget } | { kind: 'whats-new' } | { kind: 'updates' };

function loadEmbeddedProject(): ElectricalProject | null {
  try {
    const parsed = readEmbeddedProject(document);
    if (parsed && Array.isArray(parsed.devices) && Array.isArray(parsed.wires)) {
      const migrated = migrateLegacyProject(parsed.devices, parsed.wires);
      return { ...parsed, devices: toEditModeDevices(migrated.devices), wires: migrated.wires };
    }
  } catch {
    // Fall back to blank canvas if embedded JSON is malformed
  }
  return null;
}

export const App: React.FC = () => {
  // Hydrate embedded student project if opened from a saved HTML export; otherwise open blank standalone canvas
  const [project, setProject] = useState<ElectricalProject>(() => {
    return loadEmbeddedProject() || createBlankProject('PEC');
  });

  const [standard, setStandard] = useState<CodeStandard>(project.codeStandard);
  const [viewMode, setViewMode] = useState<ViewMode>('realistic');
  // Right-hand pane of Dual View: control ladder or single-line diagram
  const [dualPane, setDualPane] = useState<'ladder' | 'sld'>('ladder');
  // Physical device glow-linked from a hovered / clicked ladder symbol
  const [hoverDeviceId, setHoverDeviceId] = useState<string | null>(null);
  const [flashDeviceId, setFlashDeviceId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashDevice = useCallback((id: string | null) => {
    setFlashDeviceId(id);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    if (id) flashTimer.current = setTimeout(() => setFlashDeviceId(null), 1800);
  }, []);

  // Edit Mode (de-energized, safe wiring) vs Simulation Mode (grid energized)
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const breakpoint = useBreakpoint();
  const isPhone = breakpoint === 'phone';
  // A saved view-only .html stays view-only on every screen size; phones are always view-only
  const [openedViewOnly] = useState(() => isEmbeddedViewOnly(document));
  const isViewOnly = isPhone || openedViewOnly;
  const [reportsInitialTab, setReportsInitialTab] = useState<string | undefined>(undefined);
  const [desktopVersion, setDesktopVersion] = useState<string | undefined>(undefined);
  const [updateStatus, setUpdateStatus] = useState<DesktopUpdateStatus | null>(null);
  const [isKeybindsOpen, setIsKeybindsOpen] = useState<boolean>(false);

  useEffect(() => {
    const bridge = window.wirewiseDesktop;
    if (!bridge) return;
    bridge.getInfo().then((info) => setDesktopVersion(info.version)).catch(() => {});
    const unsubscribeUpdate = bridge.onUpdateStatus((status) => {
      setUpdateStatus(status);
    });
    const unsubscribeOpenKeybinds = bridge.onOpenKeybinds?.(() => {
      setIsKeybindsOpen(true);
    });
    const unsubscribeResetKeybinds = bridge.onResetKeybinds?.(() => {
      resetAllShortcuts();
      showNotice('Keyboard shortcuts reset to defaults');
    });
    return () => {
      unsubscribeUpdate();
      unsubscribeOpenKeybinds?.();
      unsubscribeResetKeybinds?.();
    };
  }, []);
  const [dmmMode, setDmmMode] = useState<boolean>(false);
  const [rewiringTarget, setRewiringTarget] = useState<{ wireId: string; moveEnd: 'from' | 'to' } | null>(null);
  const [dmmProbeA, setDmmProbeA] = useState<{ deviceId: string; terminalId: string } | null>(null);
  // Troubleshooting mode: hidden faults are active only while this is on
  const [troubleshoot, setTroubleshoot] = useState<boolean>(false);
  // Timing diagram recorder (hidden until opened from the status bar)
  const [recorderOpen, setRecorderOpen] = useState<boolean>(false);
  const [curvesOpen, setCurvesOpen] = useState<boolean>(false);
  const [reportsOpen, setReportsOpen] = useState<boolean>(false);
  const recorderRef = useRef<Recorder>(new Recorder());
  const [recVersion, setRecVersion] = useState(0);
  const [recPaused, setRecPaused] = useState(false);
  const [diag, setDiag] = useState<DiagState>(newDiagState);
  const [scenario, setScenario] = useState<TroubleshootScenario | null>(null);
  const [instrument, setInstrument] = useState<InstrumentId>('dmm');
  const [meggerVolts, setMeggerVolts] = useState<250 | 500 | 1000>(500);
  const [rotationProbes, setRotationProbes] = useState<[string, string][]>([]);
  const [dmmReadout, setDmmReadout] = useState<{
    mode: 'voltage' | 'clamp' | 'idle' | 'test';
    primary: string;
    secondary?: string;
    label?: string;
  } | null>(null);

  // Floating panels & CAD settings
  const [isLibraryOpen, setIsLibraryOpen] = useState<boolean>(true);
  // Below desktop width the inspector covers most of the circuit, so it starts closed
  const [isHudOpen, setIsHudOpen] = useState<boolean>(() => breakpoint === 'desktop');
  const [snapSize, setSnapSize] = useState<SnapSize>(10);

  // Transient status notice (toast)
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showNotice = useCallback((message: string, durationMs: number = 2600) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), durationMs);
  }, []);
  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  // Active wire drawing tool state
  const [activeWireColor, setActiveWireColor] = useState<string>(COLOR_STANDARDS.PEC.phase1);
  const [activeWireGauge, setActiveWireGauge] = useState<string>(getDefaultWireGauge('PEC', 'lighting'));
  const [activeWireLength, setActiveWireLength] = useState<number>(5);

  // Selection state (selectedGroupIds = Shift+click multi-selection, first entry is the alignment anchor)
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  // Wires can be multi-selected too (marquee / Shift+click); the last one is the primary selection
  const [selectedWireIds, setSelectedWireIds] = useState<string[]>([]);
  const selectedWireId = selectedWireIds.length > 0 ? selectedWireIds[selectedWireIds.length - 1] : null;
  const setSelectedWireId = (id: string | null) => setSelectedWireIds(id ? [id] : []);
  // The inspector only opens on double-click, so a plain click can select / drag without a panel popping up
  const [inspectorOpen, setInspectorOpen] = useState(false);

  // Select a device (plain click) or toggle it in the multi-selection (Shift+click)
  const handleSelectDevice = (id: string | null, additive: boolean = false) => {
    if (id === null) {
      setSelectedDeviceId(null);
      setSelectedGroupIds([]);
      return;
    }
    if (!additive) {
      setSelectedDeviceId(id);
      setSelectedGroupIds([id]);
      return;
    }
    const base = selectedGroupIds.length > 0 ? selectedGroupIds : selectedDeviceId ? [selectedDeviceId] : [];
    if (base.includes(id)) {
      const remaining = base.filter(x => x !== id);
      setSelectedGroupIds(remaining);
      setSelectedDeviceId(remaining.length > 0 ? remaining[remaining.length - 1] : null);
    } else {
      setSelectedGroupIds([...base, id]);
      setSelectedDeviceId(id);
    }
  };

  const handleSelectWire = (wire: ElectricalWire | null, additive: boolean = false) => {
    if (!wire) {
      setSelectedWireIds([]);
      return;
    }
    if (additive) {
      setSelectedWireIds(prev => (prev.includes(wire.id) ? prev.filter(id => id !== wire.id) : [...prev, wire.id]));
      return;
    }
    if (selectedWireIds.length > 1 && selectedWireIds.includes(wire.id)) {
      // Clicking a member of the current wire selection keeps the selection (make it primary)
      setSelectedWireIds(prev => [...prev.filter(id => id !== wire.id), wire.id]);
      return;
    }
    setSelectedWireIds([wire.id]);
    setSelectedDeviceId(null);
    setSelectedGroupIds([]);
  };

  // Rubber-band selection result (devices + wires inside the box)
  const handleMarqueeSelect = (deviceIds: string[], wireIds: string[], additive: boolean) => {
    const baseDevs = selectedGroupIds.length > 0 ? selectedGroupIds : selectedDeviceId ? [selectedDeviceId] : [];
    const devs = additive ? [...baseDevs, ...deviceIds.filter(id => !baseDevs.includes(id))] : deviceIds;
    const wires = additive ? [...selectedWireIds, ...wireIds.filter(id => !selectedWireIds.includes(id))] : wireIds;
    setSelectedGroupIds(devs);
    setSelectedDeviceId(devs.length > 0 ? devs[devs.length - 1] : null);
    setSelectedWireIds(wires);
  };

  // Undo / Redo History Stacks
  const [undoStack, setUndoStack] = useState<ElectricalProject[]>([]);
  const [redoStack, setRedoStack] = useState<ElectricalProject[]>([]);

  // Clipboard for Copy & Paste
  const [clipboardDevice, setClipboardDevice] = useState<ElectricalDevice | null>(null);

  // Returns true (and toasts) when the action must be blocked because the grid is energized or in phone view-only mode
  const isEditBlocked = (): boolean => {
    if (isViewOnly) {
      playSound('blocked');
      showNotice(openedViewOnly ? 'View-only copy. Save a .wirewise copy and open it in WireWise to edit.' : 'View-only on phone screens — use a tablet or desktop to edit');
      return true;
    }
    if (!isSimulating) return false;
    playSound('blocked');
    showNotice(LOCKED_MESSAGE);
    return true;
  };

  // Helper to record an undo snapshot before state modifications
  const pushUndoSnapshot = (currentProj: ElectricalProject = project) => {
    setUndoStack(prev => [...prev.slice(-25), JSON.parse(JSON.stringify(currentProj))]);
    setRedoStack([]); // Clear redo stack on new action
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || isEditBlocked()) return;
    playSound('click');
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(prev => prev.slice(0, prev.length - 1));
    setRedoStack(prev => [...prev, JSON.parse(JSON.stringify(project))]);
    setProject({ ...previous, devices: toEditModeDevices(previous.devices) });
    setSelectedDeviceId(null);
    setSelectedGroupIds([]);
    setSelectedWireId(null);
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || isEditBlocked()) return;
    playSound('click');
    const next = redoStack[redoStack.length - 1];
    setRedoStack(prev => prev.slice(0, prev.length - 1));
    setUndoStack(prev => [...prev, JSON.parse(JSON.stringify(project))]);
    setProject({ ...next, devices: toEditModeDevices(next.devices) });
    setSelectedDeviceId(null);
    setSelectedGroupIds([]);
    setSelectedWireId(null);
  };

  // Lab modal state
  const [isLabModalOpen, setIsLabModalOpen] = useState(false);

  // ── Guidance: first-run walkthrough, Help, What's New and Update Logs ────────────────────
  const [guidePanel, setGuidePanel] = useState<GuidePanel | null>(null);
  const [walkthroughStep, setWalkthroughStep] = useState<number | null>(null);
  const [unreadNotes, setUnreadNotes] = useState(() => guideStore.hasUnreadNotes());
  // Read before the share-link effect clears the hash
  const [openedFromFile] = useState(() => isShareHash(window.location.hash) || isSharedLaunch() || readEmbeddedProject(document) !== null);
  const whatsNewPending = useRef(false);

  /** What's New is being closed: remember this version, with or without the dot on Help */
  const settleWhatsNew = (unread: boolean) => {
    if (!whatsNewPending.current) return;
    whatsNewPending.current = false;
    guideStore.setLastSeenVersion(APP_VERSION);
    guideStore.setUnreadNotes(unread);
    setUnreadNotes(unread);
  };

  const closeOtherDialogs = () => {
    setIsKeybindsOpen(false);
    setIsLabModalOpen(false);
    setReportsOpen(false);
  };

  const openHelp = (section: HelpSectionId = 'start') => {
    settleWhatsNew(false);
    closeOtherDialogs();
    setGuidePanel({ kind: 'help', section });
  };

  const openReferences = (target?: ReferenceTarget) => {
    settleWhatsNew(false);
    closeOtherDialogs();
    setGuidePanel({ kind: 'references', target });
  };

  const openUpdateLogs = () => {
    settleWhatsNew(false);
    guideStore.setUnreadNotes(false);
    setUnreadNotes(false);
    closeOtherDialogs();
    setGuidePanel({ kind: 'updates' });
  };

  const restartWalkthrough = () => {
    settleWhatsNew(false);
    closeOtherDialogs();
    setGuidePanel(null);
    setWalkthroughStep(0);
  };

  const closeWalkthrough = (reason: WalkthroughExit) => {
    guideStore.markWalkthroughSeen();
    setWalkthroughStep(null);
    if (reason === 'skip') {
      showNotice('Walkthrough closed. Restart it from Help.', 4000);
    } else if (reason === 'labs') {
      setIsLabModalOpen(true);
    } else {
      if (viewMode !== 'split') setViewMode('realistic');
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-tour="canvas"]')?.focus());
    }
  };

  const handleTourAction = (action: TourAction) => {
    if (action === 'open-library') setIsLibraryOpen(true);
    else if (action === 'open-inspector') setIsHudOpen(true);
    else setViewMode('realistic');
  };

  // Once per launch: the walkthrough on a first run, otherwise What's New after an update
  useEffect(() => {
    const plan = planLaunch({
      appVersion: APP_VERSION,
      walkthroughSeen: guideStore.walkthroughSeen(),
      lastSeenVersion: guideStore.lastSeenVersion(),
      hasReleaseNotes: !!CURRENT_RELEASE,
      openedFromFile,
      viewOnly: isViewOnly,
    });
    if (plan.storeVersion) guideStore.setLastSeenVersion(APP_VERSION);
    if (plan.whatsNew) {
      whatsNewPending.current = true;
      setGuidePanel({ kind: 'whats-new' });
    }
    if (!plan.walkthrough) return;
    const timer = window.setTimeout(() => setWalkthroughStep(0), WALKTHROUGH_DELAY_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Native Help menu (desktop app) sends the same actions as the Help button
  useEffect(() => {
    const bridge = window.wirewiseDesktop;
    if (!bridge) return;
    const unsubscribe = [
      bridge.onOpenHelp?.(() => openHelp()),
      bridge.onRestartWalkthrough?.(restartWalkthrough),
      bridge.onOpenUpdateLogs?.(openUpdateLogs),
      bridge.onOpenStandardsNotice?.(() => openHelp('standards')),
      bridge.onOpenReferences?.(() => openReferences()),
    ];
    return () => unsubscribe.forEach((off) => off?.());
    // The handlers only call state setters and the guide store, so the first render's versions stay valid
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // File input ref for JSON import
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // When standard switches, update colors & wire gauges
  const handleStandardChange = (newStd: CodeStandard) => {
    setStandard(newStd);
    setProject(prev => {
      // A 3-phase feeder sets its own line voltage / frequency — keep them when switching code book
      const feeder = prev.devices.find(d => d.type === 'source_3phase_440v');
      return {
        ...prev,
        codeStandard: newStd,
        gridVoltage: feeder ? feeder.state.lineVoltage || 440 : 230,
        gridFrequency: feeder ? feeder.state.frequency || 60 : newStd === 'PEC' ? 60 : 50,
      };
    });
    setActiveWireColor(COLOR_STANDARDS[newStd].phase1);
    setActiveWireGauge(getDefaultWireGauge(newStd, 'lighting'));
  };

  // ── Circuit solving ──────────────────────────────────────────────────────────────────────
  // Simulation Mode: solve the real devices (the solver writes derived state such as lit / running
  // back onto them so the renderers animate).
  // Edit Mode: the grid is de-energized. We still need potentials & loads for the *static* audit
  // (switched neutral, polarity, ampacity, ...), so we solve a throw-away clone and never let it
  // reach the canvases.
  const analysis = useMemo(() => {
    const devicesForAnalysis: ElectricalDevice[] = isSimulating
      ? project.devices
      : (JSON.parse(JSON.stringify(project.devices)) as ElectricalDevice[]);
    const result = solveCircuit(devicesForAnalysis, project.wires, standard, project.gridVoltage, {
      faults: troubleshoot ? project.faults : undefined,
    });
    if (troubleshoot) {
      // Symptoms only: a trip reason or a spark message would name the cause
      for (const id of Object.keys(result.tripReasons)) result.tripReasons[id] = 'Protective device operated';
      result.sparks = result.sparks.map((s) => ({ ...s, message: 'Fault observed' }));
    }
    return { devicesForAnalysis, result };
  }, [isSimulating, project.devices, project.wires, project.faults, standard, project.gridVoltage, troubleshoot]);

  // Arc-flash sparks are short lived once the breaker has actually opened, so keep them on screen briefly
  const [sparkFlash, setSparkFlash] = useState<SparkEvent[]>([]);
  const sparkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const solved: SolvedCircuit = useMemo(() => {
    if (!isSimulating) return createDeEnergizedSolution(project.wires);

    const live = analysis.result;
    const persistedTrips = project.devices.filter(d => d.state.tripped);
    const tripReasons = { ...live.tripReasons };
    persistedTrips.forEach(d => {
      if (!tripReasons[d.id]) tripReasons[d.id] = d.state.tripReason || 'Breaker Tripped';
    });
    return {
      ...live,
      trippedDevices: Array.from(new Set([...live.trippedDevices, ...persistedTrips.map(d => d.id)])),
      tripReasons,
      sparks: live.sparks.length > 0 ? live.sparks : sparkFlash,
    };
  }, [isSimulating, analysis, project.wires, project.devices, sparkFlash]);

  // Short-circuit check: prospective fault level at every device input (static, off until enabled)
  const faultLevels = useMemo(
    () => (project.shortCircuit?.enabled ? computeFaultLevels(project.devices, project.wires, standard, project.gridVoltage, project.shortCircuit) : null),
    [project.shortCircuit, project.devices, project.wires, standard, project.gridVoltage]
  );
  const faultBadges = useMemo(() => {
    if (!faultLevels) return undefined;
    const status: Record<string, 'error' | 'warning' | 'ok'> = {};
    for (const c of checkInterruptingRatings(project.devices, faultLevels)) status[c.deviceId] = c.status;
    const out: Record<string, { text: string; tone: 'error' | 'warning' | 'ok' }> = {};
    for (const [id, lvl] of Object.entries(faultLevels.byDevice)) {
      if (!project.devices.some((d) => d.id === id)) continue;
      out[id] = { text: `${(lvl.ik / 1000).toFixed(lvl.ik >= 10000 ? 1 : 2)} kA`, tone: status[id] || 'ok' };
    }
    return out;
  }, [faultLevels, project.devices]);

  // Fault current per device for the single-line diagram (only when the fault-level overlay is on)
  const faultByDevice = useMemo(
    () => (faultLevels ? Object.fromEntries(Object.entries(faultLevels.byDevice).map(([id, l]) => [id, l.ik])) : undefined),
    [faultLevels]
  );
  // What an empty view-only screen offers instead of the editing instructions
  const viewerEmptyState = isViewOnly ? <ViewerEmptyState onOpenFile={() => fileInputRef.current?.click()} onOpenLabs={() => setIsLabModalOpen(true)} /> : undefined;

  const renderSingleLine = () => (
    <SingleLineCanvas
      devices={project.devices}
      wires={project.wires}
      solved={solved}
      faultByDevice={faultByDevice}
      selectedDeviceId={selectedDeviceId}
      onSelectDevice={(id) => flashDevice(id)}
      onOpenLadder={() => setViewMode('ladder')}
      hasControl={project.devices.some((d) => d.type === 'contactor_3p' || d.type === 'industrial_relay_dpdt')}
      title={project.title || ''}
      standard={standard}
      voltage={project.gridVoltage}
      frequency={project.gridFrequency}
      classic={<SchematicCanvas devices={project.devices} wires={project.wires} solved={solved} />}
    />
  );

  // Run Live Code Compliance Analysis (static checks run in both modes)
  const report = useMemo(() => {
    return analyzeCodeCompliance(analysis.devicesForAnalysis, project.wires, analysis.result, standard, project.gridVoltage, faultLevels);
  }, [analysis, project.wires, standard, project.gridVoltage, faultLevels]);

  // Digital Multimeter / Clamp Meter handlers
  const handleFaults = useCallback((faults: import('./types/electrical').InjectedFault[]) => {
    setProject((prev) => ({ ...prev, faults, faultsVersion: 1 }));
  }, []);
  // A different project starts a fresh troubleshooting session
  useEffect(() => {
    setDiag(newDiagState());
    setScenario(null);
  }, [project.id]);

  const handleDmmClampWire = (wireId: string) => {
    if (instrument !== 'dmm') return;
    const amps = solved.wireCurrents[wireId] || 0;
    const vd = solved.wireVoltageDropPercents[wireId] || 0;
    const wire = project.wires.find((w) => w.id === wireId);
    const freq = standard === 'PEC' ? '60.0 Hz' : '50.0 Hz';
    const watts = amps * project.gridVoltage;
    setDmmProbeA(null);
    setDmmReadout({
      mode: 'clamp',
      label: wire?.label ? `CLAMP: ${wire.label}` : `CLAMP: ${wire?.wireGauge || 'Conductor'}`,
      primary: `${amps.toFixed(2)} A AC`,
      secondary: `${watts.toFixed(0)} W  •  ${freq}  •  ΔV ${vd.toFixed(2)}%`,
    });
  };

  const showTest = (r: { label: string; primary: string; secondary?: string; beep?: boolean }) => {
    setDmmReadout({ mode: 'test', label: r.label, primary: r.primary, secondary: r.secondary });
    if (r.beep) playSound('beep');
  };

  const handleSelectInstrument = (id: InstrumentId) => {
    setInstrument(id);
    setDmmProbeA(null);
    setRotationProbes([]);
    setDmmReadout(null);
  };

  /** Click on a terminal while a test instrument (not the DMM) is selected */
  const handleInstrumentTerminal = (deviceId: string, terminalId: string) => {
    const tag = (d: string, t: string) => `${project.devices.find((x) => x.id === d)?.terminals.find((x) => x.id === t)?.label || t}`;
    if (instrument === 'earth') {
      showTest(measureEarthResistance(project.devices, deviceId));
      return;
    }
    if (instrument === 'rotation') {
      const next = [...rotationProbes, [deviceId, terminalId] as [string, string]];
      if (next.length < 3) {
        setRotationProbes(next);
        setDmmReadout({ mode: 'test', label: `ROTATION PROBE ${next.length}/3 on ${tag(deviceId, terminalId)}`, primary: next.length === 1 ? 'SELECT L2' : 'SELECT L3', secondary: 'Click the L1, L2 and L3 sources in turn' });
        return;
      }
      setRotationProbes([]);
      showTest(measureRotation(solved, next));
      return;
    }
    // megger and continuity both take two terminals
    if (!dmmProbeA) {
      setDmmProbeA({ deviceId, terminalId });
      setDmmReadout({ mode: 'test', label: `PROBE 1 on ${tag(deviceId, terminalId)}`, primary: 'SELECT 2nd', secondary: 'Click the second terminal (or PE)' });
      return;
    }
    const a: [string, string] = [dmmProbeA.deviceId, dmmProbeA.terminalId];
    const b: [string, string] = [deviceId, terminalId];
    setDmmProbeA(null);
    showTest(instrument === 'megger'
      ? measureInsulation(project.devices, project.wires, a, b, meggerVolts, isSimulating)
      : measureContinuity(project.devices, project.wires, a, b, isSimulating));
  };

  const handleDmmProbeTerminal = (deviceId: string, terminalId: string) => {
    if (instrument !== 'dmm') {
      handleInstrumentTerminal(deviceId, terminalId);
      return;
    }
    const keyB = `${deviceId}:${terminalId}`;
    const devB = project.devices.find((d) => d.id === deviceId);
    const termB = devB?.terminals.find((t) => t.id === terminalId);
    const tagB = termB?.label || terminalId;

    if (!dmmProbeA) {
      setDmmProbeA({ deviceId, terminalId });
      setDmmReadout({
        mode: 'voltage',
        label: `PROBE (+) on ${tagB}`,
        primary: 'SELECT (−)',
        secondary: 'Click second terminal to read RMS Voltage',
      });
      return;
    }

    const keyA = `${dmmProbeA.deviceId}:${dmmProbeA.terminalId}`;
    const devA = project.devices.find((d) => d.id === dmmProbeA.deviceId);
    const termA = devA?.terminals.find((t) => t.id === dmmProbeA.terminalId);
    const tagA = termA?.label || dmmProbeA.terminalId;

    const vA = solved.nodeVoltages[keyA] || 0;
    const vB = solved.nodeVoltages[keyB] || 0;
    const pA = solved.nodePotentials[keyA] || 'none';
    const pB = solved.nodePotentials[keyB] || 'none';
    const phA = solved.nodePhases[keyA];
    const phB = solved.nodePhases[keyB];

    let rmsVolts = 0;
    if (keyA !== keyB) {
      if (pA === 'live' && pB === 'live') {
        if (phA && phB && phA !== phB) {
          const base = Math.max(vA, vB, project.gridVoltage);
          rmsVolts = Math.round(base * Math.sqrt(3));
        } else {
          rmsVolts = 0;
        }
      } else if ((pA === 'live' && (pB === 'neutral' || pB === 'earth')) || (pB === 'live' && (pA === 'neutral' || pA === 'earth'))) {
        rmsVolts = Math.max(vA, vB);
      }
    }

    const freq = standard === 'PEC' ? '60.0 Hz' : '50.0 Hz';
    setDmmProbeA(null);
    setDmmReadout({
      mode: 'voltage',
      label: `PROBE: ${tagA} ↔ ${tagB}`,
      primary: `${rmsVolts.toFixed(1)} V AC`,
      secondary: `${pA.toUpperCase()} (${phA || '-'}) ↔ ${pB.toUpperCase()} (${phB || '-'}) • ${freq}`,
    });
  };

  const recChannels = project.recorder?.channels ?? [];
  const projectRef = useRef(project);
  projectRef.current = project;
  const recChannelsRef = useRef(recChannels);
  recChannelsRef.current = recChannels;
  // Energy ledger (kept in a ref: it changes every tick) and its version for the Reports panel
  const energyRef = useRef<EnergyLedger>(emptyLedger());
  const [energyVersion, setEnergyVersion] = useState(0);
  const energyOn = !!project.energy?.enabled;

  // Time-dependent devices (timer relays, energy meters, fuses, generators ...) advance while simulating;
  // the recorder samples every tick too
  React.useEffect(() => {
    if (!isSimulating || (!needsTick(project.devices) && recChannels.length === 0 && !energyOn)) return;
    const id = window.setInterval(() => {
      if (projectRef.current.energy?.enabled) {
        const cur = projectRef.current;
        energyRef.current = accumulateEnergy(energyRef.current, cur.devices, solved, TICK_SECONDS, cur.energy?.timeScale ?? DEFAULT_ENERGY.timeScale);
        setEnergyVersion((v) => v + 1);
      }
      if (recChannelsRef.current.length > 0) {
        const cur = projectRef.current;
        const after = tickSimulation(cur.devices, cur.wires, solved, cur.gridFrequency, TICK_SECONDS, cur.process);
        recorderRef.current.sample(recChannelsRef.current, after, solved, TICK_SECONDS);
        setRecVersion((v) => v + 1);
      }
      setProject((prev) => {
        const devices = tickSimulation(prev.devices, prev.wires, solved, prev.gridFrequency, TICK_SECONDS, prev.process);
        const process = tickProcess(devices, prev.process, TICK_SECONDS);
        return devices === prev.devices && process === prev.process ? prev : { ...prev, devices, process };
      });
    }, TICK_SECONDS * 1000);
    return () => window.clearInterval(id);
  }, [isSimulating, project.devices, solved, recChannels.length, energyOn]);

  const trippedCount = project.devices.filter(d => d.state.tripped).length;

  // Persist protective-device operation: a tripped breaker / RCD really opens (and stays open until re-armed);
  // a blown fuse link stays blown until it is replaced
  useEffect(() => {
    if (!isSimulating) return;
    const outcome = analysis.result;
    if (outcome.trippedDevices.length === 0 && Object.keys(outcome.devicePatches).length === 0) return;
    playSound('trip');
    setProject(prev => {
      const devices = applyProtectiveOutcome(prev.devices, outcome);
      return devices === prev.devices ? prev : { ...prev, devices };
    });
  }, [isSimulating, analysis]);

  // Contactors and relays click as their coils pick up and drop out. Silent on the first solve:
  // the energize sound covers it.
  const coilsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!isSimulating) {
      coilsRef.current = null;
      return;
    }
    const change = coilTransitions(coilsRef.current ?? new Set(), analysis.devicesForAnalysis);
    const firstSolve = coilsRef.current === null;
    coilsRef.current = change.energized;
    if (firstSolve) return;
    if (change.pulledIn) playSound('contactorIn');
    else if (change.droppedOut) playSound('contactorOut');
  }, [isSimulating, analysis]);

  // Arc flash: audio + short-lived visual
  useEffect(() => {
    if (!isSimulating) {
      setSparkFlash([]);
      return;
    }
    if (analysis.result.sparks.length > 0) {
      playSound('spark');
      setSparkFlash(analysis.result.sparks);
      if (sparkTimer.current) clearTimeout(sparkTimer.current);
      sparkTimer.current = setTimeout(() => setSparkFlash([]), 3000);
    }
  }, [isSimulating, analysis]);
  useEffect(() => () => {
    if (sparkTimer.current) clearTimeout(sparkTimer.current);
  }, []);

  // Start / stop simulation
  const handleToggleSimulation = () => {
    if (!isSimulating) {
      // Safe isolation gate: Required blocks until the dead-test steps are done, Prompt warns once
      const gate = simulateGate(project.safeIsolation);
      if (!gate.allowed) {
        if (gate.markWarned) setProject((prev) => (prev.safeIsolation ? { ...prev, safeIsolation: { ...prev.safeIsolation, warned: true } } : prev));
        playSound('blocked');
        showNotice(gate.message);
        return;
      }
      playSound('energize');
      setSelectedWireId(null);
      recorderRef.current.clear();
      setRecVersion((v) => v + 1);
      setIsSimulating(true);
      showNotice(`Grid energized — ${project.gridVoltage}V ${project.gridFrequency}Hz`);
    } else {
      playSound('deEnergize');
      setIsSimulating(false);
      setSparkFlash([]);
      // Back to safe Edit Mode: de-energize visuals and re-arm any tripped protection
      setProject(prev => ({ ...prev, devices: toEditModeDevices(prev.devices) }));
      showNotice('Edit Mode — grid de-energized');
    }
  };

  // Connect two terminals with a single conductor; its role is inferred from the terminal types
  const handleConnectWire = (
    fromDevId: string,
    fromTermId: string,
    toDevId: string,
    toTermId: string
  ) => {
    if (isEditBlocked()) return;
    const fromDev = project.devices.find(d => d.id === fromDevId);
    const toDev = project.devices.find(d => d.id === toDevId);
    if (!fromDev || !toDev) return;

    pushUndoSnapshot();
    playSound('wireConnect');

    const fromTerm = fromDev.terminals.find(t => t.id === fromTermId);
    const toTerm = toDev.terminals.find(t => t.id === toTermId);

    const newWires: ElectricalWire[] = [
      {
        id: `w_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        fromDeviceId: fromDevId,
        fromTerminalId: fromTermId,
        toDeviceId: toDevId,
        toTerminalId: toTermId,
        wireGauge: activeWireGauge,
        color: activeWireColor,
        lengthMeters: activeWireLength,
        conductorRole: inferConductorRole(fromTerm, toTerm)
      }
    ];

    // Filter out wires that already exist
    const nonDuplicates = newWires.filter(nw => 
      !project.wires.some(w => 
        (w.fromDeviceId === nw.fromDeviceId && w.fromTerminalId === nw.fromTerminalId && w.toDeviceId === nw.toDeviceId && w.toTerminalId === nw.toTerminalId) ||
        (w.fromDeviceId === nw.toDeviceId && w.fromTerminalId === nw.toTerminalId && w.toDeviceId === nw.fromDeviceId && w.toTerminalId === nw.fromTerminalId)
      )
    );

    if (nonDuplicates.length > 0) {
      setProject(prev => ({
        ...prev,
        wires: [...prev.wires, ...nonDuplicates]
      }));
    }
  };

  // Add new device from catalog (click)
  const handleAddComponent = (type: DeviceType) => {
    if (isEditBlocked()) return;
    pushUndoSnapshot();
    const newDev = createDeviceFromCatalog(type, 380 + Math.random() * 60, 240 + Math.random() * 60);
    playSound('place');
    setProject(prev => ({
      ...prev,
      devices: [...prev.devices, newDev]
    }));
    handleSelectDevice(newDev.id);
  };

  // Add new device dropped onto canvas (drag-and-drop)
  const handleDropDevice = (type: DeviceType, x: number, y: number) => {
    if (isEditBlocked()) return;
    pushUndoSnapshot();
    const newDev = createDeviceFromCatalog(type, Math.max(10, x), Math.max(10, y));
    playSound('place');
    setProject(prev => ({
      ...prev,
      devices: [...prev.devices, newDev]
    }));
    handleSelectDevice(newDev.id);
  };

  // Rotate device by 90 degrees clockwise
  const handleRotateDevice = (device: ElectricalDevice) => {
    if (isEditBlocked()) return;
    pushUndoSnapshot();
    playSound('rotate');
    setProject(prev => ({
      ...prev,
      devices: prev.devices.map(d => {
        if (d.id !== device.id) return d;
        const currentRot = d.rotation || 0;
        const nextRot = (currentRot + 90) % 360;
        return { ...d, rotation: nextRot };
      })
    }));
  };

  // Duplicate a device
  const handleDuplicateDevice = (device: ElectricalDevice) => {
    if (isEditBlocked()) return;
    pushUndoSnapshot();
    playSound('place');
    const newId = `${device.type}_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const cloned: ElectricalDevice = {
      ...JSON.parse(JSON.stringify(device)),
      id: newId,
      name: `${device.name} (Copy)`,
      x: device.x + 40,
      y: device.y + 40,
    };
    // A pasted copy starts unlocked and in its pristine (non-energized) state
    cloned.state = { ...cloned.state, locked: false };
    setProject(prev => ({
      ...prev,
      devices: [...prev.devices, cloned]
    }));
    handleSelectDevice(newId);
  };

  // Move devices & synchronize attached wire waypoints (pure helper so it can be applied to several devices at once)
  const applyDeviceMoves = (
    prev: ElectricalProject,
    moves: { id: string; x: number; y: number }[]
  ): ElectricalProject => {
    // Wire routes are stored untouched: WireRenderer re-anchors them to the terminals with 90-degree bends only
    let devices = prev.devices;
    const wires = prev.wires;

    for (const move of moves) {
      const dev = devices.find(d => d.id === move.id);
      if (!dev) continue;
      if (move.x === dev.x && move.y === dev.y) continue;

      devices = devices.map(d => (d.id === move.id ? { ...d, x: move.x, y: move.y } : d));
    }

    return { ...prev, devices, wires };
  };

  // Move device (drag) — locked while energized or when the device position is locked
  const handleUpdateDevicePosition = (id: string, x: number, y: number) => {
    if (isSimulating || isViewOnly) return;
    const dev = project.devices.find(d => d.id === id);
    if (!dev || dev.state.locked) return;
    if (x === dev.x && y === dev.y) return;
    setProject(prev => applyDeviceMoves(prev, [{ id, x, y }]));
  };

  // Move multiple selected devices together (wires follow automatically)
  const handleUpdateMultipleDevicePositions = (updates: { id: string; x: number; y: number }[]) => {
    if (isSimulating || isViewOnly || updates.length === 0) return;
    const filtered = updates.filter((u) => {
      const dev = project.devices.find((d) => d.id === u.id);
      return dev && !dev.state.locked && (dev.x !== u.x || dev.y !== u.y);
    });
    if (filtered.length === 0) return;
    setProject(prev => applyDeviceMoves(prev, filtered));
  };

  // Lock / unlock the selected device position (CAD tool)
  const handleToggleLockSelected = () => {
    if (isEditBlocked() || !selectedDeviceId) return;
    const targets = selectedGroupIds.length > 1 ? selectedGroupIds : [selectedDeviceId];
    const anyUnlocked = project.devices.some(d => targets.includes(d.id) && !d.state.locked);
    pushUndoSnapshot();
    playSound('click');
    setProject(prev => ({
      ...prev,
      devices: prev.devices.map(d =>
        targets.includes(d.id) ? { ...d, state: { ...d.state, locked: anyUnlocked } } : d
      ),
    }));
    showNotice(anyUnlocked ? 'Device position locked' : 'Device position unlocked');
  };

  // Align the multi-selection to its first-selected (anchor) device by centre line
  const handleAlign = (axis: 'horizontal' | 'vertical') => {
    if (isEditBlocked()) return;
    if (selectedGroupIds.length < 2) {
      showNotice('Shift+click two or more devices to align them');
      return;
    }
    const anchor = project.devices.find(d => d.id === selectedGroupIds[0]);
    if (!anchor) return;

    const moves = selectedGroupIds
      .slice(1)
      .map(id => project.devices.find(d => d.id === id))
      .filter((d): d is ElectricalDevice => !!d && !d.state.locked)
      .map(d =>
        axis === 'horizontal'
          // same row: match vertical centre
          ? { id: d.id, x: d.x, y: Math.round(anchor.y + anchor.height / 2 - d.height / 2) }
          // same column: match horizontal centre
          : { id: d.id, x: Math.round(anchor.x + anchor.width / 2 - d.width / 2), y: d.y }
      );

    if (moves.length === 0) {
      showNotice('Nothing to align — the other selected devices are locked');
      return;
    }
    pushUndoSnapshot();
    playSound('switch');
    setProject(prev => applyDeviceMoves(prev, moves));
  };

  // Update specific property on a device (e.g. ratedAmps, tripCurve, wattage)
  const DEVICE_SPEC_KEYS = ['productStandard', 'modelNumber', 'kaRating', 'mountingType', 'pecReference'];
  const handleUpdateDeviceProperty = (deviceId: string, key: string, value: any) => {
    if (isViewOnly) return;
    pushUndoSnapshot();
    playSound('switch');
    setProject(prev => ({
      ...prev,
      devices: prev.devices.map(d => {
        if (d.id !== deviceId) return d;
        // Datasheet fields live on the device itself, everything else in its state
        if (DEVICE_SPEC_KEYS.includes(key)) return { ...d, [key]: value };
        const updatedState = { ...d.state, [key]: value };
        let updatedName = d.name;
        if (key === 'ratedAmps' && d.type.includes('mcb')) {
          const poles = d.type === 'mcb_3p' ? '3P' : d.type === 'mcb_2p' ? '2P' : '1P';
          updatedName = `MCB ${poles} ${value}A`;
        }
        return {
          ...d,
          name: updatedName,
          state: updatedState
        };
      })
    }));
  };

  // Update specific property on a wire (e.g. gauge, color, length) — wiring edits are locked while energized
  const handleUpdateWireProperty = (wireId: string, updates: Partial<ElectricalWire>) => {
    if (isEditBlocked()) return;
    pushUndoSnapshot();
    setProject(prev => ({
      ...prev,
      wires: prev.wires.map(w => w.id === wireId ? { ...w, ...updates } : w)
    }));
  };

  // Apply the same change (colour, gauge / mm2, ...) to several wires as ONE undo step
  const handleUpdateWiresProperty = (wireIds: string[], updates: Partial<ElectricalWire>) => {
    if (isEditBlocked() || wireIds.length === 0) return;
    pushUndoSnapshot();
    setProject(prev => ({
      ...prev,
      wires: prev.wires.map(w => (wireIds.includes(w.id) ? { ...w, ...updates } : w)),
    }));
  };

  // Rewire one endpoint of an existing wire to another terminal without deleting/recreating it
  const handleRewireWire = (wireId: string, moveEnd: 'from' | 'to', newDeviceId: string, newTerminalId: string) => {
    if (isEditBlocked()) return;
    const wire = project.wires.find(w => w.id === wireId);
    if (!wire) return;
    const fixedDev = moveEnd === 'from' ? wire.toDeviceId : wire.fromDeviceId;
    const fixedTerm = moveEnd === 'from' ? wire.toTerminalId : wire.fromTerminalId;
    if (newDeviceId === fixedDev && newTerminalId === fixedTerm) return;
    pushUndoSnapshot();
    playSound('wireConnect');
    setProject(prev => ({
      ...prev,
      wires: prev.wires.map(w =>
        w.id === wireId
          ? {
              ...w,
              ...(moveEnd === 'from'
                ? { fromDeviceId: newDeviceId, fromTerminalId: newTerminalId }
                : { toDeviceId: newDeviceId, toTerminalId: newTerminalId }),
              waypoints: undefined,
            }
          : w
      ),
    }));
    setRewiringTarget(null);
    showNotice('Wire endpoint moved to new port');
  };

  const handleDeleteWire = (wireId: string) => {
    if (isEditBlocked()) return;
    pushUndoSnapshot();
    playSound('wireRemove');
    setProject(prev => ({
      ...prev,
      wires: prev.wires.filter(w => w.id !== wireId),
    }));
    if (selectedWireId === wireId) setSelectedWireId(null);
    setRewiringTarget(null);
    showNotice('Wire disconnected');
  };

  // Update wire path waypoints from interactive segment dragging
  const handleUpdateWireWaypoints = (wireId: string, waypoints: { x: number; y: number }[]) => {
    if (isSimulating || isViewOnly) return;
    setProject(prev => ({
      ...prev,
      wires: prev.wires.map(w => w.id === wireId ? { ...w, waypoints } : w)
    }));
  };

  // Merge a partial state patch into a live device (momentary push buttons, TOR dial/test/reset,
  // isolators, cutaway view). Works in both Edit and Simulation mode — it is operation, not wiring.
  const handlePatchDeviceState = useCallback((deviceId: string, patch: Record<string, any>) => {
    setProject(prev => ({
      ...prev,
      devices: prev.devices.map(d => (d.id === deviceId ? { ...d, state: { ...d.state, ...patch } } : d)),
    }));
  }, []);

  // Student rung-builder ladder lives on the project (exported / imported with it)
  const handleUpdateLadder = useCallback((rungs: LadderRung[]) => {
    if (isViewOnly) return;
    setProject(prev => ({ ...prev, ladder: rungs }));
  }, [isViewOnly]);

  // Toggle breaker or switch state
  const handleToggleDeviceState = (device: ElectricalDevice) => {
    playSound(deviceToggleSound(device.type));
    setProject(prev => ({
      ...prev,
      devices: prev.devices.map(d => d.id === device.id ? { ...device, state: { ...device.state } } : d)
    }));
  };

  // Delete selected wire or device(s)
  const handleDeleteSelected = () => {
    const doomedWires = selectedWireIds;
    const doomedDevs = selectedGroupIds.length > 0 ? selectedGroupIds : selectedDeviceId ? [selectedDeviceId] : [];
    if (doomedWires.length === 0 && doomedDevs.length === 0) return;
    if (isEditBlocked()) return;
    pushUndoSnapshot();
    playSound(doomedDevs.length > 0 ? 'remove' : 'wireRemove');
    setProject(prev => ({
      ...prev,
      devices: prev.devices.filter(d => !doomedDevs.includes(d.id)),
      wires: prev.wires.filter(
        w => !doomedWires.includes(w.id) && !doomedDevs.includes(w.fromDeviceId) && !doomedDevs.includes(w.toDeviceId)
      ),
    }));
    setSelectedWireIds([]);
    setSelectedDeviceId(null);
    setSelectedGroupIds([]);
  };

  // Global Keyboard Shortcuts (customizable keybinds + arrow-key device nudging)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // A function key cannot collide with typing, so F1 opens Help from inside text fields too
      if (matchesShortcutAction(e, 'panel.help') && (/^F\d+$/.test(getShortcutCombo('panel.help')) || !isEditableEventTarget(e.target))) {
        e.preventDefault();
        openHelp();
        return;
      }
      if (isEditableEventTarget(e.target)) return;

      if (matchesShortcutAction(e, 'panel.keybinds')) {
        e.preventDefault();
        setGuidePanel(null);
        settleWhatsNew(false);
        setIsKeybindsOpen((v) => !v);
        return;
      }

      // While KeybindsModal or a guide dialog is open, let it own keystrokes exclusively
      if (isKeybindsOpen || guidePanel) return;

      if (matchesShortcutAction(e, 'sound.toggle')) {
        e.preventDefault();
        showNotice(toggleSound() ? 'Sound effects off' : 'Sound effects on');
      } else if (matchesShortcutAction(e, 'sim.toggle')) {
        e.preventDefault();
        handleToggleSimulation();
      } else if (matchesShortcutAction(e, 'sim.reset')) {
        e.preventDefault();
        handleResetSimulation();
      } else if (matchesShortcutAction(e, 'panel.library')) {
        if (!isViewOnly) {
          e.preventDefault();
          setIsLibraryOpen((v) => !v);
        }
      } else if (matchesShortcutAction(e, 'panel.inspector')) {
        e.preventDefault();
        setIsHudOpen((v) => !v);
      } else if (matchesShortcutAction(e, 'panel.dmm')) {
        e.preventDefault();
        setDmmMode((v) => !v);
        setDmmProbeA(null);
        setRotationProbes([]);
        setDmmReadout(null);
      } else if (matchesShortcutAction(e, 'view.realistic')) {
        e.preventDefault();
        setViewMode('realistic');
      } else if (matchesShortcutAction(e, 'view.split')) {
        e.preventDefault();
        setViewMode('split');
      } else if (matchesShortcutAction(e, 'view.ladder')) {
        e.preventDefault();
        setViewMode('ladder');
      } else if (matchesShortcutAction(e, 'view.schematic')) {
        e.preventDefault();
        setViewMode('schematic');
      } else if (matchesShortcutAction(e, 'view.plc')) {
        e.preventDefault();
        setViewMode('plc');
      } else if (matchesShortcutAction(e, 'view.plan')) {
        e.preventDefault();
        setViewMode('plan');
      } else if (matchesShortcutAction(e, 'edit.undo')) {
        e.preventDefault();
        handleUndo();
      } else if (matchesShortcutAction(e, 'edit.redo')) {
        e.preventDefault();
        handleRedo();
      } else if (matchesShortcutAction(e, 'edit.selectAll') && (viewMode === 'realistic' || viewMode === 'split')) {
        e.preventDefault();
        const ids = project.devices.map((d) => d.id);
        setSelectedGroupIds(ids);
        setSelectedDeviceId(ids.length ? ids[ids.length - 1] : null);
        setSelectedWireIds(project.wires.map((w) => w.id));
      } else if (matchesShortcutAction(e, 'edit.deselect')) {
        setSelectedDeviceId(null);
        setSelectedGroupIds([]);
        setSelectedWireIds([]);
      } else if (matchesShortcutAction(e, 'edit.copy')) {
        if (selectedDeviceId) {
          const dev = project.devices.find((d) => d.id === selectedDeviceId);
          if (dev) {
            setClipboardDevice(JSON.parse(JSON.stringify(dev)));
          }
        }
      } else if (matchesShortcutAction(e, 'edit.paste')) {
        if (clipboardDevice) {
          e.preventDefault();
          handleDuplicateDevice(clipboardDevice);
        }
      } else if (matchesShortcutAction(e, 'edit.duplicate')) {
        if (selectedDeviceId) {
          const dev = project.devices.find((d) => d.id === selectedDeviceId);
          if (dev) {
            e.preventDefault();
            handleDuplicateDevice(dev);
          }
        }
      } else if (matchesShortcutAction(e, 'edit.rotate')) {
        if (selectedDeviceId) {
          const dev = project.devices.find((d) => d.id === selectedDeviceId);
          if (dev) {
            e.preventDefault();
            handleRotateDevice(dev);
          }
        }
      } else if (matchesShortcutAction(e, 'edit.lock')) {
        if (selectedDeviceId) {
          e.preventDefault();
          handleToggleLockSelected();
        }
      } else if (matchesShortcutAction(e, 'edit.inspect')) {
        if (selectedDeviceId || selectedWireIds.length > 0) {
          e.preventDefault();
          setInspectorOpen((v) => !v);
        }
      } else if (matchesShortcutAction(e, 'edit.delete')) {
        handleDeleteSelected();
      } else if (
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (viewMode === 'realistic' || viewMode === 'split')
      ) {
        const targets = selectedGroupIds.length > 0 ? selectedGroupIds : selectedDeviceId ? [selectedDeviceId] : [];
        if (targets.length === 0) return;
        e.preventDefault();
        if (isEditBlocked()) return;
        const step = e.shiftKey ? 1 : snapSize > 0 ? snapSize : 10;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const moves = targets
          .map((id) => project.devices.find((d) => d.id === id))
          .filter((d): d is ElectricalDevice => !!d && !d.state.locked)
          .map((d) => ({ id: d.id, x: Math.max(10, d.x + dx), y: Math.max(10, d.y + dy) }));
        if (moves.length === 0) {
          showNotice('Device position is locked — unlock it to move');
          return;
        }
        pushUndoSnapshot();
        setProject((prev) => applyDeviceMoves(prev, moves));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isKeybindsOpen,
    guidePanel,
    isSimulating,
    isViewOnly,
    selectedDeviceId,
    selectedGroupIds,
    selectedWireIds,
    clipboardDevice,
    project,
    undoStack,
    redoStack,
    viewMode,
    snapSize,
  ]);

  // Reset simulation: re-arm tripped breakers / RCDs and clear injected earth faults
  const handleResetSimulation = () => {
    playSound('breaker');
    setSparkFlash([]);
    setProject(prev => ({
      ...prev,
      devices: prev.devices.map(d => {
        const rearmed = replaceBlownFuse(resetTripState(d));
        return d.state.hasEarthFault ? { ...rearmed, state: { ...rearmed.state, hasEarthFault: false } } : rearmed;
      })
    }));
  };

  // Clear canvas
  const handleClearCanvas = () => {
    if (isEditBlocked()) return;
    if (window.confirm('Clear all devices and wires from the canvas?')) {
      pushUndoSnapshot();
      setProject(createBlankProject(standard));
      setSelectedDeviceId(null);
      setSelectedGroupIds([]);
      setSelectedWireId(null);
    }
  };

  // Save the project as a .wirewise file
  const handleSaveProject = () => {
    const blob = new Blob([serializeProjectFile(project, APP_VERSION)], { type: PROJECT_FILE_MIME });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = projectFileName(project.title, standard);
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Save a self-contained offline .html that opens the current wiring view-only
  const handleExportHtml = async () => {
    const exportProject: ElectricalProject = {
      ...project,
      devices: toEditModeDevices(project.devices),
    };
    const safeJson = JSON.stringify(exportProject).replace(/</g, '\\u003c');
    const fileBase = (exportProject.title || 'wirewise_wiring')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    const inlineScripts = Array.from(
      document.querySelectorAll(`script:not([src])${NOT_EMBEDDED_PROJECT}`)
    ).filter((s) => (s.textContent || '').trim().length > 200);

    let htmlDoc: string | null = null;

    const prepareClone = () => {
      const clone = document.documentElement.cloneNode(true) as HTMLElement;
      const root = clone.querySelector('#root');
      if (root) root.innerHTML = '';
      clone.querySelector(`#${EMBEDDED_PROJECT_ID}`)?.remove();
      clone.querySelector(`#${LEGACY_EMBEDDED_PROJECT_ID}`)?.remove();
      const titleEl = clone.querySelector('title');
      if (titleEl) titleEl.textContent = `WireWise - ${exportProject.title}`;
      const head = clone.querySelector('head') || clone;
      const dataScript = document.createElement('script');
      dataScript.id = EMBEDDED_PROJECT_ID;
      dataScript.type = 'application/json';
      dataScript.setAttribute(VIEW_ONLY_ATTRIBUTE, 'true');
      dataScript.textContent = safeJson;
      head.appendChild(dataScript);
      return clone;
    };

    // A hosted or desktop build loads its bundle from assets/ and has to inline it. The page's own inline
    // theme script is not the bundle, so it only counts when there is no external one.
    const extScript = document.querySelector<HTMLScriptElement>('script[src*="assets/"]');

    if (!extScript && inlineScripts.length > 0) {
      const clone = prepareClone();
      clone.querySelectorAll(`script:not([src])${NOT_EMBEDDED_PROJECT}`).forEach((s) => {
        if (s.textContent) {
          s.textContent = s.textContent.replace(/<\/(script)/gi, '<\\/$1');
        }
      });
      htmlDoc = `<!doctype html>\n${clone.outerHTML}`;
    } else {
      if (extScript?.src) {
        try {
          const clone = prepareClone();
          const links = Array.from(clone.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
          for (const link of links) {
            const origHref = link.getAttribute('href');
            if (!origHref) continue;
            const cssText = await fetch(new URL(origHref, window.location.href).href).then((r) => r.text());
            const styleEl = document.createElement('style');
            styleEl.textContent = cssText;
            link.replaceWith(styleEl);
          }
          const cloneScript = clone.querySelector<HTMLScriptElement>('script[src*="assets/"]');
          const jsText = await fetch(extScript.src).then((r) => r.text());
          if (cloneScript) {
            const inlineBundle = document.createElement('script');
            inlineBundle.textContent = jsText.replace(/<\/(script)/gi, '<\\/$1');
            cloneScript.remove();
            (clone.querySelector('body') || clone).appendChild(inlineBundle);
          }
          htmlDoc = `<!doctype html>\n${clone.outerHTML}`;
        } catch {
          htmlDoc = null;
        }
      }
    }

    if (!htmlDoc) {
      alert(
        'The view-only HTML could not be built here. It works in the web app, the Windows app and saved WireWise pages, not on the development server.'
      );
      return;
    }

    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileBase || 'wirewise_wiring'}_${standard}_view.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Show the file picker
  const handleOpenProject = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const isAllRearView = project.devices.some(
    d => (d.type === 'socket_duplex' || d.type === 'socket_schuko') && d.state.viewMode === 'rear'
  );

  const handleFlipAllOutlets = () => {
    // Flipping re-anchors outlet terminals, so it counts as a wiring edit
    if (isEditBlocked()) return;
    pushUndoSnapshot();
    playSound('click');
    const nextMode = isAllRearView ? 'front' : 'rear';
    setProject(prev => ({
      ...prev,
      devices: prev.devices.map(d => 
        (d.type === 'socket_duplex' || d.type === 'socket_schuko')
          ? { ...d, state: { ...d.state, viewMode: nextMode } }
          : d
      )
    }));
  };

  // Open a project from a share link (#share=...) once, through the same migration as a file import
  useEffect(() => {
    if (!isShareHash(window.location.hash)) return;
    decodeShare(window.location.hash)
      .then((imported) => {
        const p = imported as ElectricalProject;
        if (!p || !Array.isArray(p.devices) || !Array.isArray(p.wires)) throw new Error('Not a WireWise project');
        const migrated = migrateLegacyProject(p.devices, p.wires);
        setIsSimulating(false);
        setProject({ ...p, devices: toEditModeDevices(migrated.devices), wires: migrated.wires });
        if (p.codeStandard) setStandard(p.codeStandard);
        history.replaceState(null, '', window.location.pathname + window.location.search);
        showNotice('Project opened from a share link');
      })
      .catch((err) => {
        history.replaceState(null, '', window.location.pathname + window.location.search);
        alert(`Could not open the share link: ${err instanceof Error ? err.message : 'invalid link'}`);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Loads a .wirewise or older .json project. Opened projects always start de-energized in Edit Mode. */
  const openProject = (text: string, fileName: string) => {
    let loaded: ElectricalProject;
    try {
      loaded = parseProjectFile(text);
    } catch (err) {
      alert(`Could not open ${fileName}. ${err instanceof ProjectFileError ? err.message : 'The file could not be read.'}`);
      return;
    }
    pushUndoSnapshot();
    setIsSimulating(false);
    setSparkFlash([]);
    setProject(loaded);
    setStandard(loaded.codeStandard);
    setSelectedDeviceId(null);
    setSelectedGroupIds([]);
    setSelectedWireId(null);
    showNotice(`Opened ${fileName}`);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    file
      .text()
      .then((text) => openProject(text, file.name))
      .catch(() => alert(`Could not read ${file.name}.`));
  };

  // Desktop: a .wirewise file opened from Windows, at launch or while the app is already running
  const openFromDesktopRef = useRef<() => void>(() => {});
  openFromDesktopRef.current = () => {
    window.wirewiseDesktop
      ?.takeOpenedFile?.()
      .then((file) => {
        if (file) openProject(file.contents, file.name);
      })
      .catch(() => {});
  };
  useEffect(() => {
    const bridge = window.wirewiseDesktop;
    if (!bridge?.takeOpenedFile) return;
    const unsubscribe = bridge.onOpenFile?.(() => openFromDesktopRef.current());
    openFromDesktopRef.current();
    return () => unsubscribe?.();
  }, []);

  // Installed web app: a circuit file shared to WireWise from another app
  const openSharedRef = useRef(openProject);
  openSharedRef.current = openProject;
  useEffect(() => {
    if (!isSharedLaunch()) return;
    takeSharedFile()
      .then((file) => {
        if (file) openSharedRef.current(file.contents, file.name);
        else showNotice('The shared file could not be read. Use Open circuit file instead.', 5000);
      })
      .catch(() => showNotice('The shared file could not be read. Use Open circuit file instead.', 5000));
  }, []);

  // Load a Lab Lesson (always opens de-energized in Edit Mode; press ▶ Simulate to energize)
  const handleAddRecorderChannel = (channel: Omit<RecorderChannel, 'id'>) => {
    const id = `ch_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`;
    setProject((prev) => ({ ...prev, recorder: { v: 1, channels: [...(prev.recorder?.channels ?? []), { ...channel, id }] } }));
  };
  const handleRemoveRecorderChannel = (id: string) => {
    setProject((prev) => ({ ...prev, recorder: { v: 1, channels: (prev.recorder?.channels ?? []).filter((c) => c.id !== id) } }));
  };

  const handleSelectLab = (lab: LabLesson) => {
    pushUndoSnapshot();
    const loaded: ElectricalProject = JSON.parse(JSON.stringify(lab.project));
    loaded.devices = toEditModeDevices(loaded.devices);
    setIsSimulating(false);
    setSparkFlash([]);
    setProject(loaded);
    recorderRef.current.clear();
    if ((loaded.recorder?.channels.length ?? 0) > 0) setRecorderOpen(true);
    setCurvesOpen((loaded.curves?.chain.length ?? 0) > 0);
    setStandard(lab.project.codeStandard);
    setIsLabModalOpen(false);
    setIsLibraryOpen(false);
    setSelectedDeviceId(null);
    setSelectedGroupIds([]);
    setSelectedWireId(null);
    showNotice('Example loaded — press ▶ Simulate to energize the circuit');
  };

  // Focus and select device or wire when clicking violation in HUD
  const handleHighlightViolation = (viol: CodeViolation) => {
    playSound('click');
    if (viol.affectedDeviceId) {
      handleSelectDevice(viol.affectedDeviceId);
      setSelectedWireId(null);
      setInspectorOpen(true);
    } else if (viol.affectedWireId) {
      setSelectedWireId(viol.affectedWireId);
      setInspectorOpen(true);
      setSelectedDeviceId(null);
      setSelectedGroupIds([]);
    }
  };

  const selectedDevice = project.devices.find(d => d.id === selectedDeviceId) || null;
  const hasSelection = !!selectedDeviceId || selectedWireIds.length > 0;
  useEffect(() => {
    if (!hasSelection) setInspectorOpen(false);
  }, [hasSelection]);
  const multiWires = selectedWireIds.length > 1 ? project.wires.filter(w => selectedWireIds.includes(w.id)) : [];

  // Dual View right-pane switch (Ladder ⇄ SLD)
  const dualSwitch = (
    <div className="flex items-center bg-surface border border-border rounded-lg p-0.5 shadow-sm">
      {([
        { id: 'ladder', label: 'Ladder' },
        { id: 'sld', label: 'SLD' },
      ] as const).map(t => (
        <button
          key={t.id}
          onClick={() => setDualPane(t.id)}
          className={`px-2.5 h-6 rounded-md text-[11px] font-bold transition ${
            dualPane === t.id ? 'bg-ink text-surface' : 'text-ink-muted hover:text-ink'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
  const isLocked = isSimulating;

  // Blocked-edit notifications coming from the canvas
  const handleBlockedEdit = (reason: 'simulating' | 'locked-device') => {
    playSound('blocked');
    showNotice(reason === 'simulating' ? LOCKED_MESSAGE : 'Device position is locked — unlock it to move');
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-surface text-ink overflow-hidden font-sans">
      <input
        ref={fileInputRef}
        type="file"
        // Phones grey out extensions they do not know, so let them pick any file: opening checks it
        accept={isPhone ? undefined : PROJECT_FILE_ACCEPT}
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Top Application Bar (EduVolt CAD Ribbon) */}
      <TopNavBar
        standard={standard}
        onStandardChange={handleStandardChange}
        gridVoltage={project.gridVoltage}
        gridFrequency={project.gridFrequency}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        isCompliant={report.isCompliant}
        trippedCount={trippedCount}
        activeLabTitle={project.title}
        onOpenLabs={() => setIsLabModalOpen(true)}
        onResetSimulation={handleResetSimulation}
        onClearCanvas={handleClearCanvas}
        onSaveProject={handleSaveProject}
        onExportHtml={handleExportHtml}
        onOpenProject={handleOpenProject}
        onFlipAllOutlets={handleFlipAllOutlets}
        isAllRearView={isAllRearView}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        isSimulating={isSimulating}
        onToggleSimulation={handleToggleSimulation}
        isLibraryOpen={isLibraryOpen}
        onToggleLibrary={() => setIsLibraryOpen(v => !v)}
        dmmMode={dmmMode}
        onToggleDmmMode={() => {
          setDmmMode(v => !v);
          setDmmProbeA(null);
          setRotationProbes([]);
          setDmmReadout(null);
        }}
        isHudOpen={isHudOpen}
        onToggleHud={() => setIsHudOpen(v => !v)}
        hasSelectedDevice={!!selectedDeviceId}
        isSelectedLocked={!!selectedDevice?.state.locked}
        onToggleLockSelected={handleToggleLockSelected}
        canAlign={selectedGroupIds.length >= 2}
        onAlignHorizontal={() => handleAlign('horizontal')}
        onAlignVertical={() => handleAlign('vertical')}
        isViewOnly={isViewOnly}
        troubleshootMode={troubleshoot}
        onToggleTroubleshoot={() => setTroubleshoot((v) => !v)}
        recorderOpen={recorderOpen}
        onToggleRecorder={() => setRecorderOpen((v) => !v)}
        curvesOpen={curvesOpen}
        onToggleCurves={() => setCurvesOpen((v) => !v)}
        faultLevelsOn={!!project.shortCircuit?.enabled}
        onToggleFaultLevels={() =>
          setProject((prev) => ({
            ...prev,
            shortCircuit: prev.shortCircuit
              ? { ...prev.shortCircuit, enabled: !prev.shortCircuit.enabled }
              : { ...DEFAULT_SHORT_CIRCUIT },
          }))
        }
        onOpenReports={() => {
          setReportsInitialTab(undefined);
          setReportsOpen(true);
        }}
        onOpenSafeIsolation={() => {
          setReportsInitialTab('isolation');
          setReportsOpen(true);
        }}
        appVersion={desktopVersion}
        onCheckForUpdates={
          window.wirewiseDesktop
            ? () => {
                window.wirewiseDesktop?.checkForUpdates();
              }
            : undefined
        }
        onOpenKeybinds={() => setIsKeybindsOpen(true)}
        onOpenHelp={openHelp}
        onRestartWalkthrough={isViewOnly ? undefined : restartWalkthrough}
        onOpenUpdateLogs={openUpdateLogs}
        onOpenReferences={() => openReferences()}
        hasUnreadNotes={unreadNotes}
      />

      {/* Desktop App Online Update Notification Banner (held back until What's New is closed) */}
      <UpdateBanner
        status={guidePanel?.kind === 'whats-new' ? null : updateStatus}
        currentVersion={desktopVersion}
        onDownload={() => {
          window.wirewiseDesktop?.downloadUpdate();
        }}
        onInstall={() => {
          window.wirewiseDesktop?.installUpdate();
        }}
        onDismiss={() => setUpdateStatus(null)}
      />

      {/* Conductor & Cable Tool Ribbon Dock (hidden in phone view-only mode) */}
      {!isViewOnly && (
        <ConductorToolDock
          standard={standard}
          activeWireColor={activeWireColor}
          activeWireGauge={activeWireGauge}
          activeWireLength={activeWireLength}
          onSelectWireColor={setActiveWireColor}
          onSelectWireGauge={setActiveWireGauge}
          onSelectWireLength={setActiveWireLength}
          isLocked={isLocked}
        />
      )}

      {/* Main Workspace Body */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Floating Hierarchical Component Library */}
        <ComponentDrawer
          isOpen={isLibraryOpen && !isViewOnly}
          onClose={() => setIsLibraryOpen(false)}
          onAddComponent={handleAddComponent}
          isLocked={isLocked}
        />

        {/* Center Canvas Area (Supports Realistic, Schematic, or Split Dual-View) */}
        <main className="flex-1 flex overflow-hidden relative">
          {/* Interactive Device & Conductor Inspector Panel */}
          <DevicePropertiesPanel
            process={project.process}
            onUpdateProcess={(patch) => { if (!isViewOnly) setProject((prev) => ({ ...prev, process: { ...(prev.process || DEFAULT_PROCESS), ...patch } })); }}
            device={inspectorOpen && multiWires.length === 0 ? selectedDevice : null}
            wire={inspectorOpen && multiWires.length === 0 ? project.wires.find(w => w.id === selectedWireId) || null : null}
            wires={inspectorOpen ? multiWires : []}
            groupDeviceCount={selectedGroupIds.length}
            onUpdateWiresProperty={handleUpdateWiresProperty}
            devices={project.devices}
            standard={standard}
            onUpdateDeviceProperty={handleUpdateDeviceProperty}
            onUpdateWireProperty={handleUpdateWireProperty}
            onDeleteSelected={handleDeleteSelected}
            onRotateDevice={handleRotateDevice}
            onDuplicateDevice={handleDuplicateDevice}
            onPatchDeviceState={handlePatchDeviceState}
            onRequestRewire={(wireId, moveEnd) => {
              if (!isEditBlocked()) setRewiringTarget({ wireId, moveEnd });
            }}
            onDisconnectWire={handleDeleteWire}
            onClose={() => {
              setInspectorOpen(false);
            }}
            isLibraryOpen={isLibraryOpen && !isViewOnly}
            faultKa={faultLevels && selectedDevice ? (faultLevels.byDevice[selectedDevice.id]?.ik ?? null) : null}
            readOnly={isViewOnly}
          />

          {viewMode === 'realistic' && (
            <WiringCanvas
              devices={project.devices}
              wires={project.wires}
              solved={solved}
              standard={standard}
              activeWireColor={activeWireColor}
              selectedDeviceId={selectedDeviceId}
              selectedDeviceIds={selectedGroupIds}
              selectedWireId={selectedWireId}
              selectedWireIds={selectedWireIds}
              onMarqueeSelect={handleMarqueeSelect}
              onOpenInspector={() => setInspectorOpen(true)}
              isSimulating={isSimulating}
              isViewOnly={isViewOnly}
              emptyState={viewerEmptyState}
              snapSize={snapSize}
              onBlockedEdit={handleBlockedEdit}
              onSelectDevice={handleSelectDevice}
              onSelectWire={handleSelectWire}
              onUpdateDevicePosition={handleUpdateDevicePosition}
              onUpdateMultipleDevicePositions={handleUpdateMultipleDevicePositions}
              dmmMode={dmmMode}
              dmmReadout={dmmReadout}
              instrument={instrument}
              onSelectInstrument={handleSelectInstrument}
              meggerVolts={meggerVolts}
              onMeggerVolts={setMeggerVolts}
              onDmmClampWire={handleDmmClampWire}
              onDmmProbeTerminal={handleDmmProbeTerminal}
              onConnectWire={handleConnectWire}
              rewiringTarget={rewiringTarget}
              onSetRewiringTarget={setRewiringTarget}
              onRewireWire={handleRewireWire}
              onDeleteWire={handleDeleteWire}
              onToggleDeviceState={handleToggleDeviceState}
              onPatchDeviceState={handlePatchDeviceState}
              highlightDeviceIds={[hoverDeviceId, flashDeviceId].filter((x): x is string => !!x)}
              onUpdateWireWaypoints={handleUpdateWireWaypoints}
              onDropDevice={handleDropDevice}
              onRotateDevice={handleRotateDevice}
              onDuplicateDevice={handleDuplicateDevice}
              onDeleteDevice={handleDeleteSelected}
              fitKey={`${project.id}-realistic`}
              insetLeft={isLibraryOpen && !isViewOnly ? 336 : 0}
              deviceBadges={faultBadges}
            />
          )}

          {viewMode === 'schematic' && renderSingleLine()}

          {viewMode === 'plan' && (
            <PlanView project={project} onChange={(fn) => { if (!isViewOnly) setProject(fn); }} />
          )}

          {viewMode === 'plc' && (
            <PlcEditor
              devices={project.devices}
              selectedDeviceId={selectedDeviceId}
              isSimulating={isSimulating}
              onPatchDeviceState={handlePatchDeviceState}
              readOnly={isViewOnly}
            />
          )}

          {viewMode === 'ladder' && (
            <LadderCanvas
              key={`ladder-full-${project.id}`}
              devices={project.devices}
              wires={project.wires}
              solved={solved}
              isSimulating={isSimulating}
              ladder={project.ladder}
              targetLadder={project.targetLadder}
              onUpdateLadder={handleUpdateLadder}
              selectedDeviceId={selectedDeviceId}
              onSelectDevice={() => {}}
              onPatchDeviceState={handlePatchDeviceState}
            />
          )}

          {viewMode === 'split' && (
            // Phones stack the two panes: side by side they are too narrow to read
            <div className={`w-full h-full grid divide-border ${isPhone ? 'grid-rows-2 divide-y' : 'grid-cols-2 divide-x'}`}>
              <div className="w-full h-full relative">
                <WiringCanvas
                  devices={project.devices}
                  wires={project.wires}
                  solved={solved}
                  standard={standard}
                  activeWireColor={activeWireColor}
                  selectedDeviceId={selectedDeviceId}
                  selectedDeviceIds={selectedGroupIds}
                  selectedWireId={selectedWireId}
                  selectedWireIds={selectedWireIds}
                  onMarqueeSelect={handleMarqueeSelect}
                  onOpenInspector={() => setInspectorOpen(true)}
                  isSimulating={isSimulating}
                  isViewOnly={isViewOnly}
                  emptyState={viewerEmptyState}
                  snapSize={snapSize}
                  onBlockedEdit={handleBlockedEdit}
                  onSelectDevice={handleSelectDevice}
                  onSelectWire={handleSelectWire}
                  onUpdateDevicePosition={handleUpdateDevicePosition}
                  onUpdateMultipleDevicePositions={handleUpdateMultipleDevicePositions}
                  dmmMode={dmmMode}
                  dmmReadout={dmmReadout}
                  instrument={instrument}
                  onSelectInstrument={handleSelectInstrument}
                  meggerVolts={meggerVolts}
                  onMeggerVolts={setMeggerVolts}
                  onDmmClampWire={handleDmmClampWire}
                  onDmmProbeTerminal={handleDmmProbeTerminal}
                  onConnectWire={handleConnectWire}
                  rewiringTarget={rewiringTarget}
                  onSetRewiringTarget={setRewiringTarget}
                  onRewireWire={handleRewireWire}
                  onDeleteWire={handleDeleteWire}
                  onToggleDeviceState={handleToggleDeviceState}
                  onPatchDeviceState={handlePatchDeviceState}
                  highlightDeviceIds={[hoverDeviceId, flashDeviceId].filter((x): x is string => !!x)}
                  onUpdateWireWaypoints={handleUpdateWireWaypoints}
                  onDropDevice={handleDropDevice}
                  onRotateDevice={handleRotateDevice}
                  onDuplicateDevice={handleDuplicateDevice}
                  onDeleteDevice={handleDeleteSelected}
                  fitKey={`${project.id}-split`}
                  insetLeft={isLibraryOpen && !isViewOnly ? 336 : 0}
                  deviceBadges={faultBadges}
                />
              </div>
              <div className="w-full h-full relative flex flex-col">
                {dualPane === 'sld' && <div className="absolute bottom-3 right-3 z-20">{dualSwitch}</div>}
                {dualPane === 'ladder' ? (
                  <LadderCanvas
                    key={`ladder-dual-${project.id}`}
                    compact
                    devices={project.devices}
                    wires={project.wires}
                    solved={solved}
                    isSimulating={isSimulating}
                    ladder={project.ladder}
                    targetLadder={project.targetLadder}
                    onUpdateLadder={handleUpdateLadder}
                    selectedDeviceId={selectedDeviceId}
                    onSelectDevice={(id) => flashDevice(id)}
                    onPatchDeviceState={handlePatchDeviceState}
                    onHoverDevice={setHoverDeviceId}
                    headerRight={dualSwitch}
                  />
                ) : (
                  renderSingleLine()
                )}
              </div>
            </div>
          )}
        </main>

        {/* Right Code Inspector & Engineering HUD */}
        {isHudOpen && (
          <div className={isPhone ? 'absolute inset-0 z-30 flex' : 'contents'}>
            <CodeInspectorHUD
              report={report}
              solved={solved}
              isSimulating={isSimulating}
              isViewOnly={isViewOnly}
              onClose={isPhone ? () => setIsHudOpen(false) : undefined}
              onResetSimulation={handleResetSimulation}
              onHighlightViolation={(violation) => {
                handleHighlightViolation(violation);
                // On a phone the panel hides the circuit: close it to show the highlighted part
                if (isPhone) setIsHudOpen(false);
              }}
              onOpenReference={openReferences}
              troubleshoot={troubleshoot ? {
                symptom: scenario?.symptom || ((project.faults?.length ?? 0) > 0 ? 'Something is wrong with this circuit.' : 'No faults loaded yet: open the Troubleshoot panel.'),
                found: diag.found.length,
                total: project.faults?.length ?? 0,
              } : undefined}
            />
          </div>
        )}

        {troubleshoot && (
          <TroubleshootPanel
            project={project}
            selectedDeviceId={selectedDeviceId}
            diag={diag}
            onDiag={setDiag}
            scenario={scenario}
            onScenario={setScenario}
            onFaults={handleFaults}
            onFlashDevice={(id) => flashDevice(id)}
            onClose={() => setTroubleshoot(false)}
          />
        )}

        {/* CAD Notice Toast */}
        {notice && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 bg-ink/90 text-surface text-xs font-semibold px-4 py-2 rounded-full shadow-lg border border-border-strong/60 backdrop-blur-sm pointer-events-none animate-in fade-in zoom-in-95 duration-150">
            {notice}
          </div>
        )}
      </div>

      {recorderOpen && (
        <RecorderPanel
          recorder={recorderRef.current}
          version={recVersion}
          channels={recChannels}
          selectedDevice={selectedDevice}
          selectedWireId={selectedWireId}
          isSimulating={isSimulating}
          paused={recPaused}
          onAddChannel={handleAddRecorderChannel}
          onRemoveChannel={handleRemoveRecorderChannel}
          onClear={() => {
            recorderRef.current.clear();
            setRecVersion((v) => v + 1);
          }}
          onTogglePause={() => {
            recorderRef.current.paused = !recorderRef.current.paused;
            setRecPaused(recorderRef.current.paused);
          }}
          onClose={() => setRecorderOpen(false)}
        />
      )}

      {project.shortCircuit?.enabled && faultLevels && (
        <FaultLevelsPanel
          settings={project.shortCircuit}
          levels={faultLevels}
          devices={project.devices}
          onChange={(next) => setProject((prev) => ({ ...prev, shortCircuit: next }))}
          onSelectDevice={(id) => handleSelectDevice(id)}
          onClose={() => setProject((prev) => ({ ...prev, shortCircuit: prev.shortCircuit ? { ...prev.shortCircuit, enabled: false } : undefined }))}
          isLibraryOpen={isLibraryOpen}
        />
      )}

      {reportsOpen && <ReportsPanel project={project} initialTab={reportsInitialTab} onChange={(fn) => { if (isViewOnly) showNotice('View-only: changes here are not applied.'); else setProject(fn); }} onClose={() => setReportsOpen(false)} energy={{ ledger: energyRef.current, version: energyVersion, reset: () => { energyRef.current = emptyLedger(); setEnergyVersion((v) => v + 1); } }} isSimulating={isSimulating} inspectorErrors={report.violations.filter((v) => v.severity === 'error').length} />}

      {curvesOpen && (
        <CurvesPanel
          devices={project.devices}
          wires={project.wires}
          solved={solved}
          standard={standard}
          isSimulating={isSimulating}
          selectedDeviceId={selectedDeviceId}
          selectedWireId={selectedWireId}
          curves={project.curves}
          onChange={(next) => setProject((prev) => ({ ...prev, curves: next }))}
          onClose={() => setCurvesOpen(false)}
        />
      )}

      {/* Bottom CAD Status Bar */}
      <StatusBar
        compact={isPhone}
        standard={standard}
        gridVoltage={project.gridVoltage}
        gridFrequency={project.gridFrequency}
        isSimulating={isSimulating}
        snapSize={snapSize}
        onSnapChange={setSnapSize}
        totalWatts={report.totalConnectedWatts}
        totalAmps={report.totalCurrentAmps}
        troubleshootMode={troubleshoot}
        onToggleTroubleshoot={isViewOnly ? undefined : () => setTroubleshoot((v) => !v)}
        recorderOpen={recorderOpen}
        onToggleRecorder={() => setRecorderOpen((v) => !v)}
        curvesOpen={curvesOpen}
        onOpenReports={() => setReportsOpen(true)}
        faultLevelsOn={!!project.shortCircuit?.enabled}
        onToggleFaultLevels={() => setProject((prev) => ({ ...prev, shortCircuit: prev.shortCircuit ? { ...prev.shortCircuit, enabled: !prev.shortCircuit.enabled } : { ...DEFAULT_SHORT_CIRCUIT } }))}
        onToggleCurves={() => setCurvesOpen((v) => !v)}
        onOpenKeybinds={() => setIsKeybindsOpen(true)}
      />

      {/* First-run walkthrough: hidden on phones and while a dialog is open */}
      {walkthroughStep !== null && !isViewOnly && !guidePanel && !isKeybindsOpen && !isLabModalOpen && !reportsOpen && (
        <Walkthrough
          step={walkthroughStep}
          layout={breakpoint === 'desktop' ? 'desktop' : 'tablet'}
          deviceCount={project.devices.length}
          onStepChange={setWalkthroughStep}
          onClose={closeWalkthrough}
          onAction={handleTourAction}
        />
      )}

      {guidePanel?.kind === 'help' && (
        <HelpPanel
          layout={breakpoint}
          section={guidePanel.section}
          onSectionChange={(section) => setGuidePanel({ kind: 'help', section })}
          onClose={() => setGuidePanel(null)}
          onRestartWalkthrough={isViewOnly ? undefined : restartWalkthrough}
          onOpenShortcuts={() => {
            setGuidePanel(null);
            setIsKeybindsOpen(true);
          }}
        />
      )}

      {guidePanel?.kind === 'references' && (
        <ReferencesPanel layout={breakpoint} standard={standard} target={guidePanel.target} onClose={() => setGuidePanel(null)} />
      )}

      {guidePanel?.kind === 'whats-new' && CURRENT_RELEASE && (
        <WhatsNewModal
          release={CURRENT_RELEASE}
          touch={breakpoint !== 'desktop'}
          onDismiss={(reason) => {
            // Esc or a click outside leaves a dot on Help until Update Logs is opened
            settleWhatsNew(reason === 'escape' || reason === 'scrim');
            setGuidePanel(null);
          }}
          onViewAll={openUpdateLogs}
        />
      )}

      {guidePanel?.kind === 'updates' && <UpdateLogsModal touch={breakpoint !== 'desktop'} onClose={() => setGuidePanel(null)} />}

      {/* Keyboard Shortcuts / Keybinds Editor Modal */}
      <KeybindsModal
        isOpen={isKeybindsOpen}
        onClose={() => setIsKeybindsOpen(false)}
      />

      {/* Guided Labs & Scenarios Modal */}
      <LabSelectorModal
        isOpen={isLabModalOpen}
        onClose={() => setIsLabModalOpen(false)}
        onSelectLab={handleSelectLab}
        onSelectBlank={isViewOnly ? undefined : () => {
          setProject(createBlankProject(standard));
          setIsLabModalOpen(false);
        }}
      />
    </div>
  );
};
