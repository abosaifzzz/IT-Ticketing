// Asset group templates (migration 026).
// A TEMPLATE is a reusable recipe: asset types with quantities, e.g. 1 PC case + 1 keyboard + 1 mouse + 1 monitor.
// Assigning it ("issue") creates a SETUP group for that employee/department and takes every unit from the same
// inventory that individual assignments use: quantity stock records are split one unit at a time, serialized
// devices are the ones the user picked. All components are checked before anything is taken, and the whole
// assignment runs in one transaction, so a shortage of any component changes nothing.
// Returning a SETUP puts every unit back: units issued from stock merge into their stock record again.
import { randomUUID } from 'node:crypto'
import { reqId, integer, choice, id, str, bad } from './validation.js'
import { one, insert, update, audit, historyLink, defaultWarehouse } from './database.js'
import { createAsset } from './assets.js'
import { simpleAsset, simpleGroup, simpleCondition, saveAsset, state, checkVersion, simpleOwner, group } from './simple.js'
import { returnedStock } from './groupStock.js'

const note = str(4000)
const version = value => value === undefined ? undefined : integer(0, 4294967294)(value)
const working = ['NEW', 'USED']

function templateItems(value) {
  if (!Array.isArray(value) || value.length > 50) bad()
  const seen = new Set()
  return value.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(key => !['assetTypeId', 'quantity'].includes(key))) bad()
    if (row.quantity === undefined) bad()
    const assetTypeId = reqId(row.assetTypeId), quantity = integer(1, 100)(row.quantity)
    if (seen.has(assetTypeId)) bad('كل نوع أصل يظهر مرة واحدة في المجموعة. عدّل الكمية بدلًا من تكرار النوع.')
    seen.add(assetTypeId)
    return { assetTypeId, quantity }
  })
}
function deviceIds(value) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 500) bad()
  const ids = value.map(reqId)
  if (new Set(ids).size !== ids.length) bad('تم اختيار نفس الجهاز أكثر من مرة.')
  return ids
}

export async function templateRows(c, groupId, lock = false) {
  const [rows] = await c.execute(`SELECT i.*, t.name AS type_name, t.serial_mode, t.is_active AS type_active
    FROM am_group_template_items i JOIN am_categories t ON t.id=i.category_id WHERE i.group_id=? ORDER BY t.name, i.id${lock ? ' FOR UPDATE' : ''}`, [groupId])
  return rows
}
// The shared working inventory a template can draw from: warehouse stock records plus single unassigned units.
// Grouped, assigned, archived, faulty, reserved and in-maintenance records never count.
const poolWhere = `archived_at IS NULL AND custodian_type='none' AND workstation_id IS NULL
  AND technical_condition='GOOD' AND operational_status='AVAILABLE' AND quantity>0
  AND ((is_stock=TRUE AND COALESCE(serial_number,'')='') OR (is_stock=FALSE AND quantity=1))`
export async function availableByType(c, categoryIds) {
  if (!categoryIds.length) return {}
  const [rows] = await c.query(`SELECT category_id, SUM(quantity) n FROM am_assets WHERE category_id IN (?) AND ${poolWhere} GROUP BY category_id`, [categoryIds])
  return Object.fromEntries(rows.map(row => [row.category_id, Number(row.n)]))
}
export const templateItem = row => ({ id: row.id, assetTypeId: row.category_id, assetTypeName: row.type_name,
  serialMode: row.serial_mode, quantity: Number(row.quantity), typeActive: Boolean(row.type_active) })

const pickable = asset => !asset.archived_at && !asset.is_stock && Number(asset.quantity) === 1 && asset.custodian_type === 'none' &&
  !asset.workstation_id && asset.technical_condition === 'GOOD' && asset.operational_status === 'AVAILABLE'

async function custodianName(c, own) {
  if (own.custodian_type === 'employee') return (await one(c, 'employee_directory', own.employee_id, false)).full_name
  return (await one(c, 'departments', own.department_id, false)).name
}

export function templateHandlers() {
  return {
    // Replaces the whole component list of a template.
    simpleGroupItems: { spec: { id: reqId, items: templateItems, expectedVersion: version, notes: note }, async run(c, a, b) {
      const parent = await group(c, b.id)
      if (parent.group_kind !== 'TEMPLATE') bad('مكونات القالب تخص قوالب المجموعات فقط.', 409)
      checkVersion(parent, b.expectedVersion)
      const before = await templateRows(c, parent.id, true)
      for (const item of b.items) {
        const type = await one(c, 'am_categories', item.assetTypeId, false)
        if (!type.is_active && !before.some(row => row.category_id === type.id)) bad('Asset type is inactive')
      }
      await c.execute('DELETE FROM am_group_template_items WHERE group_id=?', [parent.id])
      const now = new Date()
      for (const item of b.items) await insert(c, 'am_group_template_items', { id: randomUUID(), group_id: parent.id,
        category_id: item.assetTypeId, quantity: item.quantity, created_by: a.id, created_at: now })
      const after = await templateRows(c, parent.id)
      await update(c, 'am_workstations', parent.id, { version: parent.version + 1 })
      await audit(c, a, 'workstation', parent.id, 'TEMPLATE_ITEMS', { items: before.map(templateItem) }, { items: after.map(templateItem), notes: b.notes })
      return { ...simpleGroup({ ...parent, version: parent.version + 1 }), items: after.map(templateItem) }
    } },
    // Assigns one copy of a template. `devices` are the picked units for serialized types (and optionally any other type).
    simpleGroupIssue: { spec: { id: reqId, custodianType: choice(['employee', 'department']), custodianId: reqId, locationId: id,
      devices: deviceIds, expectedVersion: version, notes: note }, async run(c, a, b) {
      const template = await group(c, b.id)
      if (template.group_kind !== 'TEMPLATE') bad('يمكن إسناد قوالب المجموعات فقط بهذه الطريقة.', 409)
      checkVersion(template, b.expectedVersion)
      const items = await templateRows(c, template.id)
      if (!items.length) bad('أضف مكونات إلى المجموعة قبل إسنادها.', 409)
      const own = await simpleOwner(c, b.custodianType, b.custodianId)
      const location = await defaultWarehouse(c, b.locationId)
      // Lock picked devices in a fixed order, then check every component before taking anything.
      const chosen = []
      for (const assetId of [...b.devices].sort()) chosen.push(await one(c, 'am_assets', assetId))
      const problems = [], plan = []
      for (const device of chosen) {
        if (!items.some(item => item.category_id === device.category_id)) problems.push(`${device.asset_tag}: ليس من مكونات هذه المجموعة`)
        else if (!pickable(device)) problems.push(`${device.asset_tag}: غير متاح (مسند أو ضمن مجموعة أو غير سليم)`)
      }
      for (const item of items) {
        const picked = chosen.filter(device => device.category_id === item.category_id && pickable(device))
        if (picked.length > item.quantity) { problems.push(`${item.type_name}: تم اختيار ${picked.length} والمطلوب ${item.quantity}`); continue }
        for (const asset of picked) plan.push({ asset, take: 1 })
        let need = item.quantity - picked.length
        if (need && item.serial_mode === 'REQUIRED') { problems.push(`${item.type_name}: اختر ${need} من الأجهزة المرقمة`); continue }
        if (need) {
          const [rows] = await c.execute(`SELECT * FROM am_assets WHERE category_id=? AND ${poolWhere}
            ORDER BY is_stock DESC, (COALESCE(serial_number,'')<>'') ASC, created_at, id FOR UPDATE`, [item.category_id])
          for (const row of rows) {
            if (!need) break
            if (chosen.some(device => device.id === row.id)) continue
            const take = row.is_stock ? Math.min(need, Number(row.quantity)) : 1
            plan.push({ asset: row, take })
            need -= take
          }
          if (need) problems.push(`${item.type_name}: المطلوب ${item.quantity} والمتاح ${item.quantity - need}`)
        }
      }
      if (problems.length) bad('لا يمكن إسناد المجموعة، ولم يُخصم أي شيء من المخزون. ' + problems.join('، ') + '.', 409)

      const name = await custodianName(c, own)
      const suffix = ` (${randomUUID().slice(0, 6)})`
      const setup = { id: randomUUID(), name: `${template.name} — ${name}`.slice(0, 160 - suffix.length) + suffix,
        description: template.description ?? '', location_id: location.id, department_id: own.department_id, employee_id: own.employee_id,
        is_active: true, version: 0, group_kind: 'SETUP', template_id: template.id, created_at: new Date() }
      await insert(c, 'am_workstations', setup)
      const notes = b.notes || `صرف ضمن ${template.name}`
      const attach = async unit => {
        const after = await saveAsset(c, a, unit, { ...own, workstation_id: setup.id, location_id: location.id,
          ...state(simpleCondition(unit), true) }, 'GROUP_ADD', notes)
        await historyLink(c, a, setup.id, unit.id, 'ATTACH')
        return after
      }
      const members = []
      for (const step of plan) {
        if (!step.asset.is_stock) { members.push(await attach(step.asset)); continue }
        // Group members are single units: take each unit out of the stock record as its own record.
        const source = await saveAsset(c, a, step.asset, { quantity: Number(step.asset.quantity) - step.take }, 'GROUP_STOCK_ISSUE', notes)
        for (let index = 0; index < step.take; index++) {
          const unit = await createAsset(c, a, { categoryId: source.category_id, brand: source.brand, model: source.model, serialNumber: '', quantity: 1,
            isStock: false, sourceAssetId: source.id, usageCondition: source.usage_condition, technicalCondition: 'GOOD', operationalStatus: 'AVAILABLE',
            locationId: source.location_id, custodianType: 'none', employeeId: null, departmentId: null, receivedDate: null, supplier: '', notes: source.notes }, { simple: true })
          members.push(await attach(unit))
        }
      }
      const issued = { ...simpleGroup(setup), custodianName: name }
      await audit(c, a, 'workstation', setup.id, 'SETUP_ISSUE', null, { ...issued, memberIds: members.map(row => row.id) })
      await audit(c, a, 'workstation', template.id, 'TEMPLATE_ISSUE', null, { setupId: setup.id, custodianName: name, notes: b.notes })
      return { ...issued, members: members.map(simpleAsset) }
    } },
  }
}

// Returns an issued SETUP completely. Called from the group custody endpoint with action RETURN;
// b.locationId is already resolved to a warehouse by the caller.
export async function returnSetup(c, a, parent, b) {
  checkVersion(parent, b.expectedVersion)
  const [units] = await c.execute('SELECT * FROM am_assets WHERE workstation_id=? ORDER BY id FOR UPDATE', [parent.id])
  for (const row of b.returnConditions ?? []) if (!units.some(unit => unit.id === row.assetId)) bad('Return condition does not belong to this group')
  for (const unit of units) {
    const [[job]] = await c.execute("SELECT id FROM am_maintenance WHERE asset_id=? AND status='OPEN' FOR SHARE", [unit.id])
    if (job || simpleCondition(unit) === 'IN_MAINTENANCE') bad('Finish component maintenance before returning it', 409)
    const currentCondition = simpleCondition(unit)
    // Without an explicit choice a working unit keeps its condition and a faulty one stays faulty.
    const explicit = b.returnConditions?.find(row => row.assetId === unit.id)?.condition ?? b.returnCondition
    const selected = explicit ?? currentCondition
    if (working.includes(selected) && !working.includes(currentCondition) && (!b.repairConfirmed || !b.notes)) bad('Confirm repair/inspection before returning a faulty unit as working')
    const after = await saveAsset(c, a, unit, { workstation_id: null, custodian_type: 'none', employee_id: null, department_id: null,
      location_id: b.locationId, ...state(selected, false) }, 'RETURN', b.notes)
    await historyLink(c, a, parent.id, unit.id, 'DETACH')
    // Units taken from a stock record go back into stock. Faulty units stay separate records for repair.
    if (unit.source_asset_id && !unit.is_stock && [...working, 'OUT_OF_SERVICE'].includes(selected)) {
      await returnedStock(c, a, after, selected, b.locationId, b.notes)
      await saveAsset(c, a, after, { archived_at: new Date() }, 'MERGE_TO_WAREHOUSE', b.notes)
    }
  }
  const now = new Date()
  await c.execute('UPDATE am_group_components SET removed_at=?, removed_by=?, allocated_asset_id=NULL WHERE group_id=? AND removed_at IS NULL', [now, a.id, parent.id])
  const after = { ...parent, employee_id: null, department_id: null, location_id: b.locationId, is_active: false, archived_at: now, version: parent.version + 1 }
  await update(c, 'am_workstations', parent.id, { employee_id: null, department_id: null, location_id: b.locationId,
    is_active: false, archived_at: now, version: after.version })
  await audit(c, a, 'workstation', parent.id, 'SETUP_RETURN', simpleGroup(parent), { ...simpleGroup(after), returnedUnits: units.length, notes: b.notes })
  return simpleGroup(after)
}
