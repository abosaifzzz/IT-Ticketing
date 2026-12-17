import { uuid } from '../../lib/uuid.js'
import {httpClient} from '../auth/authService.js'

const root = '/asset-management/simple'
const query = values => new URLSearchParams(Object.entries(values).filter(([, value]) => value !== '' && value !== null && value !== undefined)).toString()
const path = (kind, id = '') => `${root}/${kind}${id ? `/${encodeURIComponent(id)}` : ''}`

export const simpleConditions = Object.freeze({NEW:'جديد', USED:'مستعمل', FAULTY:'معطل', OUT_OF_SERVICE:'خارج الخدمة', IN_MAINTENANCE:'قيد الصيانة'})
export const returnConditions = Object.freeze({NEW:'جديد', USED:'مستعمل', OUT_OF_SERVICE:'خارج الخدمة'})
export const serialModes = Object.freeze({REQUIRED:'إلزامي', OPTIONAL:'اختياري', DISABLED:'معطل'})
export const custodyLabels = Object.freeze({none:'غير مسند', employee:'موظف', department:'قسم'})
export const movementLabels = Object.freeze({STOCK_ISSUE:'صرف من المخزون', STOCK_RECEIVE:'استلام كمية للمخزون', MERGE_TO_WAREHOUSE:'إرجاع إلى المخزون', GROUP_STOCK_RETURN:'إضافة مرتجع إلى المخزون', GROUP_STOCK_ISSUE:'صرف لمجموعة', CREATE:'إضافة أصل', UPDATE:'تعديل بيانات', ASSIGN:'تسليم عهدة', RETURN:'إرجاع عهدة', TRANSFER:'نقل عهدة', REPLACE:'استبدال', CONDITION:'تغيير الحالة', MAINTENANCE:'صيانة', GROUP_ADD:'إضافة إلى مجموعة', GROUP_REMOVE:'إزالة من مجموعة', GROUP_CREATE:'إنشاء مجموعة', GROUP_UPDATE:'تعديل مجموعة', GROUP_DELETE:'تعطيل مجموعة', TEMPLATE_ITEMS:'تعديل مكونات المجموعة', TEMPLATE_ISSUE:'إسناد نسخة من المجموعة', SETUP_ISSUE:'صرف المجموعة للمستلم', SETUP_RETURN:'إرجاع المجموعة إلى المخزون', COMPONENT_ADD:'إضافة مكون', COMPONENT_REMOVE:'إزالة مكون', COMPONENT_ALLOCATE:'تخصيص وحدة', COMPONENT_RETURN:'إرجاع مكون'})

export function createSimpleAssetService(client) {
  const item = async (url, options) => (await client.request(url, options)).item
  const write = (url, body, method = 'POST', key) => item(url, {method, body: {...body, clientRequestId: key ?? uuid()}})
  return {
    dashboard(filters = {}, signal) { return client.request(`${root}/dashboard?${query(filters)}`, {signal}) },
    // Asset custodians: all active employee login accounts, including ones that never signed in.
    people(search = '', page = 1, signal) { return client.request(`${root}/people?${query({search: search.trim(), page})}`, {signal}) },
    list(kind, filters = {}, signal) { return client.request(`${path(kind)}?${query(filters)}`, {signal}) },
    detail(kind, id, signal) { return item(path(kind, id), {signal}) },
    create(kind, body, key) { return write(path(kind), body, 'POST', key) },
    update(kind, id, body, key) { return write(path(kind, id), body, 'PATCH', key) },
    remove(kind, id, body = {}, key) { return write(path(kind, id), body, 'DELETE', key) },
    action(kind, id, action, body, key) { return write(`${path(kind, id)}/${action}`, body, 'POST', key) },
  }
}

export const simpleAssetService = createSimpleAssetService(httpClient)
