// Response and request shapes of the MediTwist API (camelCase JSON).

export interface PersonaView {
  code: string;
  displayName: string;
  shownAs: string;
  roles: string[];
  usedToShow: string;
}

export interface EnterResult {
  workspaceCode: string;
  displayName: string;
  primaryColour: string;
  expiresUtc: string;
  personas: PersonaView[];
  isPlatform: boolean;
}

export interface PersonaResult {
  userId: string;
  displayName: string;
  roles: string[];
  workspaceCode: string;
  personaCode: string;
  antiforgeryToken: string;
}

export interface SandboxContext {
  workspaceCode: string;
  displayName: string;
  logoText: string;
  primaryColour: string;
  expiresUtc: string;
  personaCode: string | null;
  personaName: string | null;
  personas: PersonaView[];
  bannerText: string;
  languages: string[];
  language: string;
  voiceSpeed: number;
  clientName: string;
}

export interface TenantRow {
  tenantId: string;
  code: string;
  name: string;
  status: string;
  tier: string | null;
  countryCode: string;
  timeZone: string;
}

export interface DepartmentRow {
  departmentId: string;
  siteId: string;
  specialtyCode: string;
  name: string;
  specialtyName: string;
}

export interface Me {
  userId: string;
  displayName: string;
  roles: string[];
  personaCode: string | null;
  workspaceCode: string | null;
  tenant: TenantRow | null;
  department: DepartmentRow | null;
  departments: DepartmentRow[];
}

export interface SearchResult {
  cardId: string;
  specialtyCode: string;
  packCode: string;
  title: string;
  statement: string;
  plainLanguage: string;
  grade: number;
  strength: string;
  sourceCode: string;
  sourceReference: string;
  reviewDue: string;
  languageCode: string;
  isMachineDraft: boolean;
}

export interface SearchResponse {
  query: string;
  languageCode: string;
  results: SearchResult[];
}

export interface PathwayListItem {
  pathwayId: string;
  universalPathwayId: string;
  code: string;
  title: string;
  specialtyCode: string;
  packCode: string | null;
  isLocalVariation: boolean;
  versionNo: number;
  universalVersionNo: number | null;
  hasGuidelineUpdate: boolean;
  effectiveFrom: string;
}

export interface PathwayField {
  path: string;
  label: string;
  kind: string;
  section: string;
  value: string | null;
  unit: string | null;
  isLocked: boolean;
  stricterWhen: string;
  clinicianSupplied: boolean;
  isMachineTranslation: boolean;
}

export interface PathwayDefinition {
  code: string;
  title: string;
  specialtyCode?: string | null;
  sourceReference?: string | null;
  fields: PathwayField[];
}

export interface ViewSection {
  section: string;
  fields: PathwayField[];
}

export interface PathwayView {
  pathwayId: string;
  universalPathwayId: string;
  code: string;
  title: string;
  specialtyCode: string;
  isLocalVariation: boolean;
  versionNo: number;
  effectiveFrom: string;
  sourceReference: string | null;
  languageCode: string;
  viewedAsRoles: string[];
  allowedSections: string[];
  sections: ViewSection[];
  isPreview: boolean;
}

export interface DefinitionResponse {
  pathwayId: string;
  universalPathwayId: string;
  isLocalVariation: boolean;
  versionNo: number;
  universalVersionNo: number | null;
  definition: PathwayDefinition;
}

export interface CompareField {
  path: string;
  label: string;
  section: string;
  universalValue: string | null;
  localValue: string | null;
  differs: boolean;
  isLocked: boolean;
  unit: string | null;
}

export interface CompareResponse {
  localPathwayId: string;
  universalPathwayId: string;
  localVersionNo: number;
  universalVersionNo: number | null;
  basedOnUniversalVersion: number | null;
  fields: CompareField[];
}

export interface VersionListItem {
  versionNo: number;
  effectiveFrom: string;
  publishedUtc: string;
  publishedBy: string;
  packVersion: string | null;
  baseUniversalVersion: number | null;
  changeRequestId: string | null;
  isCurrent: boolean;
}

export interface VersionDefinition {
  pathwayId: string;
  versionNo: number;
  effectiveFrom: string;
  publishedUtc: string;
  publishedBy: string;
  packVersion: string | null;
  baseUniversalVersion: number | null;
  isCurrent: boolean;
  definition: PathwayDefinition;
}

/** The server serialises ChangeClass as a number: 0 Stricter, 1 Neutral, 2 Looser. */
export type ChangeClassValue = number | string;

export interface FieldChange {
  path: string;
  label: string;
  from: string | null;
  to: string | null;
  class: ChangeClassValue;
}

export interface FieldValue {
  path: string;
  value: string | null;
}

export interface ClassifyResponse {
  classification: string;
  changes: FieldChange[];
  requiredApprovals: number;
  needsRationale: boolean;
  minimumRationaleLength: number;
}

export interface ApprovalView {
  approverUserId: string;
  approverName: string | null;
  decision: string;
  comment: string | null;
  decidedUtc: string;
  signature: string;
}

export interface MergeConflict {
  path: string;
  label: string;
  baseValue: string | null;
  universalValue: string | null;
  localValue: string | null;
}

export interface ChangeView {
  changeRequestId: string;
  pathwayId: string;
  kind: string;
  title: string;
  status: string;
  classification: string;
  rationale: string | null;
  requiredApprovals: number;
  approvals: number;
  authorUserId: string;
  authorName: string | null;
  createdUtc: string;
  submittedUtc: string | null;
  publishedUtc: string | null;
  effectiveFrom: string | null;
  changes: FieldChange[];
  decisions: ApprovalView[];
  conflicts: MergeConflict[];
  canDecide: boolean;
  canPublish: boolean;
  canSubmit: boolean;
  publishedPathwayId: string | null;
  publishedVersionNo: number | null;
}

export interface UpdateItem {
  localPathwayId: string;
  universalPathwayId: string;
  code: string;
  title: string;
  basedOnVersion: number;
  newVersion: number;
  packVersion: string | null;
  openProposalId: string | null;
}

export interface CalculatorInfo {
  code: string;
  name: string;
  formula: string;
  resultUnit: string;
  inputs: string[];
}

export interface LastExport {
  createdUtc: string;
  contentHash: string;
  pathwayCount: number;
}

export interface DepartmentHome {
  department: DepartmentRow;
  layout: string[];
  pathways: PathwayListItem[];
  recent: PathwayListItem[];
  calculators: CalculatorInfo[];
  onCallPhone: string;
  guidelineUpdates: number;
  approvalsWaiting: number;
  lastExport: LastExport | null;
  offlinePathwayCodes: string[];
}

export interface OfflinePackResponse {
  exportId: string;
  departmentId: string;
  createdUtc: string;
  contentHash: string;
  contentJson: string;
}

export interface LayerView {
  layer: string;
  layerId: number;
  scopeKey: string | null;
  valueJson: string | null;
  isLocked: boolean;
  allowed: boolean;
  isSource: boolean;
  ignoredReason: string | null;
  modifiedBy: string | null;
}

export interface IgnoredOverride {
  layer: number | string;
  valueJson: string;
  reason: string;
}

export interface ResolvedView {
  key: string;
  description: string;
  valueType: string;
  minLayer: string;
  maxLayer: string;
  value: unknown;
  sourceLayer: string;
  isLocked: boolean;
  lockedAt: string | null;
  layers: LayerView[];
  ignoredOverrides: IgnoredOverride[];
}

export interface ImpactRow {
  departmentId: string;
  department: string;
  site: string;
  before: string;
  after: string;
  changes: boolean;
  sourceAfter: string;
}

export interface PreviewResponse {
  tryIt: ResolvedView;
  sitesAffected: number;
  departmentsAffected: number;
  departmentsTotal: number;
  impact: ImpactRow[];
  wouldBeRefusedBecause: string | null;
}

export interface HistoryRow {
  valueJson: string;
  isLocked: boolean;
  modifiedBy: string;
  validFrom: string;
  validTo: string | null;
  isCurrent: boolean;
}

export interface SetupStep {
  number: number;
  code: string;
  title: string;
  done: boolean;
  completedUtc: string | null;
  detail: string | null;
}

export interface SetupStatus {
  tenantStatus: string;
  tenantName: string;
  tier: string | null;
  startedUtc: string;
  completedUtc: string | null;
  steps: SetupStep[];
  minutesTaken: number | null;
}

export interface GoLiveCheck {
  code: string;
  title: string;
  passed: boolean;
  detail: string;
}

export interface CatalogueRow {
  packId: string;
  packCode: string;
  version: string;
  versionSort: number;
  specialtyCode: string;
  sourceCode: string;
  title: string | null;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  cardCount: number;
  pathwayCount: number;
  publishedUtc: string;
  isSandbox: boolean;
  licenceNote: string | null;
  sourceName: string | null;
  installedVersion: string | null;
}

export interface FormularyItem {
  genericName: string;
  brandName: string;
  form: string;
  restricted: boolean;
}

export interface FormularyPreview {
  lines: number;
  added: FormularyItem[];
  changed: { before: FormularyItem; after: FormularyItem }[];
  removed: FormularyItem[];
  unchanged: number;
}

export interface CountItem {
  label: string;
  count: number;
  extra: string | null;
}

export interface Chart {
  title: string;
  isSample: boolean;
  items: CountItem[];
}

export interface AuditRow {
  auditEventId: number;
  occurredUtc: string;
  actorUserId: string;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  outcome: string;
  detailsJson: string | null;
  traceId: string | null;
}

export interface WorkspaceView {
  code: string;
  clientName: string;
  templateCode: string;
  tenantId: string;
  countryCode: string;
  timeZone: string;
  languagesJson: string;
  displayName: string;
  primaryColour: string;
  expiresUtc: string;
  status: string;
  createdUtc: string;
  lastResetUtc: string | null;
  lastEnteredUtc: string | null;
  codeRotatedUtc: string | null;
  feedbackCount: number;
}

export interface IssuedCode {
  workspaceCode: string;
  accessCode: string;
  expiresUtc: string;
}

export interface FeedbackRow {
  workspaceCode: string;
  personaCode: string;
  tourStep: string;
  rating: number;
  note: string | null;
  createdUtc: string;
}

export interface DemoQueries {
  mustReturn: Record<string, string[]>;
  mustReturnNothing: Record<string, string[]>;
}

export interface CalculateResponse {
  code: string;
  value: number;
  display: number;
  unit: string;
  formula: string;
  label: string;
}
