import { flushSync } from "react-dom";
import { jobFilename, downloadFilename } from "../core/cut-filename";
import {
  newJobDocument,
  documentDirty,
  sameJobPath,
  type JobDocument,
} from "./job-tabs";
import { materialHierarchy } from "../core/material-hierarchy";
import { JobMaterialDialog } from "./JobMaterialDialog";
import { saveJobMaterialProfiles } from "../core/job-material-actions";
import { McpPage } from "./McpPage";
import { JobActions } from "./JobActions";
import { PartCutHandles } from "./PartCutHandles";
import { PartTabEditor } from "./PartTabEditor";
import { editableTabs } from "../core/part-cut-handles";
import { contourCutDefaults } from "../core/tab-defaults";
import { NumericInput } from "./NumericInput";
import { SettingDefaultsProvider, SettingsScope } from "./SettingDefaults";
import {
  applyNewJobDefaults,
  matchingDefaultMaterial,
  materialTabDefaults,
  newPartDefaults,
} from "../core/setting-defaults";
import { pathRuns } from "./preview-paths";
import { SheetPreview } from "./SheetPreview";
import { postJob, planForPosting as plan } from "../core/postprocessor";
import { PostReport, type PostReportData } from "./PostReport";
import { zipSync, strToU8 } from "fflate";
import {
  updateSheetPlacement,
  removeSheetPlacement,
  duplicateSheetPlacement,
  updateSheetPlacements,
  addSheetPart,
  assertSheetSpacing,
} from "../core/sheet-placement";
import { NestingSettings } from "./NestingSettings";
import { NestingResults, type NestingComparison } from "./NestingResults";
import { NestingProgressPanel } from "./NestingProgressPanel";
import type { NestingProgress } from "../core/job-nesting";
import { glassMismatch, glassNestingJob } from "../core/glass-nesting";
import { MachineSettingsEditor } from "./MachineSettingsEditor";
import {
  defaultMachineSettings,
  withDefaultMachineCosts,
} from "../core/machine-settings";
import { defaultImportSettings } from "../core/import-settings";
import {
  DisplayUnitsContext,
  useDisplayUnits,
  unitFormat,
} from "./display-units";
import { PresetSelector } from "./PresetSelector";
import { workOriginPoint, originLabel } from "../core/work-origin";
import { useState, useEffect, useMemo, useRef, useLayoutEffect, type ReactNode } from "react";
import {
  MousePointer2,
  PenTool,
  Square,
  Circle,
  Copy,
  Trash2,
  Undo2,
  Redo2,
  Upload,
  FolderOpen,
  Plus,
  Play,
  Pause,
  Layers,
  Settings2,
  Workflow,
  BoxSelect,
  ScanLine,
  Terminal,
  Check,
  ChevronRight,
  Magnet,
  Maximize,
  ZoomIn,
  ZoomOut,
  Command,
  X,
  AlertTriangle,
  Briefcase,
  Database,
  FlipHorizontal2,
  FlipVertical2,
} from "lucide-react";
import {
  makePart,
  newProject,
  rectangle,
  circle,
  id,
  projectSchema,
  type Project,
  type Part,
  type Point,
} from "../core/model";
import { transformed, partBounds, nest, svgExport } from "../core/geometry";
import { MAX_PART_ZOOM, zoomPartAt } from "./preview-zoom";
type Mode =
  | "job"
  | "sheets"
  | "part"
  | "nest"
  | "paths"
  | "material"
  | "library"
  | "mcp"
  | "machine";
import { JobSetup } from "./JobSetup";
import { GlassColor, jobColors } from "./GlassColor";
import { JobPanel } from "./JobPanel";
import { MaterialsDatabase } from "./MaterialsDatabase";
import { StepFaceSelector } from "./StepFaceSelector";
import { PartProcessEditor } from "./PartProcessEditor";
import {
  BED,
  readJob,
  newJob,
  viewProject,
  previewSheetProject,
  editContourSettings,
  jobSchema,
  parseJobEdit,
  materialLibrarySchema,
  placedCount,
  type Job,
  type JobView,
  type JobMaterial,
  type MaterialLibrary,
} from "../core/job";
import {
  editView,
  mirrorPart,
  changeJobMachine,
  applyJobMaterial,
  newDefinition,
  setPartMaterial,
  setPartQuantity,
} from "../core/job-ops";
import { materialForMachine } from "../core/material-gauges";
import {
  initialMaterialLibrary,
  materialLibrarySeed,
  extendMaterialLibrary,
  saveMaterialPreset,
} from "../core/material-library";
import { closestOnPath, pointOnPath } from "../core/path-math";
import { PartControls } from "./PartControls";
import {
  encodePartClipboard,
  pastePartClipboard,
  PART_CLIPBOARD_MIME,
  isTextEditingTarget,
} from "../core/part-clipboard";
import { partCenter, rotatePartFromPointer } from "../core/part-transform";
function download(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = downloadFilename(name);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function NumberField({
  label,
  value,
  onChange,
  min = 0,
  max = 10000,
  step = 1,
  suffix = "mm",
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
}) {
  const u = useDisplayUnits();
  const dimensional = suffix === "mm" || suffix === "mm/min";
  const display = (n: number) => (dimensional ? u.toDisplay(n) : n);
  return (
    <label
      className="field"
      data-default-key={
        (
          {
            "Cut feed": "feed",
            "Pierce time": "pierce",
            "Pierce diameter": "pierceDiameter",
            "Lead length": "lead",
            "Stock to leave": "stockToLeave",
          } as Record<string, string>
        )[label]
      }
    >
      <span>{label}</span>
      <div>
        <NumericInput
          key={dimensional ? u.unit : "scalar"}
          unit={
            dimensional
              ? suffix.replace("mm", u.unit)
              : ["s", "sec", "deg", "%"].includes(suffix)
                ? suffix
                : undefined
          }
          aria-label={label}

          disabled={disabled}
          min={display(min)}
          max={display(max)}
          step={display(step)}
          value={Number(display(value).toFixed(dimensional ? 5 : 3))}
          onChange={(e) => {
            const v = dimensional ? u.toMM(e) : e;
            if (Number.isFinite(v) && v >= min && v <= max) onChange(v);
          }}
        />
        <small>{dimensional ? suffix.replace("mm", u.unit) : suffix}</small>
      </div>
    </label>
  );
}
function Tool({
  title,
  children,
  onClick,
  active = false,
  disabled = false,
}: {
  title: string;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      className={`icon-button ${active ? "active" : ""}`}
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
export default function App() {
  const [materialEditor, setMaterialEditor] = useState<{
    mode: "new" | "edit";
    material: JobMaterial;
  } | null>(null);
  const [job, setJob] = useState<Job>(() => newJob());
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(job));
  const [filePath, setFilePath] = useState<string | null>(null);
  const serializedJob = useMemo(() => JSON.stringify(job), [job]);
  const dirty = serializedJob !== savedSnapshot;
  const savingRef = useRef<Promise<boolean> | null>(null);
  const documentBusy = useRef(false);
  const [view, setView] = useState<JobView>(() => ({
    kind: "sheet",
    id: job.sheets[0].id,
  }));
  const activeView: JobView = (view.kind === "sheet"
    ? job.sheets
    : job.parts
  ).some((p) => p.id === view.id)
    ? view
    : { kind: "sheet", id: job.sheets[0].id };
  const project = useMemo(
    () => activeView.kind === "sheet" ? previewSheetProject(job, activeView.id) : viewProject(job, activeView),
    [job, activeView.kind, activeView.id],
  );
  const activeSheet =
    activeView.kind === "sheet"
      ? job.sheets.find((s) => s.id === activeView.id)
      : undefined;
  const definition =
    activeView.kind === "part"
      ? job.parts.find((p) => p.id === activeView.id)
      : undefined;
  const cuttingArea = job.machineSettings ?? BED;
  const origin = activeSheet?.wcs ?? { x: 0, y: 0 };
  const [library, setLibrary] = useState<MaterialLibrary>(() => {
    // Desktop load() already validates and upgrades the authoritative file.
    // Do not first rebuild a stale 5 MB localStorage mirror, then do it again.
    if (window.materialDatabase) return materialLibrarySeed();
    try {
      return extendMaterialLibrary(
        materialLibrarySchema.parse(
          JSON.parse(localStorage.getItem("wam-material-library") ?? "null"),
        ),
      );
    } catch {
      return initialMaterialLibrary();
    }
  });
  const u = useMemo(() => unitFormat(library.displayUnits ?? "mm"), [library.displayUnits]);
  const libraryRef = useRef(library);
  libraryRef.current = library;
  useEffect(() => {
    if (job.nameMode === "auto" && job.nameUnits !== u.unit)
      setJob((previous) => parseJobEdit(previous, { ...previous, nameUnits: u.unit }));
  }, [job.nameMode, job.nameUnits, u.unit]);
  const showFileLabels = library.showFileLabels ?? true;
  const stainedGlass = library.stainedGlass ?? false;
  const colors = useMemo(() => stainedGlass ? jobColors(job) : [], [stainedGlass, job.parts, job.sheets]);
  const workOrigin = useMemo(
    () => activeSheet ? workOriginPoint(activeSheet, project.parts) : { x: 0, y: 0 },
    [activeSheet, project.parts],
  );
  const [libraryReady, setLibraryReady] = useState(false);
  const [libraryLoadError, setLibraryLoadError] = useState("");
  const [libraryLoadAttempt, setLibraryLoadAttempt] = useState(0);
  const persistedLibrary = useRef(library);
  const desktopLibraryLoad = useRef<Promise<MaterialLibrary> | null>(null);
  const startupDefaultsApplied = useRef(false);
  useEffect(() => {
    if (!libraryReady || startupDefaultsApplied.current) return;
    startupDefaultsApplied.current = true;
    if (
      !libraryReady ||
      job.machineSettings ||
      job.parts.length ||
      dirty ||
      filePath
    )
      return;
    const machine = library.defaultMachine ?? "desktop";
    const next = applyNewJobDefaults(
      newJob(
        machine,
        library.machines?.[machine] ?? defaultMachineSettings(machine),
      ),
      library,
    );
    setJob(next);
    setSavedSnapshot(JSON.stringify(next));
  }, [
    libraryReady,
    job,
    dirty,
    filePath,
    library.machines,
    library.defaultMachine,
  ]);
  const [cutSelection, setCutSelection] = useState<{ contour: number; tab: number | null }>({ contour: -1, tab: null });
  function selectCut(contour: number, tab: number | null = null) {
    setCutSelection({ contour, tab });
  }
  const [partPanel, setPartPanel] = useState<"geometry" | "cuts" | "process">(
    "geometry",
  );
  const contourIndex = cutSelection.contour < 0 && partPanel === "cuts" && definition?.contours.length === 1
    ? 0 : cutSelection.contour;
  const partReturn = useRef<{
    mode: Mode;
    view: JobView;
    scrollTop: number;
    zoom: number;
    pan: Point;
  } | null>(null);

  const rotate = job.nesting?.allowRotation ?? true;
  const [sheetToolpaths, setSheetToolpaths] = useState<Record<string, boolean>>(
    {},
  );
  const [nestingProgress, setNestingProgress] =
    useState<NestingProgress | null>(null);
  const [engineReport, setEngineReport] = useState<NestingComparison | null>(null);
  const nestingStarted = useRef(0);
  const nestCheckpoint = useRef<{
    snapshot: Job;
    view: JobView;
    all: boolean;
    value: Job | Project;
  } | null>(null);
  const [nestingBusy, setNestingBusy] = useState(false);
  const [fillSearch, setFillSearch] = useState(false);
  const nestingWorker = useRef<Worker | null>(null),
    jobRef = useRef(job);
  jobRef.current = job;
  const [sheetSelection, setSheetSelection] = useState<{
    sheetId: string;
    ids: string[];
  }>({ sheetId: "", ids: [] });
  const [selected, setSelected] = useState<string | null>(null),
    [mode, setMode] = useState<Mode>("job"),
    [detailsOpen, setDetailsOpen] = useState(false),
    [tool, setTool] = useState<"select" | "nodes" | "pen" | "tabs" | "entry">(
      "select",
    ),
    [snap, setSnap] = useState(true),
    [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 }),
    [tab, setTab] = useState<"parts" | "issues">("parts"),
    [toast, setToast] = useState(""),
    [postingBusy, setPostingBusy] = useState(false),
    [postReport, setPostReport] = useState<PostReportData | null>(null),
    [palette, setPalette] = useState(false),
    [query, setQuery] = useState(""),
    [progress, setProgress] = useState(100),
    [playing, setPlaying] = useState(false),
    [draft, setDraft] = useState<Point[]>([]),
    [dxfUnits, setDxfUnits] = useState<"mm" | "in">("mm");
  const previewBed = mode === "part" ? BED : cuttingArea;
  const rulerStep = Math.max(
    50,
    Math.ceil(Math.max(previewBed.width, previewBed.height) / 1000) * 50,
  );
  useEffect(() => {
    const saved = library.settingDefaults?.["import.dxfUnits"];
    if (libraryReady && (saved === "mm" || saved === "in")) setDxfUnits(saved);
  }, [libraryReady]);
  const [history, setHistory] = useState<Job[]>([]),
    [future, setFuture] = useState<Job[]>([]);
  const [documents, setDocuments] = useState<JobDocument[]>(() => [
    newJobDocument(id(), job),
  ]);
  const [activeDocumentId, setActiveDocumentId] = useState(
    () => documents[0].id,
  );
  const currentDocument = useRef<JobDocument>(null!);
  currentDocument.current = {
    id: activeDocumentId,
    job,
    savedSnapshot,
    filePath,
    history,
    future,
    view: activeView,
    mode,
    zoom,
    pan,
    partPanel,
  };
  const captureDocument = () => currentDocument.current;
  const commitFocusedField = () => {
    if (document.activeElement instanceof HTMLElement)
      flushSync(() => (document.activeElement as HTMLElement)?.blur());
  };
  const liveDocuments = () =>
    documents.map((d) => (d.id === activeDocumentId ? captureDocument() : d));
  const dirtyTabs = useMemo(
    () => new Set(documents.filter((d) => d.id !== activeDocumentId && documentDirty(d)).map((d) => d.id)),
    [documents, activeDocumentId],
  );
  const allDocumentsDirty = dirty || dirtyTabs.size > 0;
  const [controlsId, setControlsId] = useState<string | null>(null);
  const [pixelsPerMm, setPixelsPerMm] = useState(1);
  const lastPaste = useRef({ text: "", sequence: 0 });
  const svg = useRef<SVGSVGElement>(null),
    importInput = useRef<HTMLInputElement>(null),
    openInput = useRef<HTMLInputElement>(null),
    libraryInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const wheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      const matrix = element.getScreenCTM();
      if (!matrix) return;
      const anchor = new DOMPoint(e.clientX, e.clientY).matrixTransform(
        matrix.inverse(),
      );
      const next = zoomPartAt(
        zoom,
        pan,
        anchor,
        zoom * (e.deltaY > 0 ? 1 / 1.1 : 1.1),
      );
      setZoom(next.zoom);
      setPan(next.pan);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [mode, libraryReady, zoom, pan.x, pan.y]);
  const drag = useRef<{
    id: string;
    point: Point;
    original: Project;
    originalJob?: Job;
    node?: [number, number];
    pan?: boolean;
    panOrigin?: Point;
    rotate?: { center: Point };
    changed?: boolean;
  } | null>(null);
  const current = project.parts.find((p) => p.id === selected);
  const selectionIds =
    activeView.kind === "sheet" &&
    sheetSelection.sheetId === activeView.id &&
    sheetSelection.ids.includes(selected ?? "")
      ? sheetSelection.ids
      : selected
        ? [selected]
        : [];
  const selectedParts = project.parts.filter((p) =>
    selectionIds.includes(p.id),
  );
  const showCutPreview =
    mode === "paths" || (mode === "part" && partPanel !== "geometry");
  const needsPreview = showCutPreview ||
    (detailsOpen && mode !== "job" && mode !== "library" && mode !== "mcp" && mode !== "machine");
  useEffect(() => {
    if (mode === "part" && !definition) {
      setMode("job");
      setSelected(null);
      setControlsId(null);
      setTool("select");
      setDraft([]);
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }, [mode, definition?.id]);
  const preview = useMemo(() => {
    const empty: ReturnType<typeof plan> = { operations: [], contourPlans: [], moves: [], cutLength: 0, abrasiveGrams: 0, minutes: 0, issues: [], pierces: [] };
    if (!needsPreview) return empty;
    try {
      const result = plan(project);
      if (
        activeSheet &&
        (origin.x < 0 ||
          origin.y < 0 ||
          origin.x + project.stock.width > cuttingArea.width ||
          origin.y + project.stock.height > cuttingArea.height)
      )
        result.issues.push("Sheet position extends outside the WAZER bed.");
      return result;
    } catch (e) {
      return { ...empty, issues: [String(e)] };
    }
  }, [needsPreview, project, origin.x, origin.y, cuttingArea.width, cuttingArea.height]);
  const cutPart = definition && mode === "part" && partPanel === "cuts" ? project.parts[0] : undefined;
  const tabsByContour = useMemo(() => cutPart
    ? transformed(cutPart).map((c, i) => editableTabs(cutPart, i, preview, c.points))
    : [], [cutPart, preview]);
  const copyCount = useMemo(() => cutPart ? placedCount(job, cutPart.id) : 0, [job.sheets, cutPart?.id]);
  const contourTabs = tabsByContour[contourIndex] ?? [];
  const cutContour = cutPart?.contours[contourIndex];
  function editPartContours(next: Part) {
    if (!cutPart) return;
    try {
      commitJob(editContourSettings(job, cutPart, next));
    } catch (error) {
      notify((error as Error).message);
    }
  }
  function changeCutContour(index: number, change: Partial<Part["contours"][number]>) {
    if (!cutPart?.contours[index]) return;
    editPartContours({ ...cutPart, contours: cutPart.contours.map((c, i) => i === index ? { ...c, ...change } : c) });
  }
  function deleteTab(ci: number, index: number | null) {
    const tabs = tabsByContour[ci];
    if (index === null || !tabs?.[index]) return;
    changeCutContour(ci, { tabMode: "manual", tabs: tabs.filter((_, i) => i !== index) });
    selectCut(ci);
    setTool("select");
  }
  const material = (
    key: keyof Project["material"],
    value: number | string | boolean,
  ) => {
    if (definition) {
      const old = job.materials.find((m) => m.id === definition.materialId)!;
      const record = {
        ...old,
        id:
          job.parts.some(
            (p) => p.id !== definition.id && p.materialId === old.id,
          ) || job.sheets.some((s) => s.materialId === old.id)
            ? id()
            : old.id,
        stockKey: old.stockKey ?? old.name,
        [key]: value,
        preset: undefined,
      };
      editJob(
        setPartMaterial(
          {
            ...job,
            materials: [
              ...job.materials.filter((m) => m.id !== record.id),
              record,
            ],
          },
          definition.id,
          record.id,
        ),
      );
    } else
      edit({
        ...project,
        material: { ...project.material, [key]: value, preset: undefined },
      });
  };
  function notify(s: string) {
    setToast(s);
  }
  useEffect(() => {
    window.jobFiles?.updateViewPreferences({
      units: u.unit,
      showFileLabels,
      stainedGlass,
      canPostSheet:
        activeView.kind === "sheet" &&
        !!activeSheet?.placements.length &&
        !nestingBusy &&
        !postingBusy,
      canPostAll:
        job.sheets.some((s) => s.placements.length) &&
        !nestingBusy &&
        !postingBusy,
    });
  }, [
    activeView.kind,
    activeSheet,
    job.sheets,
    nestingBusy,
    postingBusy,
    u.unit,
    showFileLabels,
    stainedGlass,
  ]);
  async function post(sheetId?: string) {
    if (postingBusy || nestingBusy) return;
    if (stainedGlass) {
      for (const sheet of job.sheets) {
        if (sheetId && sheet.id !== sheetId) continue;
        const mismatch = glassMismatch(job, sheet);
        if (mismatch) return notify(mismatch);
      }
    }
    setPostingBusy(true);
    try {
      const files = postJob(job, sheetId);
      let paths: string[];
      if (window.jobFiles) {
        const result = await window.jobFiles.post(job, sheetId);
        if (!result) return;
        paths = result.paths;
      } else if (sheetId) {
        download(files[0].filename, files[0].content, "text/plain");
        paths = [files[0].filename];
      } else {
        const archive = zipSync(
          Object.fromEntries(
            files.map((f) => [f.filename, strToU8(f.content)]),
          ),
        );
        const url = URL.createObjectURL(
          new Blob([new Uint8Array(archive).buffer], {
            type: "application/zip",
          }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = "wazer-sheets.zip";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        paths = files.map((f) => f.filename + " (wazer-sheets.zip)");
      }
      setPostReport({
        title: `Posted ${files.length} sheet${files.length === 1 ? "" : "s"}`,
        files: paths,
        estimates: files,
        issues: files.flatMap((f) =>
          f.warnings.map((s) => `${f.sheetName}: ${s}`),
        ),
      });
    } catch (error) {
      setPostReport({
        title: "Cannot post job",
        issues: (error as Error).message.split("\n"),
      });
    } finally {
      setPostingBusy(false);
    }
  }
  function setProject(next: Project) {
    setJob((previous) => editView(previous, activeView, next));
  }
  function commitJob(next: Job) {
    setHistory((h) => [...h.slice(-79), job]);
    setFuture([]);
    setJob(next);
  }
  function editJob(next: Job) {
    try {
      commitJob(parseJobEdit(job, next));
    } catch (e) {
      notify((e as Error).message);
    }
  }
  function manualSheetEdit(change: () => Job) {
    try {
      editJob(change());
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
  }
  function fitPart(part?: Part) {
    const b = part?.contours.length
      ? partBounds(part)
      : { x: 0, y: 0, width: 120, height: 80 };
    const fit = Math.min(
      MAX_PART_ZOOM,
      (BED.width + 48) / (b.width + 40),
      (BED.height + 44) / (b.height + 40),
    );
    setZoom(fit);
    setPan({
      x: b.x + b.width / 2 - (BED.width + 48) / fit / 2 + 24,
      y: b.y + b.height / 2 - (BED.height + 44) / fit / 2 + 22,
    });
  }
  useLayoutEffect(() => {
    if (mode !== "job" || !partReturn.current) return;
    const setup = document.querySelector(".job-setup");
    if (setup) setup.scrollTop = partReturn.current.scrollTop;
    partReturn.current = null;
  }, [mode]);
  function openView(next: JobView) {
    if (next.kind === "part") {
      if (mode !== "part") {
        partReturn.current = {
          mode, view: activeView, zoom, pan,
          scrollTop: document.querySelector(".job-setup")?.scrollTop ?? 0,
        };
        setPartPanel("geometry");
      }
      fitPart(job.parts.find((p) => p.id === next.id));
    }
    if (next.kind === "sheet" && mode === "part") {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
    setView(next);
    setSelected(next.kind === "part" ? next.id : null);
    setControlsId(null);
    setDraft([]);
    setTool("select");
    selectCut(-1);
    setPlaying(false);
    setMode(next.kind === "part" ? "part" : "job");
  }
  function closePart() {
    const target = partReturn.current;
    setView(target?.view ?? { kind: "sheet", id: job.sheets[0].id });
    setMode(target?.mode === "part" ? "part" : "job");
    setZoom(target?.zoom ?? 1);
    setPan(target?.pan ?? { x: 0, y: 0 });
    setSelected(null);
    setDraft([]);
    setTool("select");
    setControlsId(null);
  }
  function createPart() {
    const defaultMaterialId =
      activeSheet?.materialId ?? definition?.materialId ?? job.materials[0].id;
    const currentMaterial = job.materials.find(
      (m) => m.id === defaultMaterialId,
    )!;
    const defaults = matchingDefaultMaterial(
      library,
      currentMaterial,
    )?.settingDefaults;
    const result = newDefinition(
      {
        ...job,
        materials: job.materials.map((m) =>
          m.id === defaultMaterialId
            ? { ...m, settingDefaults: defaults ?? m.settingDefaults }
            : m,
        ),
      },
      activeSheet?.materialId ?? definition?.materialId ?? job.materials[0].id,
    );
    editJob(result.job);
    openView({ kind: "part", id: result.partId });
  }
  function useMaterial(record: JobMaterial) {
    editJob(applyJobMaterial(job, activeView, record));
    notify("Preset snapshot applied to job");
  }
  function updateLibrary(next: MaterialLibrary) {
    try {
      setLibrary(materialLibrarySchema.parse(next));
    } catch (e) {
      notify((e as Error).message);
    }
  }
  async function savePresets() {
    const current = materialLibrarySchema.parse(libraryRef.current);
    if (window.materialDatabase) await window.materialDatabase.save(current);
    else localStorage.setItem("wam-material-library", JSON.stringify(current));
    notify("Presets saved");
  }
  function edit(p: Project) {
    try {
      const valid = projectSchema.parse(p);
      const next = editView(job, activeView, valid);
      if (
        activeView.kind === "sheet" &&
        valid.parts.length >= project.parts.length
      )
        assertSheetSpacing(next, activeView.id);
      editJob(next);
      return true;
    } catch (e) {
      notify(`Invalid change: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
  function updatePart(change: Partial<Part>) {
    if (current)
      edit({
        ...project,
        parts: project.parts.map((p) =>
          p.id === selected ? { ...p, ...change } : p,
        ),
      });
  }
  function activateNodes() {
    if (!current) return;
    setPartPanel("geometry");
    if (definition && mode !== "part")
      openView({ kind: "part", id: definition.id });
    if (activeSheet && current?.definitionId) {
      openView({ kind: "part", id: current.definitionId });
    }
    setTool("nodes");
    setControlsId(null);
  }
  function undo() {
    if (history.length) {
      selectCut(contourIndex);
      setFuture((f) => [job, ...f]);
      setJob(history[history.length - 1]);
      setHistory((h) => h.slice(0, -1));
    }
  }
  function redo() {
    if (future.length) {
      setHistory((h) => [...h, job]);
      selectCut(contourIndex);
      setJob(future[0]);
      setFuture((f) => f.slice(1));
    }
  }
  function resetJobInteraction() {
    startupDefaultsApplied.current = true;
    setEngineReport(null);
    nestingWorker.current?.terminate();
    nestingWorker.current = null;
    setNestingBusy(false);
    setPlaying(false);
    setSelected(null);
    setControlsId(null);
    setDraft([]);
    setTool("select");
    lastPaste.current = { text: "", sequence: 0 };
  }
  function activateJob(loaded: Job, path: string | null, snapshot: string) {
    resetJobInteraction();
    const oldMaterial = loaded.materials.find(
      (m) => m.id === loaded.sheets[0].materialId,
    )!;
    const shared = parseJobEdit(loaded, {
      ...loaded,
      machineSettings: withDefaultMachineCosts(
        loaded.machine,
        loaded.machineSettings,
      ),
      sharedSetup: true,
      tabRules: loaded.tabRules ?? {
        ...materialTabDefaults(oldMaterial),
        automaticWidth: false,
      },
    });
    setJob(shared);
    setSavedSnapshot(path === null ? JSON.stringify(shared) : snapshot);
    if (
      !loaded.sharedSetup &&
      (loaded.parts.some((p) => p.materialId !== loaded.sheets[0].materialId) ||
        loaded.sheets.some(
          (s) =>
            s.stock.width !== loaded.sheets[0].stock.width ||
            s.stock.height !== loaded.sheets[0].stock.height,
        ))
    )
      notify(
        "Job now shares the first sheet’s material and size across all parts and sheets. Review and save the updated job.",
      );
    setFilePath(path);
    setHistory([]);
    setFuture([]);
    setView({ kind: "sheet", id: loaded.sheets[0].id });
    setMode("job");
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }
  function restoreDocument(doc: JobDocument) {
    resetJobInteraction();
    setJob(doc.job);
    setFilePath(doc.filePath);
    setSavedSnapshot(doc.savedSnapshot);
    setHistory(doc.history);
    setFuture(doc.future);
    setView(doc.view);
    setMode(doc.mode);
    setZoom(doc.zoom);
    setPan(doc.pan);
    setPartPanel(doc.partPanel);
    setActiveDocumentId(doc.id);
    setSheetSelection({ sheetId: "", ids: [] });
    selectCut(-1);
    setPostReport(null);
    setMaterialEditor(null);
    partReturn.current = null;
    setToast("");
  }
  function switchDocument(targetId: string) {
    if (
      targetId === activeDocumentId ||
      documentBusy.current ||
      savingRef.current ||
      nestingBusy ||
      postingBusy
    )
      return;
    commitFocusedField();
    const target = documents.find((d) => d.id === targetId);
    if (!target) return;
    setDocuments(liveDocuments());
    restoreDocument(target);
  }
  function openDocument(loaded: Job, path: string | null, documentId = id()) {
    if (path && window.jobFiles) {
      const existing = liveDocuments().find((d) =>
        sameJobPath(d.filePath, path),
      );
      if (existing) {
        if (existing.id !== activeDocumentId) {
          setDocuments(liveDocuments());
          restoreDocument(existing);
        }
        void window.jobFiles?.reset(documentId);
        return;
      }
    }
    const doc = newJobDocument(documentId, loaded, path);
    setDocuments([...liveDocuments(), doc]);
    setActiveDocumentId(documentId);
    activateJob(loaded, path, doc.savedSnapshot);
    setSheetSelection({ sheetId: "", ids: [] });
    selectCut(-1);
    setPostReport(null);
    setMaterialEditor(null);
    setPartPanel("geometry");
  }
  async function saveDocument(doc: JobDocument) {
    try {
      let path = doc.filePath;
      if (window.jobFiles) {
        const result = await window.jobFiles.save(doc.job, false, doc.id);
        if (!result) return false;
        path = result.path;
      } else {
        path = jobFilename(doc.job.name, true);
        download(path, JSON.stringify(doc.job, null, 2));
      }
      const saved = {
        ...doc,
        filePath: path,
        savedSnapshot: JSON.stringify(doc.job),
      };
      setDocuments((previous) =>
        previous.map((d) => (d.id === doc.id ? saved : d)),
      );
      if (doc.id === activeDocumentId) {
        setFilePath(path);
        setSavedSnapshot(saved.savedSnapshot);
      }
      return true;
    } catch (error) {
      notify("Could not save job: " + (error as Error).message);
      return false;
    }
  }
  async function confirmDocument(doc: JobDocument) {
    if (!documentDirty(doc)) return true;
    if (window.jobFiles) {
      const choice = await window.jobFiles.confirmDiscard(doc.job.name);
      if (choice === "cancel") return false;
      return choice !== "save" || (await saveDocument(doc));
    }
    return window.confirm(`Discard unsaved changes to ${doc.job.name}?`);
  }
  async function closeDocument(targetId: string) {
    if (documentBusy.current || savingRef.current || nestingBusy || postingBusy)
      return;
    commitFocusedField();
    documentBusy.current = true;
    try {
      const all = liveDocuments(),
        target = all.find((d) => d.id === targetId);
      if (!target || !(await confirmDocument(target))) return;
      let remaining = all.filter((d) => d.id !== targetId);
      if (!remaining.length)
        remaining = [
          newJobDocument(
            id(),
            applyNewJobDefaults(
              newJob(
                library.defaultMachine ?? "desktop",
                library.machines?.[library.defaultMachine ?? "desktop"] ??
                  defaultMachineSettings(library.defaultMachine ?? "desktop"),
              ),
              library,
            ),
          ),
        ];
      setDocuments(remaining);
      if (targetId === activeDocumentId)
        restoreDocument(
          remaining[
            Math.min(
              all.findIndex((d) => d.id === targetId),
              remaining.length - 1,
            )
          ],
        );
      await window.jobFiles?.reset(targetId);
    } finally {
      documentBusy.current = false;
    }
  }
  function save(saveAs = false): Promise<boolean> {
    if (savingRef.current) return savingRef.current;
    const work = (async () => {
      const snapshot = jobSchema.parse(jobRef.current);
      try {
        if (window.jobFiles) {
          const result = await window.jobFiles.save(
            snapshot,
            saveAs,
            activeDocumentId,
          );
          if (!result) return false;
          setFilePath(result.path);
        } else {
          const name = jobFilename(snapshot.name, true);
          download(name, JSON.stringify(snapshot, null, 2));
          setFilePath(name);
        }
        setSavedSnapshot(JSON.stringify(snapshot));
        notify("Job saved");
        return JSON.stringify(jobRef.current) === JSON.stringify(snapshot);
      } catch (error) {
        notify("Could not save job: " + (error as Error).message);
        return false;
      }
    })();
    savingRef.current = work;
    void work.finally(() => {
      savingRef.current = null;
    });
    return work;
  }
  async function documentAction(command: string) {
    if (["new", "open", "save", "save-as", "close"].includes(command))
      commitFocusedField();
    if (command === "close-tab") {
      await closeDocument(activeDocumentId);
      return;
    }
    if (command === "next-tab" || command === "previous-tab") {
      const index = documents.findIndex((d) => d.id === activeDocumentId);
      switchDocument(
        documents[
          (index + (command === "next-tab" ? 1 : documents.length - 1)) %
            documents.length
        ].id,
      );
      return;
    }

    if (command === "select-all") {
      if (isTextEditingTarget(document.activeElement))
        document.execCommand("selectAll");
      else if (activeView.kind === "sheet") {
        setSheetSelection({
          sheetId: activeView.id,
          ids: project.parts.map((p) => p.id),
        });
        setSelected(project.parts[0]?.id ?? null);
        setControlsId(null);
      }
      return;
    }
    if (command === "post-all") {
      void post();
      return;
    }
    if (command === "post-sheet") {
      if (activeView.kind === "sheet") void post(activeView.id);
      return;
    }
    if (command === "machine-settings" || command === "import-settings") {
      setMode("machine");
      setSelected(null);
      setControlsId(null);
      setTool("select");
      if (command === "import-settings")
        setTimeout(
          () =>
            document
              .getElementById("import-settings")
              ?.scrollIntoView({ block: "start" }),
          0,
        );
      return;
    }
    if (command === "units-mm" || command === "units-in") {
      updateLibrary({
        ...library,
        displayUnits: command === "units-in" ? "in" : "mm",
      });
      return;
    }
    if (command === "toggle-stained-glass") {
      updateLibrary({ ...library, stainedGlass: !stainedGlass });
      return;
    }
    if (command === "toggle-labels") {
      updateLibrary({ ...library, showFileLabels: !showFileLabels });
      return;
    }
    if (command === "commands") {
      setPalette(true);
      return;
    }
    if (command === "export-svg") {
      download("layout.svg", svgExport(project), "image/svg+xml");
      return;
    }

    if (command === "save" || command === "save-as") {
      if (command === "save" && (mode === "library" || mode === "material")) {
        try {
          await savePresets();
        } catch (error) {
          notify("Could not save presets: " + (error as Error).message);
        }
        return;
      }
      await save(command === "save-as");
      return;
    }
    if (documentBusy.current || savingRef.current || nestingBusy || postingBusy)
      return;
    documentBusy.current = true;
    try {
      if (command === "new") {
        openDocument(
          applyNewJobDefaults(
            newJob(
              library.defaultMachine ?? "desktop",
              library.machines?.[library.defaultMachine ?? "desktop"] ??
                defaultMachineSettings(library.defaultMachine ?? "desktop"),
            ),
            library,
          ),
          null,
        );
      } else if (command === "open") {
        if (window.jobFiles) {
          const documentId = id();
          const result = await window.jobFiles.open(documentId);
          if (result)
            openDocument(result.job, result.path, documentId);
        } else openInput.current?.click();
      } else if (command === "close") {
        for (const doc of liveDocuments())
          if (!(await confirmDocument(doc))) return;
        window.jobFiles?.close();
      }
    } catch (error) {
      notify("Could not open job: " + (error as Error).message);
    } finally {
      documentBusy.current = false;
    }
  }
  function add(shape: "rect" | "circle") {
    if (mode !== "part" || !definition) {
      const result = newDefinition(
        job,
        activeSheet?.materialId ?? job.materials[0].id,
      );
      editJob({
        ...result.job,
        parts: result.job.parts.map((p) =>
          p.id === result.partId
            ? {
                ...p,
                name: shape === "rect" ? "Rectangle" : "Circle",
                contours: [shape === "rect" ? rectangle() : circle()],
              }
            : p,
        ),
      });
      openView({ kind: "part", id: result.partId });
      return;
    }

    const part = makePart(
      shape === "rect" ? "Rectangle" : "Circle",
      [shape === "rect" ? rectangle() : circle()],
      20 + project.parts.length * 3,
      20 + project.parts.length * 3,
    );
    edit({ ...project, parts: [...project.parts, part] });
    setSelected(activeView.kind === "part" ? activeView.id : part.id);
    setTool("select");
  }
  function duplicate() {
    if (!current) return;
    const copies = selectedParts.map((p) => ({
      ...structuredClone(p),
      id: id(),
      name: p.name + " copy",
      x: p.x + 8,
      y: p.y + 8,
    }));
    if (!edit({ ...project, parts: [...project.parts, ...copies] })) return;
    setSelected(activeView.kind === "part" ? activeView.id : copies[0].id);
    if (activeView.kind === "sheet")
      setSheetSelection({
        sheetId: activeView.id,
        ids: copies.map((p) => p.id),
      });
    setControlsId(null);
  }
  function pasteText(text: string) {
    try {
      const sequence =
        lastPaste.current.text === text ? lastPaste.current.sequence + 1 : 1;
      const result = pastePartClipboard(project, text, sequence);
      if (!edit(result.project)) return;
      lastPaste.current = { text, sequence };
      setSelected(activeView.kind === "part" ? activeView.id : result.ids[0]);
      if (activeView.kind === "sheet")
        setSheetSelection({ sheetId: activeView.id, ids: result.ids });
      setControlsId(null);
      setDraft([]);
      setTool("select");
      notify(`${result.ids.length === 1 ? "Part" : "Parts"} pasted`);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  async function copyPart() {
    if (!current) return notify("Select a part to copy");
    try {
      const text = encodePartClipboard(selectedParts);
      if (window.partClipboard) await window.partClipboard.copy(text);
      else {
        const write = (e: ClipboardEvent) => {
          e.clipboardData?.setData("text/plain", text);
          e.preventDefault();
        };
        document.addEventListener("copy", write, true);
        let copied = false;
        try {
          copied = document.execCommand("copy");
        } finally {
          document.removeEventListener("copy", write, true);
        }
        if (!copied) throw Error("Copy unavailable");
      }
      lastPaste.current = { text: "", sequence: 0 };
      notify(
        selectedParts.length > 1
          ? `${selectedParts.length} parts copied`
          : "Part copied",
      );
    } catch {
      notify(
        "Clipboard access is unavailable. Select the part and use Ctrl+C.",
      );
    }
  }
  function pasteParts() {
    if (window.partClipboard) window.partClipboard.paste();
    else if (!document.execCommand("paste"))
      notify("Press Ctrl+V over the canvas to paste parts.");
  }
  function remove() {
    if (current) {
      edit({
        ...project,
        parts: project.parts.filter((p) => !selectionIds.includes(p.id)),
      });
      setSelected(null);
      setControlsId(null);
    }
  }
  function stopNest(keep: boolean) {
    const checkpoint = nestCheckpoint.current;
    nestingWorker.current?.terminate();
    nestingWorker.current = null;
    setNestingBusy(false);
    nestCheckpoint.current = null;
    if (keep && checkpoint && jobRef.current === checkpoint.snapshot) {
      editJob(
        checkpoint.all
          ? (checkpoint.value as Job)
          : editView(
              checkpoint.snapshot,
              checkpoint.view,
              checkpoint.value as Project,
            ),
      );
      setMode("job");
      setSelected(null);
      notify("Stopped search and kept the best available layout");
    } else
      notify(
        keep
          ? "Search stopped; current job kept"
          : "Search cancelled; current job kept",
      );
  }
  function runNest(all = false, sheetId?: string, fill = false) {
    if (nestingBusy) return;
    const outputsJob = all || fill;
    const targetView: JobView = sheetId
      ? { kind: "sheet", id: sheetId }
      : activeView;
    const targetProject = sheetId ? viewProject(job, targetView) : project;
    if (outputsJob ? !job.parts.length : !targetProject.parts.length)
      return notify("Add parts first");
    if (!all && targetView.kind === "part")
      return notify("Open a sheet to nest placed copies");
    let input: Job | Project = outputsJob ? job : { ...targetProject, nesting: job.nesting };
    if (stainedGlass) {
      if (outputsJob) {
        try {
          input = glassNestingJob(job, fill ? sheetId : undefined);
        } catch (error) {
          return notify((error as Error).message);
        }
      } else {
        const mismatch = glassMismatch(job, job.sheets.find(s => s.id === targetView.id)!);
        if (mismatch) return notify(mismatch);
      }
    }
    const snapshot = job,
      viewAtStart = targetView;
    nestingStarted.current = Date.now();
    setNestingProgress(null);
    setFillSearch(fill);
    setEngineReport(null);
    nestCheckpoint.current = null;
    setNestingBusy(true);
    const worker = new Worker(new URL("./nesting.worker.ts", import.meta.url), {
      type: "module",
    });
    const searchId = crypto.randomUUID();
    const terminate = worker.terminate.bind(worker);
    worker.terminate = () => {
      window.nestingEngines?.stop(searchId);
      terminate();
    };
    nestingWorker.current = worker;
    const finish = () => {
      worker.terminate();
      nestingWorker.current = null;
      setNestingBusy(false);
      nestCheckpoint.current = null;
    };
    worker.onmessage = (e) => {
      if (e.data.type === "engine" && window.nestingEngines) {
        const {name, problem, deadline, workers} = e.data;
        void window.nestingEngines.run(searchId,name,problem,deadline,workers)
          .catch((e: Error) => ({ error:e.message }))
          .then(result => {
            if(nestingWorker.current === worker) worker.postMessage({type:"engine-result",name,result});
          });
        return;
      }
      if (e.data.type === "progress") {
        setNestingProgress(e.data.progress);
        if (e.data.checkpoint)
          nestCheckpoint.current = {
            snapshot,
            view: viewAtStart,
            all: outputsJob,
            value: e.data.checkpoint,
          };
        return;
      }
      finish();
      if (!e.data.ok) return notify(e.data.error);
      if (jobRef.current !== snapshot)
        return notify("Job changed during nesting; result was not applied");
      const report = e.data.report;
      if (report?.trials?.length)
        setEngineReport({
          scope: all && !fill ? "job" : snapshot.sheets.find(s => s.id === (sheetId ?? viewAtStart.id))?.name ?? "sheet",
          winner: report.winner,
          bestMethods: report.bestMethods,
          trials: report.trials,
          objective: snapshot.nesting?.objective ?? "compact",
        });
      if (fill && !report.placed)
        return notify(
          report.timedOut
            ? "No parts placed within the nesting time limit"
            : "No parts fit with the current nesting settings",
        );
      if (outputsJob) {
        editJob(e.data.value);
        setView({
          kind: "sheet",
          id:
            (fill
              ? sheetId
              : e.data.value.sheets.find(
                  (s: Job["sheets"][number]) => s.placements.length,
                )?.id) ?? e.data.value.sheets[0].id,
        });
      } else {
        editJob(editView(snapshot, viewAtStart, e.data.value));
        setView(viewAtStart);
      }
      setMode("job");
      setSelected(null);
      const remaining =
          report?.unplaced?.reduce(
            (n: number, p: { quantity: number }) => n + p.quantity,
            0,
          ) ?? 0;
      notify(
        (fill
          ? `Filled ${snapshot.sheets.find(s => s.id === sheetId)?.name ?? "sheet"} with ${report.placed} copies`
          : remaining
          ? `Kept ${report.placed} of ${report.total} copies; ${remaining} remain unplaced (${report.timedOut ? "time limit reached" : report.reason === "sheet-limit" ? "sheet limit reached" : "no better placement found"}).`
          : `Nesting complete: ${report?.placed ?? project.parts.length} copies placed`) +
          (report?.bestMethods?.length ? ` · ${report.winner}${report.bestMethods.length > 1 ? " (tied)" : ""}` : ""),
      );
    };
    worker.onerror = () => {
      finish();
      notify("Nesting worker failed; job was preserved");
    };
    const start = (processors: number, native: boolean) => {
      if (nestingWorker.current !== worker) return;
      worker.postMessage({
        fillSheetId: fill ? sheetId : undefined,
        processors, native,
        value: input,
        rotate,
      });
    };
    if (window.nestingEngines)
      void window.nestingEngines.capacity().then(
        ({processors,native}) => start(processors,native),
        () => start(navigator.hardwareConcurrency,false),
      );
    else start(navigator.hardwareConcurrency,false);
  }
  function finishPen(closed = true) {
    if (draft.length < 2) return;
    const p = makePart(
      "Drawn path",
      [{ points: draft, closed: closed && draft.length > 2, hole: false }],
      0,
      0,
    );
    if (!p.contours[0].closed) p.cut = "centerline";
    edit({ ...project, parts: [...project.parts, p] });
    setSelected(activeView.kind === "part" ? activeView.id : p.id);
    setDraft([]);
    setTool("select");
  }
  useEffect(() => {
    window.jobFiles?.setDirty(allDocumentsDirty);
    document.title = `${dirty ? "* " : ""}${job.name} — Wam Local`;
  }, [allDocumentsDirty, dirty, job.name, savedSnapshot, serializedJob]);
  useEffect(() =>
    window.jobFiles?.onCommand((command) => {
      void documentAction(command);
    }),
  );
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (allDocumentsDirty && !window.jobFiles) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [allDocumentsDirty]);
  useEffect(() => {
    let active = true;
    setLibraryLoadError("");
    (async () => {
      let loaded = true;
      try {
        if (window.materialDatabase) {
          desktopLibraryLoad.current ??= window.materialDatabase
            .load()
            .then((db) => materialLibrarySchema.parse(db));
          const next = await desktopLibraryLoad.current;
          if (active) {
            persistedLibrary.current = next;
            setLibrary(next);
          }
        }
      } catch (e) {
        desktopLibraryLoad.current = null;
        loaded = false;
        if (active)
          setLibraryLoadError(
            "Could not load material database: " + (e as Error).message,
          );
      } finally {
        if (active) setLibraryReady(loaded);
      }
    })();
    return () => {
      active = false;
    };
  }, [libraryLoadAttempt]);
  useEffect(() => {
    if (!libraryReady || library === persistedLibrary.current) return;
    persistedLibrary.current = library;
    if (!window.materialDatabase)
      try {
        localStorage.setItem("wam-material-library", JSON.stringify(library));
      } catch {
        if (!window.materialDatabase)
          notify(
            "Material presets could not be saved locally. Export a backup.",
          );
      }
    if (window.materialDatabase)
      void window.materialDatabase
        .save(library)
        .catch(() =>
          notify("Material database could not be saved; export a backup."),
        );
  }, [library, libraryReady]);
  useEffect(() => () => nestingWorker.current?.terminate(), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(
      () =>
        setProgress((p) => {
          if (p >= 100) {
            setPlaying(false);
            return 100;
          }
          return Math.min(100, p + 0.6);
        }),
      50,
    );
    return () => clearInterval(t);
  }, [playing]);
  useEffect(() => {
    const measure = () => {
      const m = svg.current?.getScreenCTM();
      if (m) setPixelsPerMm(Math.hypot(m.a, m.b) || 1);
    };
    const observer = new ResizeObserver(measure);
    if (svg.current) observer.observe(svg.current);
    measure();
    return () => observer.disconnect();
  }, [mode, zoom, pan.x, pan.y, project.stock.width, project.stock.height]);
  useEffect(() => {
    const copy = (e: ClipboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (
        isTextEditingTarget(e.target) ||
        window.getSelection()?.toString() ||
        !current ||
        !e.clipboardData
      )
        return;
      try {
        const text = encodePartClipboard(selectedParts);
        e.clipboardData.setData("text/plain", text);
        e.clipboardData.setData(PART_CLIPBOARD_MIME, text);
        e.preventDefault();
        lastPaste.current = { text: "", sequence: 0 };
        notify(
          selectedParts.length > 1
            ? `${selectedParts.length} parts copied`
            : "Part copied",
        );
      } catch (error) {
        e.preventDefault();
        notify((error as Error).message);
      }
    };
    const paste = (e: ClipboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (isTextEditingTarget(e.target) || !e.clipboardData) return;
      const text =
        e.clipboardData.getData(PART_CLIPBOARD_MIME) ||
        e.clipboardData.getData("text/plain");
      if (!text) return;
      e.preventDefault();
      pasteText(text);
    };
    window.addEventListener("copy", copy);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("copy", copy);
      window.removeEventListener("paste", paste);
    };
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (document.querySelector("dialog[open]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        ["s", "o", "n"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        void documentAction(
          e.key.toLowerCase() === "s"
            ? e.shiftKey
              ? "save-as"
              : "save"
            : e.key.toLowerCase() === "o"
              ? "open"
              : "new",
        );
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key === "Tab" || e.key.toLowerCase() === "w")
      ) {
        e.preventDefault();
        void documentAction(
          e.key.toLowerCase() === "w"
            ? "close-tab"
            : e.shiftKey
              ? "previous-tab"
              : "next-tab",
        );
        return;
      }
      if (isTextEditingTarget(e.target)) return;
      const cmd = e.ctrlKey || e.metaKey;
      const pressed = e.key.toLowerCase();
      if (
        cmd &&
        pressed === "a" &&
        mode === "job" &&
        activeView.kind === "sheet"
      ) {
        e.preventDefault();
        setSheetSelection({
          sheetId: activeView.id,
          ids: project.parts.map((p) => p.id),
        });
        setSelected(project.parts[0]?.id ?? null);
        setControlsId(null);
      } else if (cmd && pressed === "s") {
        e.preventDefault();
        save();
      } else if (cmd && pressed === "z") {
        e.preventDefault();
        e.shiftKey ? redo() : undo();
      } else if (cmd && pressed === "d") {
        e.preventDefault();
        duplicate();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (mode === "part" && partPanel === "cuts") {
          if (!e.repeat) deleteTab(contourIndex, cutSelection.tab);
        } else remove();
      } else if (e.key === "Escape") {
        setDraft([]);
        setTool("select");
        setPalette(false);
        setControlsId(null);
      } else if (e.key === "Enter" && tool === "pen") finishPen(!e.shiftKey);
      else if (!cmd && e.key === "v") setTool("select");
      else if (!cmd && e.key === "n") {
        activateNodes();
        setControlsId(null);
      } else if (!cmd && e.key === "p") {
        if (mode !== "part") createPart();
        setPartPanel("geometry");
        setTool("pen");
        setControlsId(null);
      } else if (current && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const n = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowRight" ? n : e.key === "ArrowLeft" ? -n : 0;
        const dy = e.key === "ArrowDown" ? n : e.key === "ArrowUp" ? -n : 0;
        edit({
          ...project,
          parts: project.parts.map((p) =>
            selectionIds.includes(p.id)
              ? { ...p, x: p.x + dx, y: p.y + dy }
              : p,
          ),
        });
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function point(e: { clientX: number; clientY: number }, useSnap = true) {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const world = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      matrix.inverse(),
    );
    const p = { x: world.x - origin.x, y: world.y - origin.y };
    return {
      x: snap && useSnap ? Math.round(p.x) : p.x,
      y: snap && useSnap ? Math.round(p.y) : p.y,
    };
  }
  function endDrag() {
    const completed = drag.current;
    if (completed && !completed.pan && completed.changed) {
      setHistory((h) => [...h.slice(-79), completed.originalJob ?? job]);
      setFuture([]);
    }
    drag.current = null;
  }
  async function onImport(files: File[]) {
    if (!files.length) return;
    const base = jobRef.current;
    const parts: Part[] = [],
      failures: string[] = [],
      notices: string[] = [];
    const { importDxf } = await import("../core/import");
    const { importSvgArtwork } = await import("../core/svg-artwork");
    const { embedSvgAssets, loadDxfImages, fileDataUrl, decodeRaster } =
      await import("../core/import-assets");
    const { decodeDxf } = await import("../core/dxf-decode");
    const settings = library.importSettings ?? defaultImportSettings();
    const consumedAssets = new Set<File>();
    const drawingFiles = files.filter((f) =>
      /\.(svg|dxf|step|stp)$/i.test(f.name),
    );
    for (const file of [
      ...drawingFiles,
      ...files.filter((f) => !drawingFiles.includes(f)),
    ]) {
      try {
        if (consumedAssets.has(file)) continue;
        if (file.size > 10_000_000) throw Error("File exceeds 10 MB");
        const resolve = async (reference: string) => {
          if (reference.startsWith("data:")) return reference;
          const basename = decodeURIComponent(reference.split(/[?#]/)[0])
            .replace(/\\/g, "/")
            .split("/")
            .at(-1)
            ?.toLowerCase();
          const included = files.find(
            (f) => f !== file && f.name.toLowerCase() === basename,
          );
          if (included) {
            consumedAssets.add(included);
            return fileDataUrl(included);
          }
          return window.importAssets
            ? window.importAssets.resolve(file, reference)
            : null;
        };
        if (/\.(step|stp)$/i.test(file.name)) {
          const { importStep } = await import("../core/import-step");
          const part = await importStep(
            await file.arrayBuffer(),
            file.name,
            settings.curveToleranceMm,
          );
          parts.push(part);
          if (part.stepSource!.bodyCount > 1)
            notices.push(
              `${file.name}: multiple bodies; only the selected cutting face was imported. Choose another face in the part editor.`,
            );
          continue;
        }
        if (/\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)) {
          const data = await fileDataUrl(file),
            image = await decodeRaster(data);
          parts.push(
            await importSvgArtwork(
              `<svg xmlns="http://www.w3.org/2000/svg" width="${(image.width / 96) * 25.4}mm" height="${(image.height / 96) * 25.4}mm" viewBox="0 0 ${image.width} ${image.height}"><image width="${image.width}" height="${image.height}" href="${data}"/></svg>`,
              file.name,
              settings,
              (m) => notices.push(m),
            ),
          );
          notices.push(
            `${file.name}: image size assumes 96 pixels/inch; adjust the part scale if needed.`,
          );
          continue;
        }
        if (!/\.(svg|dxf)$/i.test(file.name))
          throw Error("This supporting asset was not referenced by a drawing.");
        const source = file.name.toLowerCase().endsWith(".dxf")
          ? decodeDxf(await file.arrayBuffer())
          : await file.text();
        parts.push(
          file.name.toLowerCase().endsWith(".dxf")
            ? importDxf(
                source,
                file.name,
                dxfUnits,
                (message) => notices.push(`${file.name}: ${message}`),
                settings.curveToleranceMm,
                settings,
                await loadDxfImages(source, resolve),
              )
            : await importSvgArtwork(
                await embedSvgAssets(source, resolve),
                file.name,
                settings,
                (message) => notices.push(`${file.name}: ${message}`),
              ),
        );
      } catch (error) {
        failures.push(`${file.name}: ${(error as Error).message}`);
      }
    }
    if (jobRef.current !== base) {
      notify(
        "Job changed during import. Select the files again to import into the current job.",
      );
      return;
    }
    if (parts.length) {
      if (mode === "job" || files.length > 1) {
        const materialId = activeSheet?.materialId ?? base.materials[0].id;
        const currentMaterial = base.materials.find((m) => m.id === materialId)!;
        const defaults = matchingDefaultMaterial(library, currentMaterial) ?? currentMaterial;
        editJob({
          ...base,
          parts: [
            ...base.parts,
            ...parts.map((p) => ({
              ...newPartDefaults(p, defaults),
              materialId,
              quantity: 1,
            })),
          ],
        });
        setMode("job");
        setSelected(null);
      } else {
        edit({ ...project, parts: [...project.parts, ...parts] });
        setSelected(activeView.kind === "part" ? activeView.id : parts[0].id);
      }
    }
    notify(
      `${parts.length} of ${files.length - consumedAssets.size} drawings imported${consumedAssets.size ? `; ${consumedAssets.size} supporting assets embedded` : ""}${[...failures, ...notices].length ? " - " + [...failures, ...notices].join(" - ") : ""}`,
    );
  }
  const visible = useMemo(() => pathRuns(preview.moves.slice(
    0, Math.ceil((preview.moves.length * progress) / 100),
  )), [preview.moves, progress]);
  const commands = [
    {
      name: "Machine settings",
      action: () => documentAction("machine-settings"),
    },
    {
      name: "Import settings",
      action: () => documentAction("import-settings"),
    },
    { name: "Display units: inches", action: () => documentAction("units-in") },
    { name: stainedGlass ? "Disable stained glass mode" : "Enable stained glass mode", action: () => documentAction("toggle-stained-glass") },
    {
      name: "Display units: millimeters",
      action: () => documentAction("units-mm"),
    },
    {
      name: showFileLabels ? "Hide file labels" : "Show file labels",
      action: () => documentAction("toggle-labels"),
    },
    {
      name: "Import SVG / DXF / STEP / image",
      action: () => importInput.current?.click(),
    },
    { name: "Save job", action: () => save() },
    { name: "Save job as…", action: () => save(true) },
    { name: "New job", action: () => documentAction("new") },
    { name: "Open job", action: () => documentAction("open") },
    { name: "Nest job", action: () => runNest(true) },
    { name: "Add rectangle", action: () => add("rect") },
    { name: "Add circle", action: () => add("circle") },
    {
      name: "Export SVG layout",
      action: () => download("layout.svg", svgExport(project), "image/svg+xml"),
    },
    { name: "Undo", action: undo },
    { name: "Redo", action: redo },
    {
      name: "Copy selected part",
      action: () => {
        void copyPart();
      },
    },
    {
      name: "Paste parts",
      action: () => {
        void pasteParts();
      },
    },
  ].filter((c) => {
    const editable =
      mode === "job" ||
      mode === "nest" ||
      (mode === "part" && partPanel === "geometry");
    if (c.name === "Copy selected part") return editable && !!current;
    if (c.name === "Paste parts") return editable;
    if (
      c.name === "Import SVG / DXF / STEP / image" ||
      c.name === "Add rectangle" ||
      c.name === "Add circle"
    )
      return mode === "job" || (mode === "part" && partPanel === "geometry");
    if (c.name === "Nest job")
      return (mode === "job" || mode === "nest") && job.parts.length > 0;
    if (c.name === "Export SVG layout")
      return (
        mode === "job" ||
        mode === "nest" ||
        mode === "paths" ||
        mode === "sheets"
      );
    if (c.name === "Undo") return history.length > 0 && editable;
    if (c.name === "Redo") return future.length > 0 && editable;
    return true;
  });
  if (!libraryReady)
    return (
      <main className="workspace-startup">
        {libraryLoadError ? (
          <>
            <p role="alert">{libraryLoadError}</p>
            <button onClick={() => setLibraryLoadAttempt((n) => n + 1)}>
              Retry loading presets
            </button>
          </>
        ) : (
          <p role="status">Opening workspace…</p>
        )}
      </main>
    );
  return (
    <DisplayUnitsContext.Provider value={u}>
      <SettingDefaultsProvider
        library={library}
        onChange={updateLibrary}
        onMessage={notify}
      >
        {materialEditor && (
          <JobMaterialDialog
            mode={materialEditor.mode}
            current={materialEditor.material}
            library={library}
            onClose={() => setMaterialEditor(null)}
            onSave={(profiles, selected) => {
              const result = saveJobMaterialProfiles(
                library,
                job,
                profiles,
                selected,
              );
              updateLibrary(result.library);
              editJob(result.job);
              setMaterialEditor(null);
            }}
          />
        )}
        <div className="app">
          <div className="job-tabs" role="tablist" aria-label="Open jobs">
            {liveDocuments().map((doc) => (
              <div
                className={`job-tab ${doc.id === activeDocumentId ? "active" : ""}`}
                key={doc.id}
              >
                <button
                  id={`job-tab-${doc.id}`}
                  role="tab"
                  aria-controls="job-tab-panel"
                  tabIndex={doc.id === activeDocumentId ? 0 : -1}
                  aria-selected={doc.id === activeDocumentId}
                  title={doc.filePath ?? doc.job.name}
                  disabled={nestingBusy || postingBusy}
                  onClick={() => switchDocument(doc.id)}
                >
                  {doc.job.name}
                  {(doc.id === activeDocumentId ? dirty : dirtyTabs.has(doc.id)) ? " *" : ""}
                </button>
                <button
                  className="close-job-tab"
                  aria-label={`Close job ${doc.job.name}`}
                  title="Close job tab"
                  disabled={nestingBusy || postingBusy}
                  onClick={() => void closeDocument(doc.id)}
                >
                  ×
                </button>
              </div>
            ))}
            <button
              className="new-job-tab"
              aria-label="New job tab"
              title="New job tab (Ctrl+N)"
              disabled={nestingBusy || postingBusy}
              onClick={() => void documentAction("new")}
            >
              +
            </button>
          </div>
          <div
            key={activeDocumentId}
            id="job-tab-panel"
            role="tabpanel"
            aria-labelledby={`job-tab-${activeDocumentId}`}
            className={`body ${mode === "part" ? "part-editor" : ""}`}
          >
            <nav className="rail">
              {(
                [
                  { key: "job", icon: <Briefcase />, name: "Jobs" },
                  { key: "library", icon: <Database />, name: "Presets" },
                  { key: "mcp", icon: <Terminal />, name: "MCP" },
                  { key: "machine", icon: <Settings2 />, name: "Machine" },
                ] as const
              ).map((item) => (
                <button
                  title={item.name}
                  key={item.key}
                  onClick={() => {
                    if (item.key === "job" && activeView.kind === "part")
                      openView({ kind: "sheet", id: job.sheets[0].id });
                    setSelected(null);
                    setControlsId(null);
                    setTool("select");
                    setPlaying(false);
                    setMode(item.key);
                  }}
                  className={mode === item.key ? "selected" : ""}
                >
                  {item.icon}
                  <span>{item.name}</span>
                </button>
              ))}
            </nav>
            {!["library", "mcp", "machine"].includes(mode) && (
              <aside
                className={`inspector ${mode === "job" ? "job-sidebar" : ""}`}
              >
                {mode !== "part" && <div className="panel-heading">
                  <span>WORKSPACE</span>
                  <Settings2 size={14} />
                </div>}
                <div className={mode === "part" ? "part-editor-context" : undefined}>
                  <h2>
                    {
                      {
                        job: "Jobs",
                        sheets: "Sheets",
                        library: "Presets",
                        part: "Part editor",
                        nest: "Sheet nesting",
                        paths: "Cut strategy",
                        material: "Material setup",
                        mcp: "MCP connection",
                        machine: "Machine settings",
                      }[mode]
                    }
                  </h2>
                  {mode === "part" && <button onClick={closePart}>Done editing</button>}
                </div>
                {mode === "part" && (
                  <div
                    className="part-editor-tabs"
                    role="tablist"
                    aria-label="Part editor tools"
                  >
                    {(
                      [
                        ["geometry", "Geometry"],
                        ["cuts", "Cuts & tabs"],
                        ["process", "Process"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        role="tab"
                        aria-selected={partPanel === key}
                        onClick={() => {
                          selectCut(contourIndex);
                          setPartPanel(key);
                          setTool("select");
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {["part", "nest", "paths"].includes(mode) && (
                  <label className="field workspace-switch">
                    <span>
                      {mode === "part" ? "Editing part" : "Active workspace"}
                    </span>
                    <select
                      value={`${activeView.kind}:${activeView.id}`}
                      onChange={(e) => {
                        const [kind, ...key] = e.target.value.split(":");
                        openView({
                          kind: kind as JobView["kind"],
                          id: key.join(":"),
                        });
                      }}
                    >
                      {mode !== "part" && (
                        <optgroup label="Sheets">
                          {job.sheets.map((s) => (
                            <option key={s.id} value={`sheet:${s.id}`}>
                              {s.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {mode === "part" && (
                        <optgroup label="Part editors">
                          {job.parts.map((p) => (
                            <option key={p.id} value={`part:${p.id}`}>
                              {p.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </label>
                )}
                {stainedGlass && mode === "part" && definition && (
                  <GlassColor label={`Part color ${definition.name}`} value={definition.glassColor}
                    colors={colors} onChange={glassColor => editJob({
                      ...job, parts: job.parts.map(p => p.id === definition.id ? {...p, glassColor} : p),
                    })} />
                )}
                {mode === "job" && (
                  <JobActions
                    job={job}
                    onChange={editJob}
                    onUpload={() => importInput.current?.click()}
                    onNewPart={createPart}
                    onPost={() => void post()}
                    onNest={() => runNest(true)}
                    busy={nestingBusy || postingBusy}
                  />
                )}
                {nestingBusy && (
                  <NestingProgressPanel
                    progress={nestingProgress}
                    started={nestingStarted.current}
                    fill={fillSearch}
                    canKeep={!!nestCheckpoint.current && (nestingProgress?.placed ?? 0) > 0}
                    onStop={stopNest}
                  />
                )}
                {mode === "job" ? (
                  <p className="muted">
                    Set up your parts, quantities and cutting settings, then
                    arrange them on sheets.
                  </p>
                ) : mode === "sheets" ? (
                  <JobPanel
                    sheetsOnly
                    onSelectSheet={(id) => {
                      openView({ kind: "sheet", id });
                      setMode("sheets");
                    }}
                    presets={[...job.materials, ...library.materials]}
                    job={job}
                    view={activeView}
                    onChange={editJob}
                    onOpen={(next) => {
                      openView(next);
                      setMode("job");
                    }}
                    onNewPart={createPart}
                    onUpload={() => importInput.current?.click()}
                    onNest={() => runNest(true)}
                    onError={notify}
                  />
                ) : (
                  <>
                    {!(mode === "part" && partPanel === "cuts") && <section>
                      <h3>
                        {activeSheet ? "MACHINE & STOCK" : "PART WORKSPACE"}
                      </h3>
                      {activeSheet && (
                        <p className="micro">
                          {activeSheet.name} - {u.number(project.stock.width)} -{" "}
                          {u.length(project.stock.height)}
                          <br />
                          Change stock and origin in Sheets.
                        </p>
                      )}
                      {definition ? (
                        <>
                          <h3>PART DEFINITION</h3>
                          <label className="field">
                            <span>Requested quantity</span>
                            <NumericInput
                              min="0"
                              max="2000"
                              integer
                              value={definition.quantity}
                              onChange={(e) => {
                                const n = e;
                                if (Number.isInteger(n) && n >= 0 && n <= 2000)
                                  editJob(
                                    setPartQuantity(job, definition.id, n),
                                  );
                              }}
                            />
                          </label>
                          <p className="micro">
                            Material and tab defaults are set for the whole job
                            on the Jobs page.
                          </p>
                        </>
                      ) : null}
                    </section>}
                    {mode === "nest" ? (
                      <section>
                        <h3>
                          NESTING SETTINGS <span className="pill">SVGNEST</span>
                        </h3>
                        <div className="field-grid">
                          <NumberField
                            label="Edge margin"
                            value={project.stock.margin}
                            max={100}
                            onChange={(margin) =>
                              edit({
                                ...project,
                                stock: { ...project.stock, margin },
                              })
                            }
                          />
                          <NumberField
                            label="Part spacing"
                            value={project.stock.spacing}
                            max={100}
                            onChange={(spacing) =>
                              edit({
                                ...project,
                                stock: { ...project.stock, spacing },
                              })
                            }
                          />
                        </div>
                        <NestingSettings
                          job={job}
                          project={project}
                          scope="sheet"
                          onChange={editJob}
                          disabled={nestingBusy}
                        />
                        <button
                          disabled={nestingBusy}
                          className="primary wide"
                          onClick={() => runNest()}
                        >
                          <BoxSelect size={16} /> Nest all{" "}
                          {project.parts.length} parts
                        </button>
                        <p className="micro">
                          Nest this sheet, or use Job to fill all requested
                          quantities across sheets.
                        </p>
                      </section>
                    ) : null}
                    {mode === "material" ? (
                      <section>
                        <button
                          className="wide"
                          onClick={() => {
                            const materialId =
                              activeSheet?.materialId ?? definition!.materialId;
                            const m = job.materials.find(
                              (m) => m.id === materialId,
                            )!;
                            updateLibrary({
                              ...library,
                              materials: [
                                ...library.materials.filter(
                                  (r) => r.id !== m.id,
                                ),
                                { ...m, source: "Saved job defaults" },
                              ],
                            });
                            notify("Material defaults saved to database");
                          }}
                        >
                          Save these defaults to database
                        </button>
                      </section>
                    ) : null}
                    {mode === "part" &&
                    definition &&
                    partPanel === "process" ? (
                      <SettingsScope
                        title={`${project.material.name} · process defaults`}
                        prefix="process."
                        material={job.materials.find(
                          (m) => m.id === definition.materialId,
                        )}
                        values={{
                          ...project.material,
                          pierceDiameter: project.material.pierceDiameter ?? 0,
                        }}
                        fallbacks={newProject().material}
                        onRevert={(key, v) =>
                          material(key as keyof Project["material"], v)
                        }
                      >
                        <section>
                          <h3>PROCESS PARAMETERS</h3>
                          {definition ? (
                            <>
                              <NumberField
                                label="Cut feed"
                                value={project.material.feed}
                                suffix="mm/min"
                                min={0.01}
                                onChange={(v) => material("feed", v)}
                              />
                              <NumberField
                                label="Pierce time"
                                value={project.material.pierce}
                                suffix="sec"
                                step={0.1}
                                onChange={(v) => material("pierce", v)}
                              />
                              <NumberField
                                label="Pierce diameter"
                                value={project.material.pierceDiameter ?? 0}
                                max={100}
                                step={0.1}
                                onChange={(v) => material("pierceDiameter", v)}
                              />
                              <p className="micro">
                                Zero uses the kerf width automatically (
                                {u.length(project.material.kerf)}). Enter a
                                positive diameter to override it.
                              </p>
                            </>
                          ) : null}
                        </section>
                      </SettingsScope>
                    ) : null}
                    {mode === "part" && partPanel === "geometry" && definition && (
                      <section>
                        <h3>Mirror part</h3>
                        <div className="button-row">
                          {(["x", "y"] as const).map(axis => (
                            <button key={axis}
                              disabled={!definition.contours.length || draft.length > 0}
                              onClick={() => {
                                editJob(mirrorPart(job, definition.id, axis));
                                setTool("select");
                                setControlsId(null);
                              }}>
                              {axis === "x"
                                ? <><FlipHorizontal2 size={16} /> Left / right</>
                                : <><FlipVertical2 size={16} /> Top / bottom</>}
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                    {mode === "part" && partPanel === "geometry" ? (
                      <section>
                        <h3>IMPORT & CREATE</h3>
                        <button className="wide" onClick={createPart}>
                          New part editor
                        </button>
                        <button
                          className="import-button"
                          onClick={() => importInput.current?.click()}
                        >
                          <Upload size={19} />
                          <b>Import vectors</b>
                          <small>SVG, DXF, STEP or image</small>
                        </button>
                        <SettingsScope
                          title="Import defaults"
                          prefix="import."
                          values={{ dxfUnits }}
                          fallbacks={{ dxfUnits: "mm" }}
                          onRevert={(key, v) => setDxfUnits(v)}
                        >
                          <label className="field">
                            <span>DXF units if unspecified</span>
                            <select
                              data-default-key="dxfUnits"
                              value={dxfUnits}
                              onChange={(e) =>
                                setDxfUnits(e.target.value as "mm" | "in")
                              }
                            >
                              <option value="mm">Millimetres</option>
                              <option value="in">Inches</option>
                            </select>
                          </label>
                        </SettingsScope>
                        {project.parts[0]?.stepSource && (
                          <StepFaceSelector
                            part={project.parts[0]}
                            onChange={(p) => {
                              edit({ ...project, parts: [p] });
                              selectCut(0);
                            }}
                          />
                        )}
                        <div className="button-row">
                          <button onClick={() => add("rect")}>
                            <Square size={14} />
                            Rectangle
                          </button>
                          <button onClick={() => add("circle")}>
                            <Circle size={14} />
                            Circle
                          </button>
                        </div>
                      </section>
                    ) : null}
                    {mode === "part" &&
                      partPanel === "cuts" &&
                      !project.parts.length && (
                        <p className="muted">
                          Draw or import an outline in Geometry before placing
                          tabs and entry points.
                        </p>
                      )}
                    {mode === "part" &&
                    definition &&
                    project.parts[0] &&
                    partPanel === "cuts" ? (
                      <SettingsScope
                        title={`${project.material.name} · part defaults`}
                        material={job.materials.find(
                          (m) => m.id === definition.materialId,
                        )}
                        values={{
                          stockToLeave: project.parts[0].stockToLeave ?? 0,
                          cornerSlowdown:
                            project.material.cornerSlowdown !== false,
                          cut: project.parts[0].cut,
                        }}
                        fallbacks={{
                          stockToLeave: 0,
                          cornerSlowdown: true,
                          cut: "outside",
                        }}
                        onRevert={(key, v) =>
                          key === "stockToLeave" || key === "cut"
                            ? edit({
                                ...project,
                                parts: project.parts.map((p) => ({
                                  ...p,
                                  [key]: v,
                                })),
                              })
                            : material(key as keyof Project["material"], v)
                        }
                      >
                        <PartTabEditor
                          contour={cutContour}
                          contourIndex={contourIndex}
                          tabs={contourTabs}
                          tabIndex={cutSelection.tab}
                          placing={tool === "tabs"}
                          hasClosedContour={project.parts[0].contours.some(c => c.closed)}
                          material={job.materials.find(m => m.id === definition.materialId)}
                          defaultWidth={contourCutDefaults(project.parts[0].process ?? project.material, project.tabRules, cutContour?.hole ? "holes" : "outer").width}
                          onTogglePlace={() => {
                            setTool(tool === "tabs" ? "select" : "tabs");
                            setSelected(definition.id);
                          }}
                          onSelect={(tab) => {
                            selectCut(contourIndex, tab);
                            setTool("select");
                          }}
                          onChange={change => changeCutContour(contourIndex, change)}
                          onDelete={(index) => deleteTab(contourIndex, index)}
                        />
                        <div className="field-grid">
                          <NumberField
                            label="Stock to leave"
                            value={project.parts[0].stockToLeave ?? 0}
                            min={-10}
                            max={10}
                            step={0.05}
                            onChange={(stockToLeave) =>
                              edit({
                                ...project,
                                parts: project.parts.map((p) => ({
                                  ...p,
                                  stockToLeave,
                                })),
                              })
                            }
                          />

                        </div>
                        <p className="micro">
                          Stock to leave is per side. Positive values enlarge the outer perimeter and reduce holes.
                          Set automatic tabs and lead-ins for each contour type on the Jobs page, or select a contour here to override them.
                        </p>
                        <label className="check">
                          <input
                            data-default-key="cornerSlowdown"
                            type="checkbox"
                            checked={project.material.cornerSlowdown !== false}
                            onChange={(e) =>
                              material("cornerSlowdown", e.target.checked)
                            }
                          />
                          Slow down at corners
                        </label>
                        <label className="field">
                          <span>Part cut default</span>
                          <select
                            data-default-key="cut"
                            value={project.parts[0].cut}
                            onChange={(e) =>
                              edit({
                                ...project,
                                parts: project.parts.map((p) => ({
                                  ...p,
                                  cut: e.target.value as Part["cut"],
                                })),
                              })
                            }
                          >
                            <option value="outside">Outside</option>
                            <option value="inside">Inside</option>
                            <option value="centerline">Centerline</option>
                          </select>
                        </label>
                        <PartProcessEditor
                          material={job.materials.find(
                            (m) => m.id === definition.materialId,
                          )}
                          part={project.parts[0]}
                          tabRules={project.tabRules}
                          baseProcess={project.parts[0].process ?? project.material}
                          selected={contourIndex}
                          onChange={editPartContours}
                          onEntry={() => {
                            selectCut(contourIndex);
                            setTool("entry");
                            setSelected(definition.id);
                          }}
                        />
                      </SettingsScope>
                    ) : null}
                    {(mode === "nest" ||
                      (mode === "part" && partPanel === "geometry")) && (
                      <section>
                        <h3>
                          SELECTION{" "}
                          {current ? (
                            <span className="pill">1 PART</span>
                          ) : null}
                        </h3>
                        {current ? (
                          <>
                            {activeSheet && (
                              <label className="check">
                                <input
                                  type="checkbox"
                                  checked={current.locked ?? false}
                                  onChange={(e) =>
                                    updatePart({ locked: e.target.checked })
                                  }
                                />
                                Lock placement for nesting
                              </label>
                            )}
                            {definition && (
                              <SettingsScope
                                title={`${project.material.name} · part defaults`}
                                material={job.materials.find(
                                  (m) => m.id === definition.materialId,
                                )}
                                values={{
                                  rotationPolicy:
                                    definition.rotationPolicy ?? "free",
                                }}
                                fallbacks={{ rotationPolicy: "free" }}
                                onRevert={(key, v) =>
                                  editJob({
                                    ...job,
                                    parts: job.parts.map((p) =>
                                      p.id === definition.id
                                        ? { ...p, rotationPolicy: v }
                                        : p,
                                    ),
                                  })
                                }
                              >
                                <label className="field">
                                  <span>Nesting rotation / grain</span>
                                  <select
                                    data-default-key="rotationPolicy"
                                    value={definition.rotationPolicy ?? "free"}
                                    onChange={(e) =>
                                      editJob({
                                        ...job,
                                        parts: job.parts.map((p) =>
                                          p.id === definition.id
                                            ? {
                                                ...p,
                                                rotationPolicy: e.target
                                                  .value as
                                                  | "free"
                                                  | "fixed"
                                                  | "grain-x"
                                                  | "grain-y",
                                              }
                                            : p,
                                        ),
                                      })
                                    }
                                  >
                                    <option value="free">
                                      Any allowed rotation
                                    </option>
                                    <option value="fixed">Do not rotate</option>
                                    <option value="grain-x">
                                      Grain along sheet X
                                    </option>
                                    <option value="grain-y">
                                      Grain along sheet Y
                                    </option>
                                  </select>
                                </label>
                              </SettingsScope>
                            )}
                            {activeSheet && current.definitionId ? (
                              <button
                                className="wide"
                                onClick={() =>
                                  openView({
                                    kind: "part",
                                    id: current.definitionId!,
                                  })
                                }
                              >
                                Edit source part · tabs & kerf
                              </button>
                            ) : null}
                            <label className="field">
                              <span>Part name</span>
                              <input
                                value={current.name}
                                readOnly={mode !== "part"}
                                onChange={(e) =>
                                  updatePart({ name: e.target.value || "Part" })
                                }
                              />
                            </label>
                            <div className="field-grid">
                              <NumberField
                                label="Position X"
                                value={current.x - workOrigin.x}
                                min={-10000}
                                onChange={(x) =>
                                  updatePart({ x: x + workOrigin.x })
                                }
                              />
                              <NumberField
                                label="Position Y"
                                value={current.y - workOrigin.y}
                                min={-10000}
                                onChange={(y) =>
                                  updatePart({ y: y + workOrigin.y })
                                }
                              />
                              <NumberField
                                label="Rotation"
                                value={current.rotation}
                                min={-36000}
                                max={36000}
                                suffix="deg"
                                onChange={(rotation) =>
                                  updatePart({ rotation })
                                }
                              />
                              {mode === "part" && (
                                <NumberField
                                  label="Scale"
                                  value={current.scale * 100}
                                  min={0.1}
                                  max={100000}
                                  suffix="%"
                                  onChange={(scale) =>
                                    updatePart({ scale: scale / 100 })
                                  }
                                />
                              )}
                            </div>
                            <p className="micro">
                              Bounds {u.number(partBounds(current).width)} ×{" "}
                              {u.length(partBounds(current).height)}
                            </p>

                            <div className="button-row">
                              <button onClick={duplicate}>
                                <Copy size={14} />
                                Duplicate
                              </button>
                              <button onClick={remove}>
                                <Trash2 size={14} />
                                Delete
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="empty-selection">
                            <MousePointer2 size={24} />
                            <p>
                              Select a part to edit its geometry
                              <br />
                              and cutting properties.
                            </p>
                          </div>
                        )}
                      </section>
                    )}
                  </>
                )}
                <div className="inspector-footer">
                  <button onClick={() => void documentAction("open")}>
                    <FolderOpen size={14} />
                    Open job
                  </button>
                  <button onClick={() => void documentAction("new")}>
                    New job <Plus size={14} />
                  </button>
                </div>
              </aside>
            )}
            {mode === "job" ? (
              <JobSetup
                colors={stainedGlass ? colors : undefined}
                onMessage={notify}
                onMaterialEdit={(mode, material) => {
                  const existing = matchingDefaultMaterial(library, material);
                  setMaterialEditor({
                    mode,
                    material:
                      mode === "edit"
                        ? {
                            ...material,
                            ...(existing ? materialHierarchy(existing) : {}),
                            id:
                              existing?.id ??
                              (library.materials.some(
                                (m) => m.id === material.id,
                              )
                                ? id()
                                : material.id),
                          }
                        : material,
                  });
                }}
                activeSheetId={
                  activeView.kind === "sheet" ? activeView.id : undefined
                }
                onClearSelection={() => {
                  setSelected(null);
                  setControlsId(null);
                }}
                onSelectSheet={(id) => {
                  setView({ kind: "sheet", id });
                  setSelected(null);
                  setControlsId(null);
                }}
                renderSheetPreview={(sheet, counts) => (
                  <SheetPreview
                    job={job}
                    sheet={sheet}
                    counts={counts}
                    selectedId={selected}
                    selectedIds={
                      activeView.kind === "sheet" && activeView.id === sheet.id
                        ? selectionIds
                        : []
                    }
                    onSelectMany={(sheetId, ids) => {
                      setView({ kind: "sheet", id: sheetId });
                      setSheetSelection({ sheetId, ids });
                      setSelected(ids.at(-1) ?? null);
                    }}
                    onTransformMany={(sheetId, changes) =>
                      manualSheetEdit(() =>
                        updateSheetPlacements(job, sheetId, changes),
                      )
                    }
                    onAdd={(sheetId, partId) => {
                      try {
                        const result = addSheetPart(job, sheetId, partId);
                        editJob(result.job);
                        setView({ kind: "sheet", id: sheetId });
                        setSheetSelection({
                          sheetId,
                          ids: [result.placementId],
                        });
                        setSelected(result.placementId);
                        setControlsId(null);
                      } catch (e) {
                        notify((e as Error).message);
                      }
                    }}
                    onEnforceSpacing={(sheetId, enforce) =>
                      manualSheetEdit(() => {
                        const next = {
                          ...job,
                          sheets: job.sheets.map((s) =>
                            s.id === sheetId
                              ? { ...s, enforceSpacing: enforce }
                              : s,
                          ),
                        };
                        if (enforce) assertSheetSpacing(next, sheetId);
                        return next;
                      })
                    }
                    onSnapAlignment={(sheetId, enabled) =>
                      editJob({
                        ...job,
                        sheets: job.sheets.map((s) =>
                          s.id === sheetId
                            ? { ...s, snapAlignment: enabled }
                            : s,
                        ),
                      })
                    }
                    onDeleteMany={(sheetId, ids) => {
                      editJob({
                        ...job,
                        sheets: job.sheets.map((s) =>
                          s.id === sheetId
                            ? {
                                ...s,
                                placements: s.placements.filter(
                                  (p) => !ids.includes(p.id),
                                ),
                              }
                            : s,
                        ),
                      });
                      setSheetSelection({ sheetId, ids: [] });
                      setSelected(null);
                      setControlsId(null);
                    }}
                    controlsId={controlsId}
                    showLabels={showFileLabels}
                    stainedGlass={stainedGlass}
                    showPaths={!!sheetToolpaths[sheet.id]}
                    onCutPicks={(cutPicks) => editJob({
                      ...job,
                      sheets: job.sheets.map((s) => s.id === sheet.id ? { ...s, cutPicks } : s),
                    })}
                    onShowPaths={(show) =>
                      setSheetToolpaths((p) => ({ ...p, [sheet.id]: show }))
                    }
                    disabled={nestingBusy || postingBusy}
                    onPost={post}
                    onSelect={(id, partId) => {
                      setView({ kind: "sheet", id });
                      setSelected(partId);
                      setSheetSelection({
                        sheetId: id,
                        ids: partId ? [partId] : [],
                      });
                    }}
                    onControls={setControlsId}
                    onTransform={(sheetId, partId, change) =>
                      manualSheetEdit(() =>
                        updateSheetPlacement(job, sheetId, partId, change),
                      )
                    }
                    onDuplicate={(sheetId, partId) => {
                      try {
                        const result = duplicateSheetPlacement(
                          job,
                          sheetId,
                          partId,
                        );
                        editJob(result.job);
                        setView({ kind: "sheet", id: sheetId });
                        setSelected(result.placementId);
                        setControlsId(result.placementId);
                        setSheetSelection({
                          sheetId,
                          ids: [result.placementId],
                        });
                      } catch (e) {
                        notify((e as Error).message);
                      }
                    }}
                    onDelete={(sheetId, partId) => {
                      editJob(removeSheetPlacement(job, sheetId, partId));
                      setSelected(null);
                      setControlsId(null);
                    }}
                    onEdit={(id, panel) => {
                      openView({ kind: "part", id });
                      if (panel) setPartPanel(panel);
                    }}
                    onNest={(id) => runNest(false, id)}
                  />
                )}
                nestingPanel={
                  <>
                    <NestingSettings
                      job={job}
                      onChange={editJob}
                      disabled={nestingBusy || postingBusy}
                      onFillSheet={() => runNest(false, activeSheet?.id ?? job.sheets[0].id, true)}
                    />
                    {engineReport && <NestingResults result={engineReport} />}
                  </>
                }
                nestingBusy={nestingBusy || postingBusy}
                job={job}
                library={library}
                onChange={(next) =>
                  editJob(
                    next.machine !== job.machine
                      ? {
                          ...next,
                          machineSettings:
                            library.machines?.[next.machine] ??
                            defaultMachineSettings(next.machine),
                        }
                      : next,
                  )
                }
                onOpen={openView}
                onUpload={() => importInput.current?.click()}
                onNewPart={createPart}
                onNest={() => runNest(true)}
                onPost={() => void post()}
              />
            ) : mode === "machine" ? (
              <MachineSettingsEditor
                importSettings={
                  library.importSettings ?? defaultImportSettings()
                }
                onImportChange={(importSettings) =>
                  updateLibrary({ ...library, importSettings })
                }
                active={job.machine}
                preferred={library.defaultMachine ?? "desktop"}
                onSelect={(machine, applyToJob) => {
                  updateLibrary({ ...library, defaultMachine: machine });
                  if (applyToJob)
                    editJob(changeJobMachine(job, machine, library));
                }}
                profiles={{
                  desktop:
                    library.machines?.desktop ??
                    defaultMachineSettings("desktop"),
                  pro: library.machines?.pro ?? defaultMachineSettings("pro"),
                  [job.machine]: job.machineSettings ?? {
                    ...defaultMachineSettings(job.machine),
                    kerf: project.material.kerf,
                    abrasive: project.material.abrasive ?? 150,
                  },
                }}
                onChange={(machine, settings) => {
                  updateLibrary({
                    ...library,
                    machines: {
                      desktop:
                        library.machines?.desktop ??
                        defaultMachineSettings("desktop"),
                      pro:
                        library.machines?.pro ?? defaultMachineSettings("pro"),
                      [machine]: settings,
                    },
                  });
                  if (machine === job.machine)
                    editJob({ ...job, machineSettings: settings });
                }}
              />
            ) : mode === "library" ? (
              <main className="workspace full-page materials-page">
                <header>
                  <h1>Presets</h1>
                  <p>Materials, thicknesses and cutting profiles</p>
                </header>
                <MaterialsDatabase
                  initialId={
                    matchingDefaultMaterial(
                      library,
                      job.materials.find(
                        (m) => m.id === job.sheets[0].materialId,
                      )!,
                    )?.id
                  }
                  machine={job.machine}
                  library={library}
                  onChange={updateLibrary}
                  onUse={useMaterial}
                  onSave={savePresets}
                  onExport={() =>
                    download("materials.json", JSON.stringify(library, null, 2))
                  }
                  onImport={() => libraryInput.current?.click()}
                  onError={notify}
                />
              </main>
            ) : mode === "mcp" ? (
              <McpPage machine={job.machine} onMessage={notify} />
            ) : (
              <main className="workspace">
                <div className="canvas-heading">
                  <div>
                    <span className="eyebrow">
                      {mode === "part" ? "PART EDITOR" : "CUTTING BED"}
                    </span>
                    <b>
                      {mode === "part" ? (
                        <>
                          {definition?.name}
                          <span>{cutPart
                            ? copyCount ? `Tab changes apply to ${copyCount} placed ${copyCount === 1 ? "copy" : "copies"}` : "Editing source part"
                            : "Geometry, contours and cutting settings"}</span>
                        </>
                      ) : (
                        <>
                          {project.machine === "desktop"
                            ? "WAZER Desktop"
                            : "WAZER Pro"}
                          <ChevronRight size={14} />
                          <span>
                            {activeSheet?.name} -{" "}
                            {u.number(project.stock.width)} -{" "}
                            {u.length(project.stock.height)} - Origin{" "}
                            {originLabel(activeSheet?.workOrigin ?? "top-left")}
                          </span>
                        </>
                      )}
                    </b>
                  </div>
                  <div className="canvas-badges">
                    <button
                      onClick={() => setDetailsOpen((v) => !v)}
                      aria-expanded={detailsOpen}
                    >
                      Parts & checks
                    </button>
                    {mode === "paths" && (
                      <span>
                        Abrasive: {preview.abrasiveGrams.toFixed(1)} g
                      </span>
                    )}
                    <span>UNITS: {u.unit.toUpperCase()}</span>
                  </div>
                </div>
                <div className="canvas-wrap">
                  <div className="floating-tools">
                    <Tool
                      title="Select / move (V)"
                      disabled={
                        mode !== "nest" &&
                        !(mode === "part" && partPanel !== "process")
                      }
                      active={tool === "select"}
                      onClick={() => setTool("select")}
                    >
                      <MousePointer2 size={18} />
                    </Tool>
                    {mode === "part" && partPanel === "geometry" && (
                      <>
                        {" "}
                        <Tool
                          title="Edit nodes (N)"
                          active={tool === "nodes"}
                          onClick={activateNodes}
                        >
                          <ScanLine size={18} />
                        </Tool>
                        <Tool
                          title="Draw polygon (P); Enter closes; Shift Enter leaves open"
                          active={tool === "pen"}
                          onClick={() => {
                            setTool("pen");
                            setMode("part");
                          }}
                        >
                          <PenTool size={18} />
                        </Tool>
                        <span />
                        <Tool title="Add rectangle" onClick={() => add("rect")}>
                          <Square size={18} />
                        </Tool>
                        <Tool title="Add circle" onClick={() => add("circle")}>
                          <Circle size={18} />
                        </Tool>
                        <span />
                      </>
                    )}
                    <Tool
                      title="Undo (Ctrl Z)"
                      disabled={!history.length}
                      onClick={undo}
                    >
                      <Undo2 size={18} />
                    </Tool>
                    <Tool
                      title="Redo (Ctrl Shift Z)"
                      disabled={!future.length}
                      onClick={redo}
                    >
                      <Redo2 size={18} />
                    </Tool>
                  </div>
                  <svg
                    ref={svg}
                    className={`bed tool-${tool}`}
                    viewBox={`${-24 + pan.x} ${-22 + pan.y} ${(previewBed.width + 48) / zoom} ${(previewBed.height + 44) / zoom}`}
                    onPointerDown={(e) => {
                      if (e.button === 1 || e.altKey) {
                        e.preventDefault();
                        drag.current = {
                          id: "",
                          point: point(e),
                          original: project,
                          originalJob: job,
                          pan: true,
                          panOrigin: pan,
                        };
                        e.currentTarget.setPointerCapture(e.pointerId);
                        return;
                      }
                      if (mode === "part" && tool === "pen") {
                        setDraft((d) => [...d, point(e)]);
                        return;
                      }
                      if (tool === "tabs" || tool === "entry") return;
                      if (cutPart) selectCut(-1);
                      setSelected(null);
                      setControlsId(null);
                    }}
                    onPointerMove={(e) => {
                      const d = drag.current;
                      if (!d) return;
                      const at = point(e, !d.rotate);
                      if (d.pan) {
                        setPan({
                          x: pan.x + d.point.x - at.x,
                          y: pan.y + d.point.y - at.y,
                        });
                        return;
                      }
                      const original = d.original.parts.find(
                        (p) => p.id === d.id,
                      )!;
                      if (
                        !d.changed &&
                        Math.hypot(at.x - d.point.x, at.y - d.point.y) < 1e-9
                      )
                        return;
                      d.changed = true;
                      if (d.rotate) {
                        const rotated = rotatePartFromPointer(
                          original,
                          d.rotate.center,
                          d.point,
                          at,
                          e.shiftKey,
                        );
                        setProject({
                          ...d.original,
                          parts: d.original.parts.map((p) =>
                            p.id === d.id ? rotated : p,
                          ),
                        });
                      } else if (d.node) {
                        const [ci, ni] = d.node;
                        const a = (-original.rotation * Math.PI) / 180;
                        const dx = at.x - original.x,
                          dy = at.y - original.y;
                        const node = {
                          x:
                            (dx * Math.cos(a) - dy * Math.sin(a)) /
                            original.scale,
                          y:
                            (dx * Math.sin(a) + dy * Math.cos(a)) /
                            original.scale,
                        };
                        setProject({
                          ...d.original,
                          parts: d.original.parts.map((p) =>
                            p.id !== d.id
                              ? p
                              : {
                                  ...p,
                                  contours: p.contours.map((c, i) =>
                                    i !== ci
                                      ? c
                                      : {
                                          ...c,
                                          points: c.points.map((v, j) =>
                                            j === ni ? node : v,
                                          ),
                                        },
                                  ),
                                },
                          ),
                        });
                      } else
                        setProject({
                          ...d.original,
                          parts: d.original.parts.map((p) =>
                            p.id === d.id
                              ? {
                                  ...p,
                                  x: original.x + at.x - d.point.x,
                                  y: original.y + at.y - d.point.y,
                                }
                              : p,
                          ),
                        });
                    }}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                  >
                    <defs>
                      <pattern
                        id="minor"
                        width="10"
                        height="10"
                        patternUnits="userSpaceOnUse"
                      >
                        <path
                          d="M 10 0 L 0 0 0 10"
                          fill="none"
                          stroke="#303a40"
                          strokeWidth="0.22"
                        />
                      </pattern>
                      <pattern
                        id="major"
                        width="50"
                        height="50"
                        patternUnits="userSpaceOnUse"
                      >
                        <rect width="50" height="50" fill="url(#minor)" />
                        <path
                          d="M 50 0 L 0 0 0 50"
                          fill="none"
                          stroke="#465057"
                          strokeWidth="0.35"
                        />
                      </pattern>
                    </defs>
                    {mode === "part" ? (
                      <rect
                        data-layer="part-editor-grid"
                        x={-24 + pan.x}
                        y={-22 + pan.y}
                        width={(previewBed.width + 48) / zoom}
                        height={(previewBed.height + 44) / zoom}
                        fill="url(#major)"
                      />
                    ) : (
                      <>
                        <rect
                          data-layer="wazer-bed"
                          x="0"
                          y="0"
                          width={previewBed.width}
                          height={previewBed.height}
                          fill="#1c282e"
                          stroke="#6c858f"
                          strokeWidth="0.7"
                        />
                        <rect
                          x="0"
                          y="0"
                          width={previewBed.width}
                          height={previewBed.height}
                          fill="url(#major)"
                          pointerEvents="none"
                        />
                        <rect
                          data-layer="machine-cutting-area"
                          x={0}
                          y={0}
                          width={cuttingArea.width}
                          height={cuttingArea.height}
                          fill="none"
                          stroke="#eaa577"
                          strokeDasharray="3 2"
                          strokeWidth="0.45"
                          pointerEvents="none"
                        />
                        <rect
                          data-layer="stock"
                          x={origin.x}
                          y={origin.y}
                          width={project.stock.width}
                          height={project.stock.height}
                          fill="#42514b"
                          fillOpacity="0.65"
                          stroke="#a9b6ae"
                          strokeWidth="0.5"
                        />
                        <rect
                          x={origin.x}
                          y={origin.y}
                          width={project.stock.width}
                          height={project.stock.height}
                          fill="url(#major)"
                        />
                        <rect
                          data-layer="sheet-layout"
                          x={origin.x + project.stock.margin}
                          y={origin.y + project.stock.margin}
                          width={Math.max(
                            0,
                            project.stock.width - 2 * project.stock.margin,
                          )}
                          height={Math.max(
                            0,
                            project.stock.height - 2 * project.stock.margin,
                          )}
                          fill="#1a485030"
                          stroke="#66745c"
                          strokeWidth="0.35"
                          strokeDasharray="2 2"
                        />
                        {Array.from(
                          { length: Math.floor(previewBed.width / rulerStep) + 1 },
                          (_, i) => (
                            <text
                              className="ruler"
                              key={`x${i}`}
                              x={i * rulerStep}
                              y="-5"
                              textAnchor="middle"
                            >
                              {u.number(i * rulerStep)}
                            </text>
                          ),
                        )}
                        {Array.from(
                          { length: Math.floor(previewBed.height / rulerStep) + 1 },
                          (_, i) => (
                            <text
                              className="ruler"
                              key={`y${i}`}
                              x="-6"
                              y={i * rulerStep + 1}
                              textAnchor="end"
                            >
                              {u.number(i * rulerStep)}
                            </text>
                          ),
                        )}
                        <path
                          data-layer="work-origin"
                          transform={`translate(${origin.x + workOrigin.x} ${origin.y + workOrigin.y})`}
                          d="M -4 0 H 4 M 0 -4 V 4"
                          stroke="#eaa577"
                          strokeWidth="0.6"
                        />
                      </>
                    )}
                    <g
                      data-layer="sheet-parts"
                      transform={`translate(${origin.x} ${origin.y})`}
                    >
                      {project.parts.map((p, i) => {
                        const contours = transformed(p);
                        return (
                          <g
                            key={p.id}
                            data-part-id={p.id}
                            onDoubleClick={(e) => {
                              if (
                                mode !== "nest" &&
                                !(mode === "part" && partPanel === "geometry")
                              )
                                return;
                              e.stopPropagation();
                              setSelected(p.id);
                              setControlsId(p.id);
                              setTool("select");
                              if (definition) setMode("part");
                            }}
                            onPointerDown={(e) => {
                              if (e.altKey || e.button !== 0) return;
                              if (
                                mode !== "nest" &&
                                !(mode === "part" && partPanel !== "process")
                              )
                                return;
                              if (
                                definition &&
                                (tool === "tabs" ||
                                  tool === "entry" ||
                                  partPanel === "cuts")
                              ) {
                                e.stopPropagation();
                                e.preventDefault();
                                const at = point(e, false);
                                const nearest = contours
                                  .map((c, index) => ({
                                    ...closestOnPath(c.points, c.closed, at),
                                    index,
                                    closed: c.closed,
                                  }))
                                  .filter(
                                    (c) =>
                                      (partPanel === "cuts" &&
                                        tool === "select") ||
                                      c.closed,
                                  )
                                  .sort((a, b) => a.distance - b.distance)[0];
                                if (!nearest)
                                  return notify(
                                    "Tabs and movable entry points require a closed contour",
                                  );
                                selectCut(nearest.index);
                                if (tool !== "tabs" && tool !== "entry") return;
                                const target = p.contours[nearest.index];
                                if (tool === "tabs") {
                                  const tabs = tabsByContour[nearest.index];
                                  if (tabs.length >= 100) return notify("A contour can have up to 100 tabs.");
                                  const width = contourCutDefaults(p.process ?? project.material, project.tabRules, target.hole ? "holes" : "outer").width;
                                  changeCutContour(nearest.index, {
                                    tabMode: "manual",
                                    tabs: [...tabs, { position: nearest.fraction, width: Math.max(0.01, width) }],
                                  });
                                  selectCut(nearest.index, tabs.length);
                                } else {
                                  changeCutContour(nearest.index, { startPosition: nearest.fraction });
                                  setTool("select");
                                }
                                setSelected(p.id);
                                return;
                              }
                              if (tool === "pen") return;
                              e.stopPropagation();
                              e.preventDefault();
                              setSelected(p.id);
                              if (p.id !== controlsId) setControlsId(null);
                              drag.current = {
                                id: p.id,
                                point: point(e),
                                original: structuredClone(project),
                                originalJob: job,
                              };
                              e.currentTarget.setPointerCapture(e.pointerId);
                            }}
                          >
                            <path
                              d={contours
                                .filter(c => !stainedGlass || !p.glassColor || c.closed)
                                .map(
                                  (c) =>
                                    `M${c.points.map((v) => `${v.x},${v.y}`).join(" L")}${c.closed ? " Z" : ""}`,
                                )
                                .join(" ")}
                              fill={
                                stainedGlass && p.glassColor ? p.glassColor : p.id === selected ? "#e7a66c22" : "#7d9ba014"
                              }
                              fillRule="evenodd"
                              pointerEvents={definition && (tool === "tabs" || tool === "entry") ? "none" : undefined}
                              stroke={p.id === selected ? "#f5b174" : "#a9c6cb"}
                              strokeWidth={p.id === selected ? 0.7 : 0.45}
                              vectorEffect="non-scaling-stroke"
                              style={{
                                strokeWidth: p.id === selected ? 1.8 : 1.2,
                              }}
                            />
                            {stainedGlass && p.glassColor && contours.filter(c => !c.closed).map((c, i) => (
                              <polyline key={i} points={c.points.map(v => `${v.x},${v.y}`).join(" ")}
                                fill="none" stroke={p.glassColor} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                            ))}
                            {definition && partPanel === "cuts" && (
                              <path
                                data-layer="contour-hit-area"
                                d={contours.filter(c => c.closed || tool === "select").map(c =>
                                  `M${c.points.map(v => `${v.x},${v.y}`).join(" L")}${c.closed ? " Z" : ""}`).join(" ")}
                                fill="none" stroke="transparent" strokeWidth={16}
                                vectorEffect="non-scaling-stroke" pointerEvents="stroke"
                              />
                            )}
                            {!showCutPreview && showFileLabels ? (
                              <text
                                className="part-label"
                                x={partBounds(p).x}
                                y={partBounds(p).y - 3}
                              >
                                {String(i + 1).padStart(2, "0")} / {p.name}
                              </text>
                            ) : null}
                            {p.id === selected && controlsId !== p.id && !cutPart ? (
                              <rect
                                x={partBounds(p).x - 1.5}
                                y={partBounds(p).y - 1.5}
                                width={partBounds(p).width + 3}
                                height={partBounds(p).height + 3}
                                fill="none"
                                stroke="#e5a56b"
                                strokeWidth="0.3"
                                strokeDasharray="2 1.5"
                                pointerEvents="none"
                              />
                            ) : null}
                            {tool === "nodes" && p.id === selected
                              ? contours.map((c, ci) =>
                                  c.points.map((v, ni) => (
                                    <circle
                                      key={`${ci}-${ni}`}
                                      cx={v.x}
                                      cy={v.y}
                                      r={1.1 / Math.sqrt(zoom)}
                                      fill="#f5b174"
                                      stroke="#20282d"
                                      strokeWidth="0.4"
                                      onPointerDown={(e) => {
                                        e.stopPropagation();
                                        drag.current = {
                                          id: p.id,
                                          point: point(e),
                                          original: structuredClone(project),
                                          originalJob: job,
                                          node: [ci, ni],
                                        };
                                        svg.current?.setPointerCapture(
                                          e.pointerId,
                                        );
                                      }}
                                    />
                                  )),
                                )
                              : null}
                          </g>
                        );
                      })}
                      {current &&
                      controlsId === current.id &&
                      tool === "select" ? (
                        <PartControls
                          part={current}
                          pixelsPerMm={pixelsPerMm}
                          view={{
                            x: -24 + pan.x - origin.x,
                            y: -22 + pan.y - origin.y,
                            width: (previewBed.width + 48) / zoom,
                            height: (previewBed.height + 44) / zoom,
                          }}
                          onDuplicate={duplicate}
                          onDelete={remove}
                          onRotate={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            e.preventDefault();
                            drag.current = {
                              id: current.id,
                              point: point(e, false),
                              original: structuredClone(project),
                              originalJob: job,
                              rotate: { center: partCenter(current) },
                            };
                            svg.current?.setPointerCapture(e.pointerId);
                          }}
                        />
                      ) : null}
                      {definition &&
                      project.parts[0]?.contours[contourIndex] ? (
                        <path
                          d={(() => {
                            const c = transformed(project.parts[0])[
                              contourIndex
                            ];
                            return `M${c.points.map((v) => `${v.x},${v.y}`).join(" L")}${c.closed ? " Z" : ""}`;
                          })()}
                          fill="none"
                          stroke="#8ed3d9"
                          strokeWidth={1.5 / pixelsPerMm}
                          pointerEvents="none"
                        />
                      ) : null}
                      {showCutPreview
                        ? preview.pierces
                            .filter((p) => p.radius > 0)
                            .map((p, i) => (
                              <circle
                                key={`pierce-${i}`}
                                cx={p.point.x}
                                cy={p.point.y}
                                r={p.radius}
                                fill={p.warning ? "#f47e6d44" : "#88cabb33"}
                                stroke={p.warning ? "#f47e6d" : "#88cabb"}
                                strokeWidth={1 / pixelsPerMm}
                                pointerEvents="none"
                              />
                            ))
                        : null}
                      {showCutPreview
                        ? visible.map((m, i) => (
                            <path
                              key={i}
                              d={m.d}
                              fill="none"
                              stroke={
                                m.kind === "rapid"
                                  ? "#75979f"
                                  : m.kind === "tab"
                                    ? "#f6ce6a"
                                    : "#85c9a3"
                              }
                              strokeWidth={m.kind === "rapid" ? 0.3 : 0.65}
                              strokeDasharray={
                                m.kind === "rapid" ? "2 2" : undefined
                              }
                              pointerEvents="none"
                            />
                          ))
                        : null}
                      {cutPart && (
                        <PartCutHandles
                          key={cutPart.id}
                          placing={tool === "tabs" || tool === "entry"}
                          part={cutPart}
                          project={project}
                          preview={preview}
                          tabsByContour={tabsByContour}
                          selectedTab={cutSelection.tab}
                          selectedContour={contourIndex}
                          onDeleteTab={deleteTab}
                          pixelsPerMm={pixelsPerMm}
                          onSelect={(index, tab) => {
                            selectCut(index, tab);
                            setSelected(cutPart.id);
                            setTool("select");
                          }}
                          onChange={editPartContours}
                        />
                      )}
                      {draft.length ? (
                        <polyline
                          points={draft.map((p) => `${p.x},${p.y}`).join(" ")}
                          fill="none"
                          stroke="#f5b174"
                          strokeWidth="0.8"
                        />
                      ) : null}
                    </g>
                  </svg>
                  {tool === "pen" ? (
                    <div className="canvas-help">
                      Click to add vertices · Enter to close · Shift Enter for
                      open path · Esc to cancel{" "}
                      <button onClick={() => finishPen()}>Finish path</button>
                    </div>
                  ) : (
                    <div className="canvas-help">
                      <span className="green-dot" />
                      Display units: {u.unit}{" "}
                      {cutPart ? <span>{tool === "tabs" ? "Click an edge to add a tab · Esc to finish"
                        : tool === "entry" ? "Click an edge to set the pierce entry"
                        : "Drag yellow handles to move tabs · Delete removes the selected tab"}</span> : <span>
                        Double-click a part for rotate/actions · Alt + drag to
                        pan
                      </span>}
                    </div>
                  )}
                  <div className="view-controls">
                    <Tool
                      title={`Snap to ${u.length(1)} grid`}
                      active={snap}
                      onClick={() => setSnap((s) => !s)}
                    >
                      <Magnet size={16} />
                    </Tool>
                    <span />
                    <Tool
                      title="Zoom out"
                      onClick={() => setZoom((z) => Math.max(0.6, z / 1.2))}
                    >
                      <ZoomOut size={16} />
                    </Tool>
                    <small>{Math.round(zoom * 100)}%</small>
                    <Tool
                      title="Zoom in"
                      onClick={() =>
                        setZoom((z) => Math.min(MAX_PART_ZOOM, z * 1.2))
                      }
                    >
                      <ZoomIn size={16} />
                    </Tool>
                    <Tool
                      title={mode === "part" ? "Fit part" : "Fit bed"}
                      onClick={() => {
                        if (mode === "part") fitPart(project.parts[0]);
                        else {
                          setZoom(1);
                          setPan({ x: 0, y: 0 });
                        }
                      }}
                    >
                      <Maximize size={16} />
                    </Tool>
                    {activeSheet ? (
                      <Tool
                        title="Fit stock"
                        onClick={() => {
                          const fit = Math.min(
                            5,
                            (previewBed.width + 48) / (project.stock.width + 40),
                            (previewBed.height + 44) / (project.stock.height + 40),
                          );
                          setZoom(fit);
                          setPan({
                            x:
                              origin.x +
                              project.stock.width / 2 -
                              (previewBed.width + 48) / fit / 2 +
                              24,
                            y:
                              origin.y +
                              project.stock.height / 2 -
                              (previewBed.height + 44) / fit / 2 +
                              22,
                          });
                        }}
                      >
                        <ScanLine size={16} />
                      </Tool>
                    ) : null}
                  </div>
                </div>
                {detailsOpen && (
                  <section className="bottom-panel">
                    <div className="bottom-tabs">
                      <button
                        className={tab === "parts" ? "active" : ""}
                        onClick={() => setTab("parts")}
                      >
                        <Layers size={14} /> Parts{" "}
                        <span>{project.parts.length}</span>
                      </button>
                      <button
                        className={tab === "issues" ? "active" : ""}
                        onClick={() => setTab("issues")}
                      >
                        <AlertTriangle size={14} /> Preflight{" "}
                        <span>{preview.issues.length}</span>
                      </button>
                      <div className="simulation">
                        <button
                          title={
                            playing ? "Pause simulation" : "Play simulation"
                          }
                          onClick={() => {
                            if (activeView.kind === "part") {
                              setPartPanel("cuts");
                              setMode("part");
                            } else setMode("job");
                            if (progress >= 100) setProgress(0);
                            setPlaying((v) => !v);
                          }}
                        >
                          {playing ? <Pause size={14} /> : <Play size={14} />}
                        </button>
                        <input
                          aria-label="Simulation progress"
                          type="range"
                          min="0"
                          max="100"
                          value={progress}
                          onChange={(e) => {
                            if (activeView.kind === "part") {
                              setPartPanel("cuts");
                              setMode("part");
                            } else setMode("job");
                            setProgress(Number(e.target.value));
                            setPlaying(false);
                          }}
                        />
                        <small>{Math.round(progress)}%</small>
                      </div>
                    </div>
                    {tab === "parts" ? (
                      <div className="parts-table">
                        <div className="table-row table-header">
                          <span>#</span>
                          <span>PART NAME</span>
                          <span>SIZE ({u.unit.toUpperCase()})</span>
                          <span>CONTOURS</span>
                          <span>CUT SIDE</span>
                        </div>
                        {project.parts.map((p, i) => (
                          <button
                            className={`table-row ${selected === p.id ? "selected" : ""}`}
                            key={p.id}
                            onClick={() => setSelected(p.id)}
                          >
                            <span>{String(i + 1).padStart(2, "0")}</span>
                            <span>
                              <span className="part-dot" />
                              {p.name}
                            </span>
                            <span>
                              {u.number(partBounds(p).width)} ×{" "}
                              {u.number(partBounds(p).height)}
                            </span>
                            <span>{p.contours.length}</span>
                            <span>{p.cut}</span>
                          </button>
                        ))}
                        {!project.parts.length ? (
                          <p className="muted empty-table">
                            Your sheet is empty. Import a vector file or create
                            a shape.
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="issues">
                        <p>
                          <AlertTriangle size={15} /> Review cutting settings
                          and sheet placement before posting.
                        </p>
                        {preview.issues.length ? (
                          preview.issues.map((s, i) => (
                            <p key={i}>
                              <AlertTriangle size={15} />
                              {s}
                            </p>
                          ))
                        ) : (
                          <p>
                            <Check size={15} />
                            No basic geometry warnings. Lead collisions,
                            self-intersections, and machine behavior are not
                            fully checked.
                          </p>
                        )}
                      </div>
                    )}
                  </section>
                )}
              </main>
            )}
          </div>
          <footer className="statusbar">
            <span>
              {current ? current.name : "No selection"} <i /> Grid {u.length(1)}{" "}
              <i /> SVG / DXF / STEP
            </span>
          </footer>
          <input
            hidden
            ref={importInput}
            type="file"
            accept=".svg,.dxf,.step,.stp,.png,.jpg,.jpeg,.gif,.webp,.bmp,.ttf,.otf,.woff,.woff2"
            multiple
            onChange={(e) => {
              void onImport(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <input
            hidden
            ref={openInput}
            type="file"
            accept=".wam,.json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                if (f.size > 20_000_000) throw Error("Project exceeds 20 MB");
                const loaded = readJob(JSON.parse(await f.text()));
                openDocument(loaded, f.name);
                notify("Job opened");
              } catch (err) {
                notify(`Could not open project: ${(err as Error).message}`);
              }
            }}
          />
          <input
            hidden
            ref={libraryInput}
            type="file"
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              try {
                if (file.size > 20_000_000)
                  throw Error("Database exceeds 20 MB");
                updateLibrary(
                  materialLibrarySchema.parse(JSON.parse(await file.text())),
                );
                notify("Material database imported");
              } catch (error) {
                notify((error as Error).message);
              }
            }}
          />
          {toast ? (
            <div className="toast" role="status">
              {toast}
              <button title="Dismiss" onClick={() => setToast("")}>
                <X size={14} />
              </button>
            </div>
          ) : null}
          {postReport ? (
            <PostReport
              report={postReport}
              onClose={() => setPostReport(null)}
            />
          ) : null}
          {palette ? (
            <div className="modal-backdrop" onClick={() => setPalette(false)}>
              <div
                className="command-palette"
                onClick={(e) => e.stopPropagation()}
              >
                <div>
                  <Command size={18} />
                  <input
                    autoFocus
                    placeholder="Search commands…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <kbd>ESC</kbd>
                </div>
                {commands
                  .filter((c) =>
                    c.name.toLowerCase().includes(query.toLowerCase()),
                  )
                  .map((c) => (
                    <button
                      key={c.name}
                      onClick={() => {
                        setPalette(false);
                        setQuery("");
                        c.action();
                      }}
                    >
                      {c.name}
                      <ChevronRight size={15} />
                    </button>
                  ))}
              </div>
            </div>
          ) : null}
        </div>
      </SettingDefaultsProvider>
    </DisplayUnitsContext.Provider>
  );
}
