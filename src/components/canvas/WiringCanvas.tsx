import React, { useMemo, useRef, useState } from 'react';
import { ElectricalDevice, ElectricalWire, DeviceTerminal, CodeStandard, DeviceType } from '../../types/electrical';
import { DeviceRenderer } from '../devices/DeviceRenderer';
import { TerminalHighlightContext, HighlightedEndpointInfo } from '../devices/TerminalContext';
import { WireRenderer } from './WireRenderer';
import { calculateOrthogonalPath, computeWireRoute, generateSvgPath, Point, getDeviceTerminalPosition } from '../../core/wireRouter';
import { SolvedCircuit } from '../../core/circuitSolver';
import { cadStatus } from '../../utils/cadStatusStore';
import { conductorColor } from '../../styles/conductors';
import { useCanvasNavigation } from '../../hooks/useCanvasNavigation';
import { CanvasNavHud } from './CanvasNavHud';
import { isEditableEventTarget, matchesShortcutAction } from '../../utils/shortcuts';

interface WiringCanvasProps {
  devices: ElectricalDevice[];
  wires: ElectricalWire[];
  solved: SolvedCircuit;
  standard: CodeStandard;
  activeWireColor: string;
  selectedDeviceId: string | null;
  /** Additional Shift+click multi-selection (ordered, first = alignment anchor) */
  selectedDeviceIds?: string[];
  selectedWireId: string | null;
  /** Every selected wire (marquee / Shift+click); selectedWireId is the primary one */
  selectedWireIds?: string[];
  /** Grid energized: dragging, wiring and structural edits are locked */
  isSimulating?: boolean;
  /** Grid snap in px (0 = OFF) */
  snapSize?: number;
  /** Called when the user attempts an edit that is currently locked */
  onBlockedEdit?: (reason: 'simulating' | 'locked-device') => void;
  onSelectDevice: (id: string | null, additive?: boolean) => void;
  onSelectWire: (wire: ElectricalWire | null, additive?: boolean) => void;
  /** Rubber-band selection finished: devices + wires inside the box */
  onMarqueeSelect?: (deviceIds: string[], wireIds: string[], additive: boolean) => void;
  /** Double-click on a device or wire: show the inspector */
  onOpenInspector?: () => void;
  onUpdateDevicePosition: (id: string, x: number, y: number) => void;
  onUpdateMultipleDevicePositions?: (updates: { id: string; x: number; y: number }[]) => void;
  onConnectWire: (fromDevId: string, fromTermId: string, toDevId: string, toTermId: string) => void;
  rewiringTarget?: { wireId: string; moveEnd: 'from' | 'to' } | null;
  onSetRewiringTarget?: (target: { wireId: string; moveEnd: 'from' | 'to' } | null) => void;
  onRewireWire?: (wireId: string, moveEnd: 'from' | 'to', newDeviceId: string, newTerminalId: string) => void;
  onDeleteWire?: (wireId: string) => void;
  onToggleDeviceState: (device: ElectricalDevice) => void;
  /** Merge a partial state patch into a device (momentary push buttons, dials, view toggles) */
  onPatchDeviceState?: (deviceId: string, patch: Record<string, any>) => void;
  /** Device ids to glow-highlight (e.g. hovered ladder symbol) */
  highlightDeviceIds?: string[];
  onUpdateWireWaypoints?: (wireId: string, waypoints: Point[]) => void;
  onDropDevice?: (type: DeviceType, x: number, y: number) => void;
  onRotateDevice?: (device: ElectricalDevice) => void;
  onDuplicateDevice?: (device: ElectricalDevice) => void;
  onDeleteDevice?: (device: ElectricalDevice) => void;
  /** Changing this value re-fits the camera to the drawing (e.g. when a lab is loaded) */
  fitKey?: string;
  /** Pixels on the left covered by floating panels (kept clear when fitting) */
  insetLeft?: number;
  /** Small text badges drawn on devices (fault levels overlay) */
  deviceBadges?: Record<string, { text: string; tone: 'error' | 'warning' | 'ok' }>;
  /** Digital Multimeter / Clamp Meter mode */
  dmmMode?: boolean;
  onDmmProbeTerminal?: (deviceId: string, terminalId: string) => void;
  onDmmClampWire?: (wireId: string) => void;
  /** Which test instrument the probes act as, and the insulation tester's test voltage */
  instrument?: 'dmm' | 'megger' | 'earth' | 'rotation' | 'continuity';
  onSelectInstrument?: (id: 'dmm' | 'megger' | 'earth' | 'rotation' | 'continuity') => void;
  meggerVolts?: 250 | 500 | 1000;
  onMeggerVolts?: (v: 250 | 500 | 1000) => void;
  dmmReadout?: {
    mode: 'voltage' | 'clamp' | 'idle' | 'test';
    primary: string;
    secondary?: string;
    label?: string;
    probeA?: { deviceId: string; terminalId: string };
    probeB?: { deviceId: string; terminalId: string };
  } | null;
  /** View-only phone mode: allows pan/zoom and simulation/probing, blocks all edits */
  isViewOnly?: boolean;
  /** Replaces the editing instructions on an empty workbench */
  emptyState?: React.ReactNode;
}

export const WiringCanvas: React.FC<WiringCanvasProps> = ({
  devices,
  wires,
  solved,
  standard,
  activeWireColor,
  selectedDeviceId,
  selectedDeviceIds = [],
  selectedWireId,
  selectedWireIds = [],
  isSimulating = false,
  snapSize = 10,
  onBlockedEdit,
  onSelectDevice,
  onSelectWire,
  onMarqueeSelect,
  onOpenInspector,
  onUpdateDevicePosition,
  onUpdateMultipleDevicePositions,
  onConnectWire,
  rewiringTarget = null,
  onSetRewiringTarget,
  onRewireWire,
  onDeleteWire,
  onToggleDeviceState,
  onPatchDeviceState,
  highlightDeviceIds = [],
  onUpdateWireWaypoints,
  onDropDevice,
  onRotateDevice,
  onDuplicateDevice,
  onDeleteDevice,
  fitKey,
  insetLeft = 0,
  deviceBadges,
  dmmMode = false,
  onDmmProbeTerminal,
  onDmmClampWire,
  dmmReadout = null,
  instrument = 'dmm',
  onSelectInstrument,
  meggerVolts = 500,
  onMeggerVolts,
  isViewOnly = false,
  emptyState,
}) => {
  const getFitBounds = React.useCallback(() => {
    if (devices.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const d of devices) {
      minX = Math.min(minX, d.x);
      minY = Math.min(minY, d.y);
      maxX = Math.max(maxX, d.x + d.width);
      maxY = Math.max(maxY, d.y + d.height);
    }
    for (const w of wires) {
      for (const p of w.waypoints || []) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    }
    return { minX, minY, maxX, maxY };
  }, [devices, wires]);

  const handleZoomStatus = React.useCallback((z: number) => {
    cadStatus.set({ zoom: z });
  }, []);

  const nav = useCanvasNavigation({
    minZoom: 0.25,
    maxZoom: 2.5,
    initialZoom: 1.0,
    insetLeft,
    allowSingleTouchPan: isViewOnly,
    getFitBounds,
    fitKey,
    onZoomChange: handleZoomStatus,
  });

  const { containerRef, zoom, pan, isPanning, isSpacePressed, toolMode } = nav;

  // Snap helpers (snapSize 0 = OFF → whole-pixel precision)
  const snapValue = (v: number) => (snapSize > 0 ? Math.round(v / snapSize) * snapSize : Math.round(v));
  const waypointSnap = snapSize > 0 ? 5 : 1;

  // HTML5 Drag and Drop from Component Library
  const handleDragOver = (e: React.DragEvent) => {
    if (isViewOnly) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (isViewOnly) return;
    const type = e.dataTransfer.getData('application/wirewise-device') as DeviceType;
    if (type && onDropDevice && containerRef.current) {
      const world = nav.toWorld(e.clientX, e.clientY);
      onDropDevice(type, snapValue(world.x), snapValue(world.y));
    }
  };

  // Dragging device state
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number; additive: boolean } | null>(null);
  const marqueeRef = useRef<typeof marquee>(null);
  const [draggingDevId, setDraggingDevId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<Point>({ x: 0, y: 0 });
  const groupDragRef = useRef<{ anchorId: string; anchorStart: Point; members: { id: string; x: number; y: number }[] } | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ x?: number; y?: number; dinLabel?: boolean } | null>(null);
  // A drag gesture that is not allowed (energized grid / locked device): we only toast once it actually moves
  const blockedDragRef = useRef<{ x: number; y: number; reason: 'simulating' | 'locked-device'; notified: boolean } | null>(null);

  // Dragging wire segment state
  const [draggingSegment, setDraggingSegment] = useState<{
    wireId: string;
    segmentIndex: number;
    isHorizontal: boolean;
    startMouse: Point;
    initialWaypoints: Point[];
  } | null>(null);

  // Terminal wiring connection state
  const [wiringStart, setWiringStart] = useState<{ dev: ElectricalDevice; term: DeviceTerminal } | null>(null);
  const [portMenu, setPortMenu] = useState<{
    deviceId: string;
    terminalId: string;
    x: number;
    y: number;
  } | null>(null);
  const [mousePos, setMousePos] = useState<Point>({ x: 0, y: 0 });
  const [hoveredTerminalId, setHoveredTerminalId] = useState<string | null>(null);

  // Keyboard listener (customizable deselect/cancel key for wiring, rewire, port menu)
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableEventTarget(e.target)) return;
      if (matchesShortcutAction(e, 'edit.deselect')) {
        if (wiringStart) setWiringStart(null);
        if (rewiringTarget) onSetRewiringTarget?.(null);
        if (portMenu) setPortMenu(null);
        onSelectDevice(null);
        onSelectWire(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [wiringStart, rewiringTarget, portMenu, onSetRewiringTarget, onSelectDevice, onSelectWire]);

  React.useEffect(() => {
    cadStatus.set({ wiring: !!wiringStart });
  }, [wiringStart]);

  React.useEffect(() => {
    return () => cadStatus.set({ wiring: false });
  }, []);

  // Energizing the grid cancels any half-drawn conductor
  React.useEffect(() => {
    if (isSimulating) setWiringStart(null);
  }, [isSimulating]);

  // Convert client mouse event to SVG workspace coordinates
  const getSvgCoordinates = (e: React.MouseEvent): Point => {
    if (!containerRef.current) return { x: 0, y: 0 };
    const rect = containerRef.current.getBoundingClientRect();
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;

    return {
      x: (rawX - pan.x) / zoom,
      y: (rawY - pan.y) / zoom,
    };
  };

  const handleDeviceMouseDown = (device: ElectricalDevice, e: React.MouseEvent) => {
    if (toolMode === 'pan' || isSpacePressed || e.button === 1 || e.button === 2 || e.altKey) {
      return;
    }
    e.stopPropagation();

    // Shift+click builds a multi-selection (used by Align H / Align V / Group Drag)
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      onSelectDevice(device.id, true);
      onSelectWire(null);
      return;
    }

    const isInMultiGroup = selectedDeviceIds.length > 1 && selectedDeviceIds.includes(device.id);
    if (!isInMultiGroup) {
      onSelectDevice(device.id);
    }
    onSelectWire(null);

    if (isViewOnly) return;

    const coords = getSvgCoordinates(e);

    // Dragging is locked while energized or when the device position is locked.
    // We still allow the click through so switches / breakers / pushbuttons keep working.
    if (isSimulating || device.state.locked) {
      blockedDragRef.current = {
        x: coords.x,
        y: coords.y,
        reason: isSimulating ? 'simulating' : 'locked-device',
        notified: false,
      };
      return;
    }

    if (isInMultiGroup) {
      const members = devices
        .filter((d) => selectedDeviceIds.includes(d.id) && !d.state.locked)
        .map((d) => ({ id: d.id, x: d.x, y: d.y }));
      groupDragRef.current = {
        anchorId: device.id,
        anchorStart: { x: device.x, y: device.y },
        members,
      };
    } else {
      groupDragRef.current = null;
    }

    setDraggingDevId(device.id);
    setDragOffset({
      x: coords.x - device.x,
      y: coords.y - device.y,
    });
  };

  const handleTerminalMouseDown = (device: ElectricalDevice, terminal: DeviceTerminal, e: React.MouseEvent) => {
    if (toolMode === 'pan' || isSpacePressed || e.button === 1 || e.altKey) {
      return;
    }
    e.stopPropagation();
    if (e.button === 2) return; // Right-click is reserved for the Connected-Port Rewire/Disconnect menu
    setPortMenu(null);
    if (dmmMode) {
      onDmmProbeTerminal?.(device.id, terminal.id);
      return;
    }
    if (isViewOnly) return;
    if (isSimulating) {
      // Wire creation/rewiring is locked while the grid is energized
      onBlockedEdit?.('simulating');
      return;
    }
    if (rewiringTarget) {
      onRewireWire?.(rewiringTarget.wireId, rewiringTarget.moveEnd, device.id, terminal.id);
      onSetRewiringTarget?.(null);
      return;
    }
    if (!wiringStart) {
      // Start wire
      setWiringStart({ dev: device, term: terminal });
    } else {
      // Complete connection if clicking a different terminal
      if (wiringStart.dev.id !== device.id || wiringStart.term.id !== terminal.id) {
        onConnectWire(wiringStart.dev.id, wiringStart.term.id, device.id, terminal.id);
      }
      setWiringStart(null);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const coords = getSvgCoordinates(e);
    setMousePos(coords);
    cadStatus.set({ cursorX: Math.round(coords.x), cursorY: Math.round(coords.y) });

    // Locked drag attempt: notify once after the pointer has clearly started dragging
    const blocked = blockedDragRef.current;
    if (blocked && !blocked.notified) {
      if (Math.hypot(coords.x - blocked.x, coords.y - blocked.y) > 6) {
        blocked.notified = true;
        onBlockedEdit?.(blocked.reason);
      }
    }

    if (marqueeRef.current) {
      const m = { ...marqueeRef.current, x1: coords.x, y1: coords.y };
      marqueeRef.current = m;
      setMarquee(m);
      return;
    }

    if (draggingSegment) {
      const deltaX = coords.x - draggingSegment.startMouse.x;
      const deltaY = coords.y - draggingSegment.startMouse.y;
      const newWaypoints = draggingSegment.initialWaypoints.map((pt, i) => {
        // Wire endpoints MUST remain firmly anchored to device terminals
        if (i === 0 || i === draggingSegment.initialWaypoints.length - 1) {
          return pt;
        }
        if (i === draggingSegment.segmentIndex || i === draggingSegment.segmentIndex + 1) {
          if (draggingSegment.isHorizontal) {
            return { ...pt, y: Math.round((draggingSegment.initialWaypoints[i].y + deltaY) / waypointSnap) * waypointSnap };
          } else {
            return { ...pt, x: Math.round((draggingSegment.initialWaypoints[i].x + deltaX) / waypointSnap) * waypointSnap };
          }
        }
        return pt;
      });
      if (onUpdateWireWaypoints) {
        onUpdateWireWaypoints(draggingSegment.wireId, newWaypoints);
      }
      return;
    }

    if (draggingDevId) {
      let newX = Math.max(10, snapValue(coords.x - dragOffset.x));
      let newY = Math.max(10, snapValue(coords.y - dragOffset.y));

      const grp = groupDragRef.current;
      if (grp && grp.members.length > 1 && onUpdateMultipleDevicePositions) {
        const dx = newX - grp.anchorStart.x;
        const dy = newY - grp.anchorStart.y;
        setSnapGuides(null);
        onUpdateMultipleDevicePositions(
          grp.members.map((m) => ({
            id: m.id,
            x: Math.max(10, m.x + dx),
            y: Math.max(10, m.y + dy),
          }))
        );
        return;
      }

      // Snap-to-DIN-Rail & Auto-Alignment Guides for single-device drag
      const dragged = devices.find((d) => d.id === draggingDevId);
      if (dragged) {
        let guideX: number | undefined;
        let guideY: number | undefined;
        let dinLabel = false;

        const dinTypes = new Set([
          'mcb_1p', 'mcb_2p', 'mcb_3p', 'rcd_2p', 'spd_surge',
          'contactor_3p', 'plc_micro_controller', 'industrial_relay_dpdt',
          'timer_relay', 'vfd_drive', 'panel_meter',
        ]);

        if (dinTypes.has(dragged.type)) {
          const dragCy = newY + dragged.height / 2;
          for (const rail of devices) {
            if (rail.type !== 'din_rail_track') continue;
            const railW = rail.state.trackWidth || rail.width || 260;
            const withinX = newX + dragged.width > rail.x - 16 && newX < rail.x + railW + 16;
            const railCy = rail.y + rail.height / 2;
            if (withinX && Math.abs(dragCy - railCy) <= 18) {
              newY = Math.max(10, Math.round(railCy - dragged.height / 2));
              guideY = railCy;
              dinLabel = true;
              break;
            }
          }
        }

        const dragCx = newX + dragged.width / 2;
        for (const other of devices) {
          if (other.id === draggingDevId) continue;
          const otherCx = other.x + other.width / 2;
          if (Math.abs(dragCx - otherCx) <= 7) {
            newX = Math.max(10, Math.round(otherCx - dragged.width / 2));
            guideX = otherCx;
            break;
          }
        }

        setSnapGuides(guideX !== undefined || guideY !== undefined ? { x: guideX, y: guideY, dinLabel } : null);
      }

      onUpdateDevicePosition(draggingDevId, newX, newY);
    } else if (isPanning) {
      nav.updatePan(e.clientX, e.clientY);
    }
  };

  const finishMarquee = () => {
    const m = marqueeRef.current;
    if (!m) return;
    marqueeRef.current = null;
    setMarquee(null);
    const minX = Math.min(m.x0, m.x1);
    const maxX = Math.max(m.x0, m.x1);
    const minY = Math.min(m.y0, m.y1);
    const maxY = Math.max(m.y0, m.y1);
    if ((maxX - minX) * zoom < 5 && (maxY - minY) * zoom < 5) return; // a plain click, not a drag
    const hit = (ax: number, ay: number, bx: number, by: number) =>
      Math.max(ax, bx) >= minX && Math.min(ax, bx) <= maxX && Math.max(ay, by) >= minY && Math.min(ay, by) <= maxY;
    const devIds = devices
      .filter((d) => {
        const rot = (((d.rotation || 0) % 360) + 360) % 360;
        const sw = rot === 90 || rot === 270;
        const w = sw ? d.height : d.width;
        const h = sw ? d.width : d.height;
        const cx = d.x + d.width / 2;
        const cy = d.y + d.height / 2;
        return hit(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
      })
      .map((d) => d.id);
    const wireIds = wires
      .filter((w) => {
        const route = computeWireRoute(w, devices);
        if (!route) return false;
        const pts = route.waypoints;
        for (let i = 0; i < pts.length - 1; i++) {
          if (hit(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y)) return true;
        }
        return false;
      })
      .map((w) => w.id);
    onMarqueeSelect?.(devIds, wireIds, m.additive);
  };

  // Releasing the mouse outside the canvas must still end the rubber band and pan
  React.useEffect(() => {
    const up = () => {
      finishMarquee();
      nav.endPan();
    };
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  });

  const handleMouseUp = () => {
    finishMarquee();
    setDraggingDevId(null);
    groupDragRef.current = null;
    setSnapGuides(null);
    nav.endPan();
    setDraggingSegment(null);
    blockedDragRef.current = null;
  };

  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    setPortMenu(null);
    // Pan tool (left-drag), Middle-click (1), Right-click (2), Alt-click, or Spacebar-drag
    if (nav.shouldPanOnMouseDown(e)) {
      nav.startPan(e.clientX, e.clientY);
    } else {
      // Do not wipe wire selection if click landed directly on a wire
      const target = e.target as Element | null;
      if (target?.closest?.('[data-wire-id]')) {
        return;
      }
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      // Left click on empty space deselects (unless extending a selection)
      if (!additive) {
        onSelectDevice(null);
        onSelectWire(null);
      }
      if (wiringStart || rewiringTarget) {
        setWiringStart(null);
        if (rewiringTarget) onSetRewiringTarget?.(null);
        return;
      }
      if (isViewOnly) {
        nav.startPan(e.clientX, e.clientY);
        return;
      }
      if (dmmMode) return;
      // Otherwise begin a rubber-band selection
      const c = getSvgCoordinates(e);
      const m = { x0: c.x, y0: c.y, x1: c.x, y1: c.y, additive };
      marqueeRef.current = m;
      setMarquee(m);
    }
  };

  // Preview path while drawing or rewiring a wire
  let previewPathD = '';
  let previewColor = activeWireColor;
  if (wiringStart) {
    const fromPos = getDeviceTerminalPosition(wiringStart.dev, wiringStart.term);
    const startPt: Point = { x: fromPos.x, y: fromPos.y };
    const startDir = fromPos.dir;
    const endDir = mousePos.y > startPt.y ? (startDir === 'down' ? 'up' : 'down') : 'up';
    const previewWaypoints = calculateOrthogonalPath(startPt, mousePos, startDir, endDir, 34, 26);
    previewPathD = generateSvgPath(previewWaypoints, 8);
  } else if (rewiringTarget) {
    const w = wires.find((item) => item.id === rewiringTarget.wireId);
    if (w) {
      const anchorDevId = rewiringTarget.moveEnd === 'from' ? w.toDeviceId : w.fromDeviceId;
      const anchorTermId = rewiringTarget.moveEnd === 'from' ? w.toTerminalId : w.fromTerminalId;
      const anchorDev = devices.find((d) => d.id === anchorDevId);
      const anchorTerm = anchorDev?.terminals.find((t) => t.id === anchorTermId);
      if (anchorDev && anchorTerm) {
        const anchorPos = getDeviceTerminalPosition(anchorDev, anchorTerm);
        const startPt: Point = { x: anchorPos.x, y: anchorPos.y };
        const endDir = mousePos.y > startPt.y ? (anchorPos.dir === 'down' ? 'up' : 'down') : 'up';
        const previewWaypoints = calculateOrthogonalPath(startPt, mousePos, anchorPos.dir, endDir, 34, 26);
        previewPathD = generateSvgPath(previewWaypoints, 8);
        previewColor = w.color;
      }
    }
  }

  const handleOpenPortMenu = React.useCallback((deviceId: string, terminalId: string, clientX: number, clientY: number) => {
    if (isViewOnly || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setPortMenu({
      deviceId,
      terminalId,
      x: Math.min(rect.width - 250, Math.max(12, clientX - rect.left + 8)),
      y: Math.min(rect.height - 160, Math.max(12, clientY - rect.top + 8)),
    });
  }, [isViewOnly]);

  const terminalHighlightValue = useMemo(() => {
    const connectedTerminalKeys = new Set<string>();
    const highlightedWireEndpoints = new Map<string, HighlightedEndpointInfo>();

    for (const w of wires) {
      connectedTerminalKeys.add(`${w.fromDeviceId}:${w.fromTerminalId}`);
      connectedTerminalKeys.add(`${w.toDeviceId}:${w.toTerminalId}`);
    }

    const activeWire = selectedWireId ? wires.find((w) => w.id === selectedWireId) : undefined;
    if (activeWire) {
      const fromDev = devices.find((d) => d.id === activeWire.fromDeviceId);
      const toDev = devices.find((d) => d.id === activeWire.toDeviceId);
      const fromTerm = fromDev?.terminals.find((t) => t.id === activeWire.fromTerminalId);
      const toTerm = toDev?.terminals.find((t) => t.id === activeWire.toTerminalId);

      highlightedWireEndpoints.set(`${activeWire.fromDeviceId}:${activeWire.fromTerminalId}`, {
        role: 'FROM',
        label: fromTerm?.label || fromTerm?.name || activeWire.fromTerminalId,
        wireColor: activeWire.color,
        gauge: activeWire.wireGauge,
      });
      highlightedWireEndpoints.set(`${activeWire.toDeviceId}:${activeWire.toTerminalId}`, {
        role: 'TO',
        label: toTerm?.label || toTerm?.name || activeWire.toTerminalId,
        wireColor: activeWire.color,
        gauge: activeWire.wireGauge,
      });
    }

    return {
      connectedTerminalKeys,
      highlightedWireEndpoints,
      selectedWireColor: activeWire?.color ?? null,
      onPortContextMenu: handleOpenPortMenu,
    };
  }, [wires, devices, selectedWireId, handleOpenPortMenu]);

  return (
    <div
      data-tour="canvas"
      tabIndex={-1}
      className="relative w-full h-full bg-canvas overflow-hidden select-none focus:outline-none focus-visible:shadow-none"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* Zoom / Pan / Trackpad Controls HUD */}
      <CanvasNavHud
        zoom={nav.zoom}
        toolMode={nav.toolMode}
        onToolModeChange={nav.setToolMode}
        inputMode={nav.inputMode}
        onInputModeChange={nav.setInputMode}
        onZoomIn={nav.zoomIn}
        onZoomOut={nav.zoomOut}
        onPanStep={nav.panStep}
        onFit={nav.fitToView}
        onReset={nav.resetView}
        className="top-4 right-4"
      />

      {/* Empty workbench onboarding */}
      {devices.length === 0 && emptyState && (
        <div className="absolute inset-0 z-[5] flex overflow-y-auto p-3" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
          <div className="m-auto w-full max-w-md">{emptyState}</div>
        </div>
      )}
      {devices.length === 0 && !emptyState && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-[5]" style={{ paddingLeft: insetLeft }}>
          <div className="max-w-md text-center bg-surface/90 border border-border rounded-lg px-6 py-5 shadow-2 backdrop-blur">
            <div className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-ink-muted mb-1">Empty workbench</div>
            <div className="text-[18px] font-semibold text-ink mb-1.5">Drag a device from the library to begin</div>
            <p className="text-xs text-ink-muted leading-relaxed">
              Click a terminal, then another terminal to run a conductor. Press <b>▶ Simulate</b> to energize.
              New here? Open <b>Examples</b> and try the <b>⚓ Marine DOL</b> or <b>🔄 Forward-Reverse</b> motor starter labs.
            </p>
          </div>
        </div>
      )}

      {/* Multi-selection summary */}
      {(selectedDeviceIds.length > 1 || selectedWireIds.length > 1) && !wiringStart && (
        <div className="absolute bottom-12 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 bg-surface/90 text-ink text-[11px] font-bold px-3 py-1 rounded-full shadow-lg" style={{ marginLeft: insetLeft / 2 }}>
          <span className="text-probe">Selected</span>
          {selectedDeviceIds.length > 0 && <span>{selectedDeviceIds.length} device{selectedDeviceIds.length === 1 ? '' : 's'}</span>}
          {selectedWireIds.length > 0 && <span>{selectedWireIds.length} wire{selectedWireIds.length === 1 ? '' : 's'}</span>}
          <span className="text-ink-muted font-medium">· double-click for properties</span>
        </div>
      )}

      {/* Wire Tool Notice */}
      {wiringStart && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 bg-probe text-on-probe font-semibold text-xs px-4 py-1.5 rounded-full shadow-2">
          Click destination terminal to complete connection (ESC or click board to cancel)
        </div>
      )}

      {/* Interactive SVG Surface */}
      <svg
        ref={containerRef}
        className={`w-full h-full touch-none ${nav.cursorClass}`}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseDown={handleCanvasMouseDown}
        onWheel={nav.handleWheel}
        onTouchStart={nav.handleTouchStart}
        onTouchMove={nav.handleTouchMove}
        onTouchEnd={nav.handleTouchEnd}
        onTouchCancel={nav.handleTouchEnd}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          {/* Drafting-paper grid: dots every 10 units, lines every 50 */}
          <pattern id="smallGridLight" width="10" height="10" patternUnits="userSpaceOnUse">
            <circle cx="0.75" cy="0.75" r="0.75" fill="var(--canvas-grid)" />
          </pattern>
          <pattern id="majorGridLight" width="50" height="50" patternUnits="userSpaceOnUse">
            <rect width="50" height="50" fill="url(#smallGridLight)" />
            <path d="M 50 0 L 0 0 0 50" fill="none" stroke="var(--canvas-grid-major)" strokeWidth="0.75" />
          </pattern>
        </defs>

        {/* Canvas World Transform Group */}
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Grid Background */}
          <rect x="-2000" y="-2000" width="6000" height="6000" fill="url(#majorGridLight)" />

          {/* Layer 1: Wires */}
          <g id="wires-layer">
            {wires.map((wire) => (
              <WireRenderer
                key={wire.id}
                wire={wire}
                devices={devices}
                isSelected={selectedWireId === wire.id || selectedWireIds.includes(wire.id)}
                showGrips={selectedWireIds.length <= 1}
                standard={standard}
                currentAmps={solved.wireCurrents[wire.id] || 0}
                flowDirection={solved.wireFlowDirections?.[wire.id] || 'forward'}
                voltageDropPercent={solved.wireVoltageDropPercents[wire.id] || 0}
                onSelectWire={(_w, ev) => {
                  if (toolMode === 'pan' || isSpacePressed) return;
                  if (dmmMode) {
                    onDmmClampWire?.(wire.id);
                  } else {
                    onSelectWire(wire, ev.shiftKey || ev.ctrlKey || ev.metaKey);
                  }
                }}
                onOpenInspector={onOpenInspector}
                onStartSegmentDrag={(wireId, segIdx, isHoriz, _pt, waypoints, e) => {
                  if (toolMode === 'pan' || isSpacePressed) return;
                  if (isViewOnly) return;
                  if (isSimulating) {
                    onBlockedEdit?.('simulating');
                    return;
                  }
                  const coords = getSvgCoordinates(e);
                  setDraggingSegment({
                    wireId,
                    segmentIndex: segIdx,
                    isHorizontal: isHoriz,
                    startMouse: coords,
                    initialWaypoints: waypoints,
                  });
                }}
              />
            ))}
          </g>

          {/* Layer 2: Rubber-Band Preview Wire while Drawing or Rewiring */}
          {(wiringStart || rewiringTarget) && previewPathD && (
            <g id="wire-preview-layer" className="pointer-events-none">
              <path
                d={previewPathD}
                fill="none"
                stroke={previewColor}
                strokeWidth={3.6}
                strokeDasharray="6 4"
                strokeLinecap="round"
                className="animate-[dash_0.5s_linear_infinite]"
              />
            </g>
          )}

          {/* Layer 3: Electrical Devices (mounting tracks & utility boxes render beneath mounted breakers/switches) */}
          <TerminalHighlightContext.Provider value={terminalHighlightValue}>
            <g id="devices-layer">
              {[...devices]
                .sort((a, b) => {
                  const getOrder = (t: string) => (t === 'din_rail_track' ? 0 : t.includes('box') ? 1 : 2);
                  return getOrder(a.type) - getOrder(b.type);
                })
                .map((device) => (
                <DeviceRenderer
                  key={device.id}
                  device={device}
                  isSelected={selectedDeviceId === device.id}
                  isGroupMember={selectedDeviceIds.length > 1 && selectedDeviceIds.includes(device.id) && selectedDeviceId !== device.id}
                  dragLocked={isSimulating || !!device.state.locked}
                  selectedTerminalId={wiringStart ? `${wiringStart.dev.id}:${wiringStart.term.id}` : null}
                  hoveredTerminalId={hoveredTerminalId}
                  onDeviceMouseDown={handleDeviceMouseDown}
                  onDeviceDoubleClick={() => onOpenInspector?.()}
                  onTerminalMouseDown={handleTerminalMouseDown}
                  setHoveredTerminalId={setHoveredTerminalId}
                  onToggleState={onToggleDeviceState}
                  onPatchState={onPatchDeviceState}
                  isHighlighted={highlightDeviceIds.includes(device.id)}
                  onRotate={isViewOnly ? undefined : onRotateDevice}
                  onDuplicate={isViewOnly ? undefined : onDuplicateDevice}
                  onDelete={isViewOnly ? undefined : onDeleteDevice}
                />
              ))}
            </g>
          </TerminalHighlightContext.Provider>

          {/* Layer 3.2: fault level badges (only while the Fault levels check is on) */}
          {deviceBadges && (
            <g id="fault-badges-layer" className="pointer-events-none">
              {devices.map((d) => {
                const b = deviceBadges[d.id];
                if (!b) return null;
                const w = 8 + b.text.length * 5.2;
                const fill = b.tone === 'error' ? '#dc2626' : b.tone === 'warning' ? '#d97706' : '#15803d';
                return (
                  <g key={d.id} transform={`translate(${d.x + (d.width || 60) - w + 4}, ${d.y - 12})`}>
                    <rect width={w} height={12} rx={3} fill={fill} />
                    <text x={w / 2} y={9} textAnchor="middle" fontSize={8} fontWeight={700} fill="#fff" fontFamily="monospace">{b.text}</text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Rubber-band selection box */}
          {marquee && (
            <rect
              x={Math.min(marquee.x0, marquee.x1)}
              y={Math.min(marquee.y0, marquee.y1)}
              width={Math.abs(marquee.x1 - marquee.x0)}
              height={Math.abs(marquee.y1 - marquee.y0)}
              fill="var(--probe-soft)"
              fillOpacity={0.5}
              stroke="var(--probe)"
              strokeWidth={1 / zoom}
              strokeDasharray={`${5 / zoom} ${3 / zoom}`}
              className="pointer-events-none"
            />
          )}

          {/* Layer 3.5: CAD Snap & Alignment Guides */}
          {snapGuides && (snapGuides.x !== undefined || snapGuides.y !== undefined) && (
            <g id="snap-guides-layer" className="pointer-events-none">
              {snapGuides.x !== undefined && (
                <line
                  x1={snapGuides.x}
                  y1={-5000}
                  x2={snapGuides.x}
                  y2={5000}
                  stroke="var(--probe)"
                  strokeWidth={0.75}
                  strokeDasharray="6 4"
                  opacity={0.85}
                />
              )}
              {snapGuides.y !== undefined && (
                <line
                  x1={-5000}
                  y1={snapGuides.y}
                  x2={5000}
                  y2={snapGuides.y}
                  stroke="var(--probe)"
                  strokeWidth={0.75}
                  strokeDasharray="6 4"
                  opacity={0.85}
                />
              )}
            </g>
          )}

          {/* Layer 4: Sparks & Arc Flash Effects */}
          <g id="sparks-layer" className="pointer-events-none">
            {solved.sparks.map((spark) => {
              const isArc = spark.severity === 'arc_flash';
              const R = isArc ? 1.6 : 1;
              return (
                <g key={spark.id} transform={`translate(${spark.x}, ${spark.y})`}>
                  {isArc && <circle r={60} fill="var(--flag-trip)" opacity={0.3} className="animate-ping" />}
                  <circle r={26 * R} fill="var(--lamp-white-on)" opacity={0.85} className="animate-ping" />
                  <circle r={14 * R} fill={isArc ? 'var(--cond-orange)' : 'var(--flag-trip)'} opacity={0.92} />
                  <circle r={6 * R} fill="var(--lamp-white-on)" />
                  {/* Spark Rays */}
                  {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg, i) => (
                    <line
                      key={deg}
                      x1={0}
                      y1={0}
                      x2={(i % 2 ? 22 : 32) * R * Math.cos((deg * Math.PI) / 180)}
                      y2={(i % 2 ? 22 : 32) * R * Math.sin((deg * Math.PI) / 180)}
                      stroke="var(--lamp-white-on)"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                    />
                  ))}
                  {/* Fault Banner */}
                  <rect x={-96} y={-48 * R - 8} width={192} height={24} rx={4} fill="var(--danger)" />
                  <text x={0} y={-48 * R + 8} textAnchor="middle" fontSize={10} fontWeight="bold" fill="var(--surface)" fontFamily="var(--font-sans)">
                    {isArc ? 'PHASE-TO-PHASE ARC FLASH' : 'ARC FAULT DETECTED'}
                  </text>
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      {/* Active Rewire Banner */}
      {rewiringTarget && (
        <div className="pointer-events-auto absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-full border border-probe bg-surface/95 px-4 py-1.5 text-xs font-bold text-probe shadow-lg backdrop-blur-md">
          <span className="h-2 w-2 rounded-full bg-probe animate-ping" />
          <span>Click destination port to move this wire end (Esc to cancel)</span>
          <button
            onClick={() => onSetRewiringTarget?.(null)}
            className="ml-1 rounded-full bg-surface-hover hover:bg-surface-hover px-2 py-0.5 text-[10px] text-ink"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Quick Rewire / Disconnect Handles for Selected Wire (rendered only when a wire is selected in Edit Mode) */}
      {!isViewOnly && selectedWireId && selectedWireIds.length <= 1 && !isSimulating && !rewiringTarget && (() => {
        const w = wires.find((item) => item.id === selectedWireId);
        if (!w) return null;
        const fromDev = devices.find((d) => d.id === w.fromDeviceId);
        const toDev = devices.find((d) => d.id === w.toDeviceId);
        const fromTerm = fromDev?.terminals.find((t) => t.id === w.fromTerminalId);
        const toTerm = toDev?.terminals.find((t) => t.id === w.toTerminalId);
        if (!fromDev || !toDev || !fromTerm || !toTerm) return null;
        const pFrom = getDeviceTerminalPosition(fromDev, fromTerm);
        const pTo = getDeviceTerminalPosition(toDev, toTerm);
        const sxFrom = pFrom.x * zoom + pan.x;
        const syFrom = pFrom.y * zoom + pan.y;
        const sxTo = pTo.x * zoom + pan.x;
        const syTo = pTo.y * zoom + pan.y;
        return (
          <div className="pointer-events-none absolute inset-0 z-20">
            {[
              { key: 'from' as const, x: sxFrom, y: syFrom, label: fromTerm.label || fromTerm.id },
              { key: 'to' as const, x: sxTo, y: syTo, label: toTerm.label || toTerm.id },
            ].map((ep) => (
              <div
                key={ep.key}
                style={{ left: ep.x + 14, top: ep.y - 12 }}
                className="pointer-events-auto absolute flex items-center gap-1 rounded-lg border border-probe/90 bg-surface/95 px-1.5 py-0.5 shadow-xl text-[10px] font-bold text-ink"
              >
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetRewiringTarget?.({ wireId: w.id, moveEnd: ep.key });
                  }}
                  className="hover:text-probe transition flex items-center gap-0.5"
                  title={`Rewire ${ep.label} to another port`}
                >
                  <span>⇄ Rewire</span>
                </button>
                <span className="text-ink-muted">|</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteWire?.(w.id);
                  }}
                  className="hover:text-danger transition"
                  title="Disconnect wire"
                >
                  ✂
                </button>
              </div>
            ))}
          </div>
        );
      })()}

      {/* Connected-Port Context Popover (ONLY appears when right-clicking a port that has >= 1 attached wire) */}
      {portMenu && (() => {
        const portDev = devices.find((d) => d.id === portMenu.deviceId);
        const portTerm = portDev?.terminals.find((t) => t.id === portMenu.terminalId);
        const attached = wires
          .map((w) => {
            if (w.fromDeviceId === portMenu.deviceId && w.fromTerminalId === portMenu.terminalId) {
              return { wire: w, moveEnd: 'from' as const, peerDevId: w.toDeviceId, peerTermId: w.toTerminalId };
            }
            if (w.toDeviceId === portMenu.deviceId && w.toTerminalId === portMenu.terminalId) {
              return { wire: w, moveEnd: 'to' as const, peerDevId: w.fromDeviceId, peerTermId: w.fromTerminalId };
            }
            return null;
          })
          .filter((x): x is NonNullable<typeof x> => !!x);
        if (attached.length === 0) return null;

        return (
          <div
            style={{ left: portMenu.x, top: portMenu.y }}
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute z-40 w-64 rounded-md border border-border-strong bg-surface/95 p-2.5 shadow-2 backdrop-blur-md text-ink"
          >
            <div className="flex items-center justify-between border-b border-border pb-1.5 mb-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-probe">
                Port {portTerm?.label || portMenu.terminalId} Connections ({attached.length})
              </div>
              <button
                onClick={() => setPortMenu(null)}
                className="text-ink-muted hover:text-ink text-xs font-bold px-1"
              >
                ✕
              </button>
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {attached.map(({ wire, moveEnd, peerDevId, peerTermId }) => {
                const peerDev = devices.find((d) => d.id === peerDevId);
                const peerTerm = peerDev?.terminals.find((t) => t.id === peerTermId);
                return (
                  <div
                    key={wire.id}
                    className="rounded-lg bg-surface-sunken/90 border border-border px-2 py-1.5 text-[11px]"
                  >
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0 border border-white/60"
                        style={{ backgroundColor: conductorColor(wire.color) }}
                      />
                      <span className="font-mono font-bold truncate text-ink">
                        {wire.label ? `${wire.label} · ` : ''}↔ {peerDev?.name?.split(' ')[0] || 'Dev'}:{peerTerm?.label || peerTermId}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => {
                          setPortMenu(null);
                          if (isSimulating) {
                            onBlockedEdit?.('simulating');
                            return;
                          }
                          onSetRewiringTarget?.({ wireId: wire.id, moveEnd });
                        }}
                        className="flex-1 rounded-md bg-probe hover:opacity-90 px-2 py-1 text-[10px] font-bold text-on-probe transition"
                      >
                        ⇄ Rewire to New Port
                      </button>
                      <button
                        onClick={() => {
                          setPortMenu(null);
                          onDeleteWire?.(wire.id);
                        }}
                        className="rounded-md bg-surface hover:bg-danger-soft border border-danger/40 px-2 py-1 text-[10px] font-bold text-danger transition"
                      >
                        Disconnect
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Handheld Digital Multimeter / Clamp Meter HUD */}
      {dmmMode && (
        <div className="pointer-events-none absolute bottom-10 right-4 z-30 w-64 rounded-md border-2 border-warning/80 bg-surface/95 p-3 shadow-2 backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-border pb-1.5 mb-2">
            <div className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-warning-fill animate-pulse" />
              <span className="text-[10px] font-bold tracking-widest text-warning uppercase">
                {instrument === 'dmm' ? 'True RMS DMM / Clamp' : 'Test Instrument'}
              </span>
            </div>
            <span className="text-[9px] font-mono text-ink-muted">CAT IV 600V</span>
          </div>
          {onSelectInstrument && (
            <div className="pointer-events-auto mb-2 flex flex-wrap gap-1">
              {([['dmm', 'DMM'], ['megger', 'Megger'], ['earth', 'Earth'], ['rotation', 'Rotation'], ['continuity', 'Continuity']] as const).map(([id, name]) => (
                <button
                  key={id}
                  onClick={() => onSelectInstrument(id)}
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold transition ${instrument === id ? 'bg-probe text-on-probe border-probe' : 'bg-surface hover:bg-surface-sunken text-ink border-border'}`}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {instrument === 'megger' && onMeggerVolts && (
            <div className="pointer-events-auto mb-2 flex items-center gap-1">
              <span className="text-[9px] text-ink-muted uppercase tracking-wider mr-1">Test</span>
              {([250, 500, 1000] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => onMeggerVolts(v)}
                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold ${meggerVolts === v ? 'bg-probe text-on-probe border-probe' : 'bg-surface hover:bg-surface-sunken text-ink border-border'}`}
                >
                  {v} V
                </button>
              ))}
            </div>
          )}
          <div className="rounded-lg bg-ok-soft/80 border border-ok/50 px-3 py-2 font-mono">
            <div className="text-[10px] text-ok/80 uppercase tracking-wider">
              {dmmReadout?.label || (instrument === 'dmm' ? 'Click 2 terminals (V) or 1 wire (A)' : instrument === 'megger' ? 'Click 2 terminals (or a terminal and PE), circuit de-energized' : instrument === 'earth' ? 'Click the rod clamp of a ground pit' : instrument === 'rotation' ? 'Click the L1, L2 and L3 sources in turn (energized)' : 'Click 2 terminals, circuit de-energized')}
            </div>
            <div className="text-2xl font-black text-ok tracking-tight mt-0.5">
              {dmmReadout?.primary || '---'}
            </div>
            {dmmReadout?.secondary && (
              <div className="text-[11px] text-ok/90 mt-0.5">{dmmReadout.secondary}</div>
            )}
          </div>
        </div>
      )}

      {/* Translucent Project & Institution Watermark */}
      <div
        className={`pointer-events-none select-none absolute ${
          dmmMode ? 'bottom-3 left-4' : 'bottom-3 right-4'
        } z-20 rounded-lg border border-border/60 border-l-[3px] border-l-ok/75 bg-surface/65 backdrop-blur-[1px] px-3 py-2 opacity-45`}
      >
        <div className="font-mono text-[9.5px] leading-[1.45] grid grid-cols-[78px_auto] gap-x-2 text-ink">
          <span className="text-ink-muted">DEVELOPED BY</span>
          <span className="font-medium text-ink">: John Ray O. Dalida</span>
          <span className="text-ink-muted">STUDENT ID</span>
          <span className="font-medium text-ink">: EE - 2022102981</span>
          <span className="text-ink-muted">INSTRUCTOR</span>
          <span className="font-medium text-ink">: Engr. Nathaniel Sedilla</span>
          <span className="text-ink-muted">INSTITUTION</span>
          <span className="font-medium text-ink">: Mapúa University</span>
        </div>
      </div>
    </div>
  );
};
