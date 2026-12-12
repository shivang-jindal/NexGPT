/** Runtime validation at the storage boundary: never trust loaded or imported data. */

import {
  BACKUP_FORMAT,
  SCHEMA_VERSION,
  type AppData,
  type BackupDocument,
  type NetworkMode,
  type Role,
} from './types'

export interface ValidationReport {
  ok: boolean
  errors: string[]
}

const ROLES: Role[] = ['owner', 'co-owner', 'salesperson', 'stock-operator']
const NETWORK_MODES: NetworkMode[] = ['local-only', 'opt-in']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function field(report: ValidationReport, record: Record<string, unknown>, key: string, path: string): unknown {
  if (!(key in record)) report.errors.push(`${path}.${key} is missing`)
  return record[key]
}

function stringField(report: ValidationReport, record: Record<string, unknown>, key: string, path: string): string {
  const value = field(report, record, key, path)
  if (!isString(value)) report.errors.push(`${path}.${key} must be a string`)
  return isString(value) ? value : ''
}

function numberField(report: ValidationReport, record: Record<string, unknown>, key: string, path: string): number {
  const value = field(report, record, key, path)
  if (!isFiniteNumber(value)) report.errors.push(`${path}.${key} must be a finite number`)
  return isFiniteNumber(value) ? value : 0
}

function listField(
  report: ValidationReport,
  record: Record<string, unknown>,
  key: string,
  path: string,
  validate: (item: unknown, itemPath: string, report: ValidationReport) => void,
): unknown[] {
  const value = field(report, record, key, path)
  if (!Array.isArray(value)) {
    report.errors.push(`${path}.${key} must be an array`)
    return []
  }
  value.forEach((item, index) => validate(item, `${path}.${key}[${index}]`, report))
  return value
}

function validateRecord(
  value: unknown,
  path: string,
  report: ValidationReport,
  checks: (record: Record<string, unknown>, path: string, report: ValidationReport) => void,
): void {
  if (!isRecord(value)) {
    report.errors.push(`${path} must be an object`)
    return
  }
  checks(value, path, report)
}

export function validateAppData(value: unknown): ValidationReport {
  const report: ValidationReport = { ok: false, errors: [] }

  if (!isRecord(value)) {
    report.errors.push('data must be an object')
    return report
  }

  const version = numberField(report, value, 'schemaVersion', 'data')
  if (version !== SCHEMA_VERSION) report.errors.push(`schemaVersion ${version} is not supported`)

  listField(report, value, 'workspaces', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      stringField(rr, rec, 'id', p)
      stringField(rr, rec, 'name', p)
      numberField(rr, rec, 'createdAt', p)
    }),
  )

  listField(report, value, 'actors', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      stringField(rr, rec, 'id', p)
      stringField(rr, rec, 'workspaceId', p)
      stringField(rr, rec, 'name', p)
      const role = stringField(rr, rec, 'role', p)
      if (!ROLES.includes(role as Role)) rr.errors.push(`${p}.role is not a known role`)
      numberField(rr, rec, 'createdAt', p)
    }),
  )

  listField(report, value, 'customers', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      stringField(rr, rec, 'id', p)
      stringField(rr, rec, 'workspaceId', p)
      stringField(rr, rec, 'name', p)
      stringField(rr, rec, 'contact', p)
      stringField(rr, rec, 'note', p)
      numberField(rr, rec, 'createdAt', p)
    }),
  )

  listField(report, value, 'stock', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      stringField(rr, rec, 'id', p)
      stringField(rr, rec, 'workspaceId', p)
      stringField(rr, rec, 'sku', p)
      stringField(rr, rec, 'name', p)
      const quantity = numberField(rr, rec, 'quantity', p)
      if (quantity < 0) rr.errors.push(`${p}.quantity cannot be negative`)
      numberField(rr, rec, 'reorderLevel', p)
      numberField(rr, rec, 'updatedAt', p)
    }),
  )

  listField(report, value, 'captures', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      stringField(rr, rec, 'id', p)
      stringField(rr, rec, 'workspaceId', p)
      stringField(rr, rec, 'kind', p)
      stringField(rr, rec, 'source', p)
      stringField(rr, rec, 'content', p)
      numberField(rr, rec, 'capturedAt', p)
      stringField(rr, rec, 'capturedBy', p)
    }),
  )

  listField(report, value, 'tasks', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      stringField(rr, rec, 'id', p)
      stringField(rr, rec, 'workspaceId', p)
      stringField(rr, rec, 'title', p)
      stringField(rr, rec, 'detail', p)
      stringField(rr, rec, 'ownerId', p)
      stringField(rr, rec, 'status', p)
      numberField(rr, rec, 'createdAt', p)
      numberField(rr, rec, 'updatedAt', p)
    }),
  )

  listField(report, value, 'drafts', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      stringField(rr, rec, 'id', p)
      stringField(rr, rec, 'workspaceId', p)
      stringField(rr, rec, 'body', p)
      stringField(rr, rec, 'channel', p)
      stringField(rr, rec, 'to', p)
      const key = stringField(rr, rec, 'idempotencyKey', p)
      if (key.length === 0) rr.errors.push(`${p}.idempotencyKey cannot be empty`)
      stringField(rr, rec, 'status', p)
      numberField(rr, rec, 'createdAt', p)
      numberField(rr, rec, 'updatedAt', p)
    }),
  )

  listField(report, value, 'approvals', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      stringField(rr, rec, 'id', p)
      stringField(rr, rec, 'workspaceId', p)
      stringField(rr, rec, 'action', p)
      stringField(rr, rec, 'targetId', p)
      stringField(rr, rec, 'requestedBy', p)
      stringField(rr, rec, 'status', p)
      numberField(rr, rec, 'createdAt', p)
      if (!Array.isArray(rec.approvals)) rr.errors.push(`${p}.approvals must be an array`)
    }),
  )

  listField(report, value, 'deliveries', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      const key = stringField(rr, rec, 'idempotencyKey', p)
      if (key.length === 0) rr.errors.push(`${p}.idempotencyKey cannot be empty`)
      stringField(rr, rec, 'workspaceId', p)
      stringField(rr, rec, 'draftId', p)
      stringField(rr, rec, 'status', p)
      stringField(rr, rec, 'provider', p)
      stringField(rr, rec, 'detail', p)
      numberField(rr, rec, 'at', p)
      if (typeof rec.demo !== 'boolean') rr.errors.push(`${p}.demo must be a boolean`)
      if (typeof rec.duplicate !== 'boolean') rr.errors.push(`${p}.duplicate must be a boolean`)
    }),
  )

  listField(report, value, 'audit', 'data', (item, path, r) =>
    validateRecord(item, path, r, (rec, p, rr) => {
      numberField(rr, rec, 'seq', p)
      stringField(rr, rec, 'workspaceId', p)
      numberField(rr, rec, 'at', p)
      stringField(rr, rec, 'action', p)
      stringField(rr, rec, 'targetType', p)
      stringField(rr, rec, 'targetId', p)
      stringField(rr, rec, 'detail', p)
      stringField(rr, rec, 'source', p)
    }),
  )

  validateRecord(value.settings, 'data.settings', report, (rec, p, rr) => {
    const mode = stringField(rr, rec, 'networkMode', p)
    if (!NETWORK_MODES.includes(mode as NetworkMode)) rr.errors.push(`${p}.networkMode is not valid`)
    validateRecord(rec.policy, `${p}.policy`, rr, (policy, pp, pr) => {
      validateRecord(policy.tiers, `${pp}.tiers`, pr, (tiers, tp, tr) => {
        for (const action of ['send-message', 'adjust-stock', 'delete-record', 'export-data', 'change-policy']) {
          const tier = stringField(tr, tiers, action, tp)
          if (!['auto', 'review', 'dual'].includes(tier)) tr.errors.push(`${tp}.${action} is not a valid tier`)
        }
      })
    })
  })

  validateRecord(value.session, 'data.session', report, (rec, p, rr) => {
    numberField(rr, rec, 'outboundBlockedCount', p)
  })

  report.ok = report.errors.length === 0
  return report
}

export function validateBackupDocument(value: unknown): ValidationReport {
  const report: ValidationReport = { ok: false, errors: [] }
  if (!isRecord(value)) {
    report.errors.push('backup must be an object')
    return report
  }
  if (value.format !== BACKUP_FORMAT) report.errors.push('backup format is not recognised')
  const backupVersion = numberField(report, value, 'schemaVersion', 'backup')
  if (backupVersion !== SCHEMA_VERSION) report.errors.push(`backup schemaVersion ${backupVersion} is not supported`)
  numberField(report, value, 'exportedAt', 'backup')
  stringField(report, value, 'source', 'backup')
  stringField(report, value, 'checksum', 'backup')
  if (!Array.isArray(value.domains)) report.errors.push('backup.domains must be an array')

  const dataReport = validateAppData(value.data)
  for (const error of dataReport.errors) report.errors.push(`data: ${error}`)

  report.ok = report.errors.length === 0
  return report
}

export function asAppData(value: unknown): AppData {
  const report = validateAppData(value)
  if (!report.ok) throw new Error(`Invalid application data: ${report.errors.join('; ')}`)
  return value as AppData
}

export function asBackupDocument(value: unknown): BackupDocument {
  const report = validateBackupDocument(value)
  if (!report.ok) throw new Error(`Invalid backup: ${report.errors.join('; ')}`)
  return value as BackupDocument
}
