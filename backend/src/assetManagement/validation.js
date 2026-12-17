import {ApiError, fields, text, uuid} from '../management/validation.js'
export const conditions=['GOOD','FAULTY','UNDER_INSPECTION','UNREPAIRABLE']
export const statuses=['IN_USE','AVAILABLE','RESERVED','IN_MAINTENANCE','RETIRED']
// Arabic text for the rule failures users meet in the simple asset workflow; the frontend shows Arabic reasons
// instead of the generic "data changed" message. Untranslated rules keep their English text, which the UI hides.
export const arabicAssetMessages=Object.freeze({
 'Invalid asset-management input':'بيانات الأصل غير صالحة.',
 'Record not found':'السجل غير موجود أو تم حذفه.',
 'Asset not found':'الأصل غير موجود.',
 'Asset is deleted':'تم حذف هذا الأصل.',
 'Record has been deleted':'تم حذف هذا السجل.',
 'Record changed; refresh and try again':'تم تعديل السجل من مستخدم آخر. حدّث الصفحة وحاول مجددًا.',
 'Asset type is inactive':'نوع الأصل غير نشط.',
 'Choose an active reference':'العنصر المختار غير نشط أو غير موجود. اختر من القائمة مرة أخرى.',
 'Choose a custodian':'اختر الموظف أو القسم المستلم.',
 'Unassigned custody cannot include a custodian':'لا يمكن تحديد مستلم لأصل في المخزن.',
 'Employee and department do not match':'القسم المختار لا يخص هذا الموظف.',
 'This asset type requires a serial number':'هذا النوع يتطلب رقمًا تسلسليًا.',
 'Serial numbers are disabled for this asset type':'هذا النوع لا يستخدم أرقامًا تسلسلية.',
 'Multiple units cannot share one serial number; create a separate record for each device':'لا يمكن أن تشترك عدة وحدات في رقم تسلسلي واحد. أضف كل جهاز في سجل مستقل.',
 'Normalized serial is too long':'الرقم التسلسلي طويل جدًا.',
 'Stock records cannot have a device serial':'سجلات المخزون بالكمية لا تحمل رقمًا تسلسليًا.',
 'Category sequence is missing':'تسلسل أرقام هذا النوع غير مهيأ. احفظ إعدادات النوع مرة أخرى.',
 'Category number range exhausted':'نفدت أرقام الأصول لهذا النوع.',
 'Invalid prefix':'بادئة الرقم غير صالحة.',
 'Prefix must contain 1-12 uppercase letters/digits':'البادئة من 1 إلى 12 حرفًا إنجليزيًا كبيرًا أو رقمًا، وتبدأ بحرف.',
 'Prefix cannot change after IDs have been generated':'لا يمكن تغيير البادئة بعد إنشاء أرقام أصول بها.',
 'Use transfer for an assigned asset':'الأصل في عهدة بالفعل. استخدم النقل.',
 'Use transfer for an assigned group':'المجموعة في عهدة بالفعل. استخدم النقل.',
 'Change custody through the entire group or remove this member first':'هذا الأصل ضمن مجموعة. غيّر عهدة المجموعة كاملة أو أخرجه منها أولًا.',
 'Warehouse stock is unassigned; assign units from it instead':'هذا مخزون غير مسلَّم. سلّم عددًا من وحداته بدلًا من ذلك.',
 'Only working warehouse stock can be issued':'يمكن صرف المخزون السليم فقط.',
 'Add stock only to warehouse records':'تضاف الكميات إلى سجلات المخزن فقط.',
 'Add stock to the original warehouse record':'أضف الكمية إلى سجل المخزن الأصلي.',
 'Warehouse quantity limit reached':'تم بلوغ الحد الأقصى للكمية.',
 'Return custody and remove group membership before changing quantity':'أرجع العهدة وأخرج الأصل من المجموعة قبل تغيير الكمية.',
 'Finish maintenance before changing quantity':'أنهِ الصيانة قبل تغيير الكمية.',
 'Finish maintenance before choosing a return condition':'أنهِ الصيانة قبل اختيار حالة الإرجاع.',
 'Finish the existing maintenance job before leaving maintenance':'أنهِ أمر الصيانة الحالي أولًا.',
 'Confirm repair/inspection and include a note before returning to service':'أكّد الإصلاح أو الفحص واكتب ملاحظة قبل إعادة الأصل للخدمة.',
 'Return custody, remove group membership and finish maintenance before deleting':'أرجع العهدة وأخرج الأصل من المجموعة وأنهِ الصيانة قبل الحذف.',
 'Return group custody and remove its members before deleting':'أرجع عهدة المجموعة وأخرج مكوناتها قبل الحذف.',
 'Group is inactive':'المجموعة غير نشطة.',
 'Group membership changed; retry':'تغيّرت عضوية المجموعة. حدّث الصفحة وحاول مجددًا.',
 'Group allocation changed; refresh and retry':'تغيّرت مكونات المجموعة. حدّث الصفحة وحاول مجددًا.',
 'Group members must be ungrouped individual units':'أعضاء المجموعة يجب أن يكونوا وحدات فردية غير مضافة لمجموعة أخرى.',
 'Member custody conflicts with this group; return or transfer it first':'عهدة هذا الأصل تختلف عن عهدة المجموعة. أرجعه أو انقله أولًا.',
 'Asset is not a current member':'الأصل ليس ضمن هذه المجموعة.',
 'Old asset is not a current member':'الأصل القديم ليس ضمن هذه المجموعة.',
 'Replacement must be ungrouped and unassigned':'البديل يجب أن يكون في المخزن وخارج أي مجموعة.',
 'Group replacement requires individually tracked units':'الاستبدال داخل المجموعة يتطلب وحدات فردية.',
 'A group supports at most 200 components':'المجموعة تقبل 200 مكوّن كحد أقصى.',
 'A group component has insufficient working warehouse stock':'لا توجد كمية سليمة كافية في المخزن لأحد المكونات.',
 'Serialized stock cannot be split':'لا يمكن تقسيم وحدة تحمل رقمًا تسلسليًا.',
 'Choose unassigned warehouse stock':'اختر مخزونًا غير مسلَّم.',
 'Resolve this legacy retired/reserved state through its existing endpoint first':'هذا الأصل في حالة قديمة (مستبعد أو محجوز). عالجها من شاشة الأصل أولًا.',
 'Idempotency key already used for another request':'تم إرسال هذا الطلب من قبل ببيانات مختلفة. حدّث الصفحة وحاول مجددًا.',
 'Ticket not found':'البلاغ غير موجود.',
 'A group template has no custody; assign it to create an issued copy':'قالب المجموعة لا يُسند مباشرة. أنشئه ثم استخدم «إسناد المجموعة».',
 'This is a group template; edit its components or assign it':'هذه مجموعة قالب: عدّل مكوناتها أو أسندها لموظف أو قسم.',
 'Return every issued copy of this group before deleting it':'أرجع كل النسخ المسندة من هذه المجموعة قبل حذفها.',
 'Return condition does not belong to this group':'حالة الإرجاع تخص أصلًا ليس ضمن هذه المجموعة.',
 'Finish component maintenance before returning it':'أنهِ صيانة المكونات قبل إرجاع المجموعة.',
 'Confirm repair/inspection before returning a faulty unit as working':'أكّد الإصلاح أو الفحص واكتب ملاحظة قبل إرجاع وحدة معطلة كسليمة.',
 'Return must remove custody':'الإرجاع يلغي العهدة فقط.',
})
export const bad=(message='Invalid asset-management input',status=400)=>{throw new ApiError(status,arabicAssetMessages[message]??message)}
export const str=(max=160,required=false)=>(value)=>!required&&(value===undefined||value==='')?'':max>160?longText(value,max):text(value,max)
export const id=(value)=>value===undefined||value===null?null:uuid(value)
function longText(value,max){if(typeof value!=='string')bad();const result=value.trim().normalize('NFC');if(!result||result.length>max||[...result].some(c=>(c.charCodeAt(0)<32&&!['\n','\r','\t'].includes(c))||c.charCodeAt(0)===127))bad();return result}
export const reqId=(value)=>uuid(value)
export const integer=(min=0,max=1000000,fallback=0)=>(value)=>{if(value===undefined)return fallback;if(!Number.isSafeInteger(value)||value<min||value>max)bad();return value}
export const choice=(values,fallback)=>(value)=>{value??=fallback;if(value===null&&fallback===null)return null;if(!values.includes(value))bad();return value}
export const boolean=(value)=>{if(value===undefined)return true;if(typeof value!=='boolean')bad();return value}
export const day=(value)=>{if(value===undefined||value===null)return null;if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)bad();return value}
export const money=(value)=>{if(value==null)return null;if(typeof value!=='string'||!/^\d{1,12}(\.\d{1,2})?$/.test(value))bad();return value}
export function input(body,spec){fields(body,[...Object.keys(spec),'clientRequestId']);if(typeof body.clientRequestId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(body.clientRequestId))bad('clientRequestId is required');const out={clientRequestId:body.clientRequestId};for(const [key,validate]of Object.entries(spec))out[key]=validate(body[key]);return out}
export function filters(query,extra=[]){if(!query||typeof query!=='object'||Array.isArray(query)||Object.keys(query).some(k=>!['search','page','pageSize','from','to',...extra].includes(k)))bad();for(const value of Object.values(query))if(typeof value!=='string')bad();const number=(value,fallback,max)=>{if(value===undefined)return fallback;if(!/^[1-9]\d*$/.test(value)||Number(value)>max)bad();return Number(value)};const from=day(query.from),to=day(query.to);if(from&&to&&from>to)bad();if(query.format&&!['csv','xlsx','pdf'].includes(query.format))bad();return {...query,search:query.search??'',page:number(query.page,1,1000000),pageSize:number(query.pageSize,25,100),from,to}}
export function normalizedSerial(value){return value.normalize('NFKC').trim().toUpperCase().replace(/\s+/g,'')}
export function assertServiceable(asset){if(asset.technical_condition!=='GOOD'||asset.operational_status!=='AVAILABLE'||asset.workstation_id||asset.custodian_type!=='none'||(asset.quantity??1)!==1)bad('Choose one individually tracked available unit',409)}
