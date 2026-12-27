export type ApiSuccess<T> = { data: T };
export type ApiCollection<T> = ApiSuccess<T[]>;
export type PaginationRequest = { page?: number; pageSize?: number };
export type PaginationMeta = { page: number; pageSize: number; totalItems: number; totalPages: number };
export type ApiPage<T> = ApiCollection<T> & { pagination: PaginationMeta };

export type ValidationFieldError = { field: string; message: string };
export type ApiErrorCode = 'BAD_REQUEST' | 'VALIDATION_ERROR' | 'UNAUTHENTICATED'
  | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'INTERNAL_ERROR' | 'REQUEST_FAILED'
  | LeaveErrorCode;
export type LeaveErrorCode = 'LEAVE_INELIGIBLE' | 'LEAVE_OVERLAP' | 'LEAVE_INSUFFICIENT_BALANCE' | 'LEAVE_APPROVER_UNAVAILABLE';
export type ApiError = {
  status: number;
  code: ApiErrorCode;
  message: string;
  requestId: string;
  details?: ValidationFieldError[];
};
export type LoginResponse = { accessToken: string };
export type SelfServiceEmployee = { id: string; name: string; employeeNumber: string };
export type EmployeeDocumentMetadata = {
  id: string; title: string; mediaType: string; size: number; employeeVisible: boolean;
  createdAt: string; archivedAt: string | null; employee: SelfServiceEmployee;
};
export type EmployeeDocumentEvent = {
  id: string; actor: string | null; action: 'UPLOADED' | 'ARCHIVED' | 'DOWNLOADED'; reason: string | null; createdAt: string;
};
export type PhoneChange = {
  id: string; previousPhone: string | null; requestedPhone: string; reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED'; requestedAt: string; decidedAt: string | null;
  decisionReason: string | null; employee: SelfServiceEmployee;
};
export type ProfileChangeValues = { firstName: string | null; lastName: string | null } | { workEmail: string | null };
export type ProfileChange = {
  id: string; field: 'NAME' | 'WORK_EMAIL'; previous: ProfileChangeValues; proposed: ProfileChangeValues;
  reason: string; status: PhoneChange['status']; requestedAt: string;
  decidedAt: string | null; decisionReason: string | null; employee: SelfServiceEmployee;
};
export type ApprovalActivityItem = {
  id: string; kind: 'LEAVE' | 'ATTENDANCE' | 'PHONE' | 'PROFILE';
  status: 'PENDING_HR' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; at: string; requestId: string;
};
export type ReportCell = string | number | null;
export type ReportColumn = { key: string; label: string; format?: 'money' | 'percent' };
export type ReportResult = ApiPage<Record<string, ReportCell>> & { columns: ReportColumn[]; title: string };
export type ReportOptions = {
  branches: { id: string; name: string }[]; departments: { id: string; name: string }[];
  designations: { id: string; name: string }[]; periods: { id: string; month: number; year: number; status: string }[];
};
export type ReportDashboard = {
  total: number; active: number; inactive: number; joined: number;
  presentDays: number; lateDays: number; absentDays: null;
  observedPresenceRate: number | null; absenceRate: null;
  pendingLeave: number; pendingCorrections: number; pendingApprovals: number;
  approvedLeaveDays: number; lockedNet: number | null;
  attendance: { label: string; value: number }[];
  departments: { id: string | null; label: string; value: number }[];
  branches: { id: string | null; label: string; value: number }[];
  holidays: { id: string; date: string; title: string; branch: { id: string; name: string } | null }[];
  leave: { allocated: number; consumed: number; remaining: number };
};
export type PayrollStatus = 'DRAFT' | 'PROCESSING' | 'REVIEWED' | 'APPROVED' | 'LOCKED';
export type PayrollPeriod = { id: string; month: number; year: number; status: PayrollStatus;
  startDate: string; endDate: string; basicBasis: boolean; lockedAt: string | null };
export type PayrollSummary = PayrollPeriod & { count: number; gross: number; deductions: number; net: number };
export type PayrollLine = {
  id: string; employeeId: string; gross: number; fixedDeductions: number; unpaidDeduction: number; adjustment: number; net: number;
  workingDays: number; paidDays: number; unpaidDays: number; presentDays: number; calculationStatus: string;
  employeeSnapshot: { company: string; name: string; number: string; department: string | null; designation: string | null;
    branch?: string | null };
  salarySnapshot: { name: string; basic: number; hra: number; otherEarnings: number; employerContribution: number; basicBasis: boolean;
    effectiveFrom?: string; effectiveTo?: string | null; templateEffectiveFrom?: string };
  inputSnapshot?: { attendance: { recordId: string; date: string; approvedRevision: number | null }[];
    unpaidDates: string[]; unpaidRequests: { requestId: string; chargedDates: string[] }[] } | null;
  reversesRecordId?: string | null;
};
export type Payslip = PayrollLine & { period: Pick<PayrollPeriod, 'month' | 'year' | 'lockedAt'> };
export type PayrollRegister = PayrollPeriod & {
  records: PayrollLine[];
  events: { id: string; action: string; createdAt: string; detail: { reason?: string } | null }[];
  reconciliation: { total: PayrollTotals; branches: (PayrollTotals & { label: string })[];
    sourcesAvailable: number; legacyRecords: number; discrepancies: string[] };
  reversalCandidates: { id: string; employeeId: string; adjustment: number; period: Pick<PayrollPeriod, 'year' | 'month'> }[];
};
export type PayrollTotals = { employees: number; gross: number; deductions: number; adjustment: number; net: number };
export type SalaryTemplate = {
  id: string; name: string; effectiveFrom: string; active: boolean; gross: number;
  basic: number; hra: number; otherEarnings: number; fixedDeductions: number; employerContribution: number;
};
export type PayrollAssignment = {
  id: string; from: string; to: string | null;
  employee: { name: string; employeeNumber: string }; structure: { name: string; effectiveFrom: string;
    basic: number; hra: number; otherEarnings: number; fixedDeductions: number };
};
export type LeaveStatus = 'PENDING_MANAGER' | 'PENDING_HR' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type LeavePolicy = {
  id: string; effectiveFrom: string; employmentType: string | null;
  approval: 'MANAGER' | 'MANAGER_THEN_HR'; allowCarryForward: boolean;
  allowHalfDay: boolean; excludeHolidays: boolean;
};
export type LeavePortion = 'FULL' | 'AM' | 'PM';
export type LeavePreview = {
  days: number; calendarDays: number; portion: LeavePortion; excludedDates: string[];
  remaining: number | null; holidays: { date: string; name: string; branchId: string | null }[];
  issues: LeaveErrorCode[];
};
export type LeaveCalendar = {
  holidays: LeavePreview['holidays'];
  entries: { id: string; employee: string; startDate: string; endDate: string; days: number;
    portion: LeavePortion; status: LeaveStatus; excludedDates: string[] }[];
};
export type BranchLeaveAssignment = {
  id: string; effectiveFrom: string; branch: { id: string; name: string }; policy: { id: string; effectiveFrom: string };
};
export type LeaveType = {
  id: string; name: string; description: string | null; active: boolean; paid: boolean; policies?: LeavePolicy[];
};
export type LeaveApplication = {
  id: string; typeId: string; startDate: string; endDate: string; days: number; paid: boolean;
  calendarDays: number; portion: LeavePortion; excludedDates: string[];
  reason: string; status: LeaveStatus; submittedAt: string; submittedBy: string;
  employee: { id: string; name: string; employeeNumber: string };
};
export type LeaveDetail = LeaveApplication & {
  policy: LeavePolicy & { type: { id: string; name: string } };
  events: { id: string; actorId: string; fromStatus: LeaveStatus | null; toStatus: LeaveStatus;
    comment: string | null; createdAt: string }[];
};
export type LeaveBalance = { type: Pick<LeaveType, 'id' | 'name' | 'active'>; remaining: number; byKind: Record<string, number> };
export type LeaveLedgerEntry = { id: string; typeId: string; requestId: string | null; kind: string;
  days: number; reason: string; createdAt: string };
export type LeaveHoliday = { id: string; name: string; date: string; description: string | null; active: boolean };
export type AttendanceMetrics = {
  status: 'OPEN' | 'COMPLETE' | 'MISSING_CHECK_IN' | 'MISSING_CHECK_OUT';
  lateMinutes: number | null;
  earlyMinutes: number | null;
  grossMinutes: number | null;
  workedMinutes: number | null;
  scheduledMinutes: number;
};
export type AttendanceSchedule = {
  name: string; startTime: string; endTime: string; timeZone: string;
  graceMinutes: number; breakMinutes: number; allowRemote: boolean;
};
export type AttendanceShift = AttendanceSchedule & { id: string; active: boolean };
export type AttendanceAssignment = {
  id: string; shiftId: string; effectiveFrom: string; schedule: AttendanceSchedule;
};
export type AttendanceRecord = AttendanceMetrics & {
  id: string; employee: { id: string; name: string; employeeNumber: string }; date: string;
  schedule: AttendanceSchedule;
  source: 'SELF_SERVICE' | 'CORRECTION'; remote: boolean; notes: string | null;
  originalIn: string | null; originalOut: string | null; checkIn: string | null; checkOut: string | null;
};
export type AttendanceCoverage = {
  recordedPresenceDays: number; approvedLeaveDays: number; scheduledWorkdays: number;
  holidayDays: number; offDays: number; unknownScheduleDays: number; unaccountedWorkdays: number;
  confirmedAbsences: null;
};
export type BranchWorkDate = {
  date: string; kind: 'WORKDAY' | 'HOLIDAY' | 'OFF_DAY'; reason: string; revision: number; createdAt: string;
};
export type AttendanceImportBatch = {
  id: string; source: string; rowCount: number; createdAt: string; _count: { rows: number };
};
export type AttendanceImportDetail = Omit<AttendanceImportBatch, '_count'> & {
  rejected: { rowNumber: number; code: string }[];
  rows: { employeeNumber: string; rowNumber: number; workDate: string; checkIn: string; checkOut: string;
    result: 'MATCHED_ORIGINAL' | 'MATCHED_EFFECTIVE' | 'CONFLICT' | 'NO_RECORD' }[];
};
export type AttendanceSummary = {
  coverage: AttendanceCoverage;
  records: number; complete: number; open: number; missingCheckIn: number; missingCheckOut: number;
  late: number; early: number; workedMinutes: number; scheduledMinutes: number;
};
export type AttendanceCorrection = {
  id: string; requestedBy: string; requestedAt: string; reason: string;
  originalIn: string | null; originalOut: string | null;
  baselineIn: string | null; baselineOut: string | null;
  requestedIn: string; requestedOut: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  decidedAt: string | null; decidedBy: string | null; decisionReason: string | null;
  record: { employeeId: string; date: string };
};
export type OrganizationItem = { id: string; name: string; active: boolean };
export type EmployeeProfile = {
  id: string;
  companyId: string;
  employeeNumber: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  workEmail: string | null;
  phone: string | null;
  employmentType: string | null;
  joiningDate: string | null;
  active: boolean;
  branchId: string | null;
  departmentId: string | null;
  designationId: string | null;
  managerId: string | null;
};
export type AuthIdentity = {
  id: string;
  email: string;
  companyId: string;
  company: { name: string };
  role: { id: string; name: string };
};
export type ScopedTeamMember = {
  employeeNumber: string;
  name: string;
  designation: { name: string } | null;
};
export type AccessHeadcount = { active: number; inactive: number };
export type Announcement = { id: string; title: string; body: string; publishedAt: string; archivedAt: string | null };
export type AccessAuditSummary = {
  from: string;
  to: string;
  assignmentEvents: number;
  uploads: number;
  downloads: number;
  archives: number;
};
