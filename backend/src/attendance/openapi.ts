// Swagger-compatible OpenAPI document kept local to the attendance module.
const text = { type: 'string' };
const uuid = { ...text, format: 'uuid' };
const date = { ...text, format: 'date' };
const instant = { ...text, format: 'date-time' };
const boolean = { type: 'boolean' };
const integer = { type: 'integer', minimum: 0 };

function json(schema: object) {
  return { 'application/json': { schema } };
}
function object(properties: Record<string, object>, required = Object.keys(properties)) {
  return { type: 'object', properties, required, additionalProperties: false };
}

const error = { description: 'Normalized API error', content: json({
  type: 'object', required: ['status', 'code', 'message', 'requestId'],
  properties: { status: integer, code: text, message: text, requestId: uuid,
    details: { type: 'array', items: object({ field: text, message: text }) } },
}) };
const range = [
  { name: 'from', in: 'query', schema: date }, { name: 'to', in: 'query', schema: date },
  { name: 'employeeId', in: 'query', schema: uuid },
];
const pagination = [
  { name: 'page', in: 'query', schema: { ...integer, minimum: 1, default: 1 } },
  { name: 'pageSize', in: 'query', schema: { ...integer, minimum: 1, maximum: 100, default: 25 } },
];
const pageMeta = object({ page: integer, pageSize: integer, totalItems: integer, totalPages: integer });
const clock = { ...text, pattern: '^(?:[01]\\d|2[0-3]):[0-5]\\d$' };
const shiftFields = {
  name: { ...text, maxLength: 120 }, startTime: clock, endTime: clock, timeZone: text,
  graceMinutes: { ...integer, maximum: 1439 }, breakMinutes: { ...integer, maximum: 1439 },
  allowRemote: boolean, active: boolean,
};
const shift = object({ id: uuid, companyId: uuid, ...shiftFields });
const schedule = object({ name: text, startTime: clock, endTime: clock, timeZone: text,
  graceMinutes: integer, breakMinutes: integer, allowRemote: boolean });
const assignment = object({ id: uuid, companyId: uuid, employeeId: uuid, shiftId: uuid,
  effectiveFrom: instant, schedule, assignedBy: uuid, createdAt: instant });
const nullableInstant = { ...instant, nullable: true };
const nullableCount = { ...integer, nullable: true };
const record = object({
  id: uuid, employee: object({ id: uuid, name: text, employeeNumber: text }), date, schedule,
  status: { ...text, enum: ['OPEN', 'COMPLETE', 'MISSING_CHECK_IN', 'MISSING_CHECK_OUT'] },
  source: { ...text, enum: ['SELF_SERVICE', 'CORRECTION'] }, remote: boolean,
  notes: { ...text, nullable: true }, originalIn: nullableInstant, originalOut: nullableInstant,
  checkIn: nullableInstant, checkOut: nullableInstant, lateMinutes: nullableCount,
  earlyMinutes: nullableCount, grossMinutes: nullableCount, workedMinutes: nullableCount,
  scheduledMinutes: integer,
});
const correctionInput = object({ date, checkIn: instant, checkOut: nullableInstant, reason: { ...text, maxLength: 500 } });
const correctionFields = {
  id: uuid, companyId: uuid, recordId: uuid, requestedBy: uuid, requestedAt: instant,
  reason: text, originalIn: nullableInstant, originalOut: nullableInstant,
  baselineIn: nullableInstant, baselineOut: nullableInstant, requestedIn: instant,
  requestedOut: nullableInstant, status: { ...text, enum: ['PENDING', 'APPROVED', 'REJECTED'] },
  decidedBy: { ...uuid, nullable: true }, decidedAt: nullableInstant,
  decisionReason: { ...text, nullable: true }, approvedRevision: nullableCount, pendingKey: { ...boolean, nullable: true },
};
const correction = object(correctionFields);
const array = (items: object) => ({ type: 'array', items });
const param = (name: string) => ({ name, in: 'path', required: true, schema: uuid });
const workDateInput = { date, kind: { ...text, enum: ['WORKDAY', 'HOLIDAY', 'OFF_DAY'] }, reason: text };
const importFields = { id: uuid, source: text, rowCount: integer, createdAt: instant };
const importBatch = object({ ...importFields,
  rejected: array(object({ rowNumber: integer, code: text })),
  rows: array(object({ employeeNumber: text, rowNumber: integer, workDate: instant,
    checkIn: instant, checkOut: instant,
    result: { ...text, enum: ['MATCHED_ORIGINAL', 'MATCHED_EFFECTIVE', 'CONFLICT', 'NO_RECORD'] },
  })),
});
function operation(summary: string, data: object, options: {
  status?: number; body?: object; parameters?: object[]; paged?: boolean; multipart?: boolean;
} = {}) {
  const { status = 200, body, parameters = [], paged = false, multipart = false } = options;
  return {
    summary, parameters,
    ...(body && { requestBody: { required: true, content: multipart ? { 'multipart/form-data': { schema: body } } : json(body) } }),
    responses: {
      [status]: { description: 'Success', content: json(object({ data, ...(paged && { pagination: pageMeta }) })) },
      400: error, 401: error, 403: error, 404: error, 409: error, ...(multipart && { 413: error }), 500: error,
    },
  };
}
export const attendanceSpec = {
  openapi: '3.0.3', info: { title: 'SecureBytes Attendance', version: '1.0.0' },
  servers: [{ url: '/api/v1' }], security: [{ bearerAuth: [] }],
  components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
  paths: {
    '/shifts': {
      get: operation('List company shifts', array(shift)),
      post: operation('Create shift', shift, { status: 201, body: object(shiftFields) }),
    },
    '/shifts/{id}': { put: operation('Update shift configuration', shift, { parameters: [param('id')], body: object(shiftFields) }) },
    '/shifts/assignments/{employeeId}': {
      get: operation('List scoped assignment history', array(assignment), { parameters: [param('employeeId')] }),
      post: operation('Assign shift from work date', assignment, {
        status: 201, parameters: [param('employeeId')], body: object({ shiftId: uuid, effectiveFrom: date }),
      }),
    },
    '/attendance': { get: operation('List scoped daily records or employee history', array(record), {
      parameters: [...range, ...pagination], paged: true,
    }) },
    '/attendance/summary': { get: operation('Summarize a scoped date range', object({
      records: integer, complete: integer, open: integer, missingCheckIn: integer, missingCheckOut: integer,
      late: integer, early: integer, workedMinutes: integer, scheduledMinutes: integer,
      coverage: object({
        recordedPresenceDays: integer, approvedLeaveDays: integer, scheduledWorkdays: integer,
        holidayDays: integer, offDays: integer, unknownScheduleDays: integer, unaccountedWorkdays: integer,
        confirmedAbsences: { ...nullableCount, enum: [null], description: 'No confirmed absence source is configured' },
      }),
    }), { parameters: range.map(entry => ({ ...entry, required: entry.name !== 'employeeId' })) }) },
    '/attendance/calendar/{branchId}': {
      get: operation('List current explicit calendar dates for a company branch (HR/Admin)',
        array(object({ ...workDateInput, revision: integer, createdAt: instant })), {
          parameters: [param('branchId'), ...range.slice(0, 2).map(entry => ({ ...entry, required: true }))],
        }),
      post: operation('Append a branch work-date revision (HR/Admin)',
        object({ id: uuid, date, kind: workDateInput.kind, revision: integer }), {
          parameters: [param('branchId')], status: 201, body: object(workDateInput),
        }),
    },
    '/attendance/imports': {
      get: operation('List staged attendance batches (HR/Admin)',
        array(object({ ...importFields, _count: object({ rows: integer }) })), { parameters: pagination, paged: true }),
      post: operation('Stage and reconcile a CSV, never write attendance (HR/Admin)', importBatch, {
        status: 201, multipart: true, body: object({ source: text, file: { ...text, format: 'binary' } }),
      }),
    },
    '/attendance/imports/{id}': {
      get: operation('View staged reconciliation and invalid row codes (HR/Admin)', importBatch, { parameters: [param('id')] }),
    },
    '/attendance/check-in': { post: operation('Punch in as the linked employee', record, {
      status: 201, body: object({ remote: boolean, notes: { ...text, maxLength: 500 } }, []),
    }) },
    '/attendance/check-out': { post: operation('Punch out of the linked employee’s open session', record, { status: 201 }) },
    '/attendance/corrections': {
      get: operation('List scoped correction history', array(object({
        ...correctionFields, record: object({ employeeId: uuid, date: instant }),
      })), { parameters: [...range, ...pagination], paged: true }),
      post: operation('Request an adjustment for own attendance', correction, { status: 201, body: correctionInput }),
    },
    '/attendance/corrections/employee/{employeeId}': {
      post: operation('Propose an adjustment for a company employee', correction, {
        status: 201, parameters: [param('employeeId')], body: correctionInput,
      }),
    },
    '/attendance/corrections/{id}/decision': {
      post: operation('Decide an authorized request', correction, {
        status: 201, parameters: [param('id')], body: object({
          decision: { ...text, enum: ['APPROVED', 'REJECTED'] }, reason: { ...text, maxLength: 500 },
        }),
      }),
    },
  },
};
