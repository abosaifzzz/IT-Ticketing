import { uuid } from '../../../lib/uuid'
import { CircleUserRound, UserRoundPlus } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { authService } from '../../../services/auth/authService'
import { useApiQuery } from '../../../services/http/useApiQuery'
import { employeeTicketService as service } from '../../../services/tickets/employeeTicketService'
import { ANYDESK_ERROR, normalizeAnydeskId } from '../../../services/tickets/anydesk'

const emptyItems = []

// Searchable list of other active employee accounts (name + department only) for "on behalf" tickets.
function ColleaguePicker({ selected, onSelect, disabled }) {
  const listId = useId()
  const inputRef = useRef(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const colleagues = useApiQuery(JSON.stringify(['colleagues', search.trim(), page]), (signal) => service.colleagueOptions(search, page, signal))
  const items = colleagues.data?.items ?? emptyItems
  const pageSize = colleagues.data?.pageSize ?? 25
  const total = colleagues.data?.total ?? 0
  const choose = (employee) => { onSelect(employee); setOpen(false); setActiveIndex(-1) }
  const clear = () => { onSelect(null); setSearch(''); setPage(1); setActiveIndex(-1); setOpen(true); inputRef.current?.focus() }
  const onKeyDown = (event) => {
    if (event.key === 'Escape') { setOpen(false); return }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setOpen(true)
      if (items.length) setActiveIndex((index) => event.key === 'ArrowDown' ? (index + 1) % items.length : (index <= 0 ? items.length - 1 : index - 1))
    }
    if (event.key === 'Enter' && open && activeIndex >= 0 && items[activeIndex]) { event.preventDefault(); choose(items[activeIndex]) }
  }
  return <div className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
    <label htmlFor={`${listId}-input`} className="field-label">اسم الموظف صاحب المشكلة *</label>
    <div className="flex gap-2"><input ref={inputRef} id={`${listId}-input`} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open && colleagues.status === 'ready' ? listId : undefined} aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined} autoComplete="off" maxLength={200} value={selected ? selected.fullName : search} onChange={(event) => { setSearch(event.target.value); onSelect(null); setPage(1); setActiveIndex(-1); setOpen(true) }} onFocus={() => setOpen(true)} onKeyDown={onKeyDown} disabled={disabled} className="field-input min-w-0" placeholder="ابحث بالاسم واختر من النتائج" required />{(selected || search) && <Button type="button" variant="secondary" disabled={disabled} onClick={clear} aria-label="مسح اختيار الموظف">مسح</Button>}</div>
    {open && !disabled && <div className="absolute inset-x-0 top-full z-30 mt-2 rounded-xl border border-border bg-surface p-2 shadow-xl">
      {colleagues.status === 'loading' && <p role="status" className="p-3 text-sm text-muted">جارٍ البحث عن الموظفين...</p>}
      {colleagues.error && <div className="p-3"><p role="alert" className="text-sm text-red-700 dark:text-red-300">{colleagues.error.message}</p><Button type="button" variant="secondary" className="mt-2" onClick={() => colleagues.refresh()}>إعادة المحاولة</Button></div>}
      {colleagues.status === 'ready' && <><ul id={listId} role="listbox" aria-label="نتائج البحث عن الموظفين" className="max-h-64 overflow-y-auto">{items.map((employee, index) => <li key={employee.id} id={`${listId}-${index}`} role="option" aria-selected={selected?.id === employee.id} className={activeIndex === index ? 'rounded-lg bg-primary-50 dark:bg-primary-900/30' : ''}><button type="button" tabIndex={-1} className="w-full rounded-lg p-3 text-right text-sm text-ink hover:bg-primary-50 focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-primary-900/30" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(employee)}><strong className="block">{employee.fullName}</strong><span className="text-xs text-muted">{employee.departments.map((item) => item.name).join('، ') || 'لم يحدد قسمه بعد'}</span></button></li>)}</ul>{!items.length && <p className="p-3 text-sm text-muted">لا توجد نتائج مطابقة.</p>}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"><Button type="button" variant="secondary" disabled={page <= 1} onClick={() => { setPage(page - 1); setActiveIndex(-1) }}>السابق</Button><span className="text-xs text-muted">صفحة {page} · {total} موظف</span><Button type="button" variant="secondary" disabled={page * pageSize >= total} onClick={() => { setPage(page + 1); setActiveIndex(-1) }}>التالي</Button></div>
      </>}
    </div>}
  </div>
}

export function CreateTicketApi() {
  const navigate = useNavigate()
  const [reportFor, setReportFor] = useState('self')
  const [colleague, setColleague] = useState(null)
  const [form, setForm] = useState({ category: '', subcategory: '', departmentId: '', description: '', anydeskId: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const request = useRef(null)
  const options = useApiQuery('employee-ticket-options', (signal) => service.options(signal))
  const profile = useApiQuery('employee-ticket-profile', (signal) => authService.profile(signal))
  const categories = options.data?.categories ?? []
  const category = categories.find((item) => item.id === form.category)
  const ownDepartments = (profile.data?.departments ?? []).filter((item) => item.isActive)
  const onBehalf = reportFor === 'other'
  // A colleague without a recorded department may be filed under any active department.
  const departments = onBehalf ? (colleague ? (colleague.departments.length ? colleague.departments : (options.data?.departments ?? []).filter((item) => item.isActive !== false)) : []) : ownDepartments
  const chooseDepartment = onBehalf ? departments.length > 1 || (colleague && !colleague.departments.length) : departments.length > 1
  const ownProfileReady = ownDepartments.length > 0
  const change = (event) => setForm((old) => ({ ...old, [event.target.name]: event.target.value, ...(event.target.name === 'category' ? { subcategory: '' } : {}) }))
  const switchReportFor = (value) => { setReportFor(value); setColleague(null); setForm((old) => ({ ...old, departmentId: '' })); setError('') }
  const selectColleague = (employee) => { setColleague(employee); setForm((old) => ({ ...old, departmentId: '' })); setError('') }
  const submit = async (event) => {
    event.preventDefault()
    if (lock.current) return
    if (onBehalf && !colleague) { setError('ابحث عن الموظف صاحب المشكلة واختره من القائمة.'); return }
    if (!form.category || !departments.length || (chooseDepartment && !departments.some((item) => item.id === form.departmentId))) {
      setError(onBehalf ? 'اختر تصنيف العطل وقسم الموظف.' : 'اختر تصنيف العطل وقسمًا نشطًا من ملفك الشخصي.'); return
    }
    const anydesk = normalizeAnydeskId(form.anydeskId)
    if (!anydesk.valid) { setError(ANYDESK_ERROR); return }
    const subcategoryName = category?.subcategories?.find((item) => item.id === form.subcategory)?.name
    const payload = { category: form.category, subcategory: form.subcategory, description: form.description, titleFallback: [category?.name, subcategoryName].filter(Boolean).join(' — '), ...(chooseDepartment ? { departmentId: form.departmentId } : {}), ...(anydesk.value ? { anydeskId: anydesk.value } : {}), ...(onBehalf ? { reportFor, reporterUserId: colleague.id } : {}) }
    const fingerprint = JSON.stringify(payload)
    lock.current = true; setBusy(true); setError('')
    try {
      if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, key: uuid() }
      await service.create(payload, request.current.key); navigate('/employee', { replace: true, state: { ticketSubmitted: true } }) }
    catch (failure) { setError(failure.message); if (failure.status === 400) { profile.refresh(); if (onBehalf) setColleague(null) } }
    finally { lock.current = false; setBusy(false) }
  }
  if (options.status === 'loading' || profile.status === 'loading') return <p role="status" className="content-card">جارٍ تحميل بيانات الطلب...</p>
  if (options.error || profile.error) return <section className="content-card"><p role="alert">{options.error?.message ?? profile.error?.message}</p><Button type="button" onClick={() => { options.refresh(); profile.refresh() }}>إعادة المحاولة</Button></section>
  const choice = (value, Icon, title, hint) => <label className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition ${reportFor === value ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20' : 'border-border bg-canvas'}`}><input type="radio" name="reportFor" value={value} checked={reportFor === value} onChange={() => switchReportFor(value)} className="mt-1 accent-primary-600" /><Icon size={21} className="shrink-0 text-primary-500" aria-hidden="true" /><span><strong className="block text-sm text-ink">{title}</strong><small className="mt-1 block leading-5 text-muted">{hint}</small></span></label>
  return <div className="mx-auto max-w-4xl"><div className="page-heading"><div><p className="eyebrow">طلبات الدعم</p><h1>إنشاء طلب جديد</h1><p>الطلب الشخصي هو الاختيار الافتراضي. يمكنك تغييره إذا كنت تسجل الطلب بالنيابة عن موظف آخر.</p></div></div>
    {error && <p role="alert" className="content-card mb-4 text-red-700 dark:text-red-300">{error}</p>}
    <form className="content-card" onSubmit={submit} aria-busy={busy} noValidate>
      <fieldset disabled={busy}><legend className="field-label">هذا الطلب يخص</legend><div className="mt-3 grid gap-3 sm:grid-cols-2">
        {choice('self', CircleUserRound, 'طلب شخصي', 'المشكلة تخصني أنا')}
        {choice('other', UserRoundPlus, 'بالنيابة عن موظف آخر', 'أنا أسجل المشكلة لموظف آخر')}
      </div></fieldset>
      <div className="mt-6 rounded-2xl border border-border bg-canvas p-4 sm:p-5">
        <h2 className="text-base font-extrabold text-ink">{onBehalf ? 'بيانات الموظف صاحب المشكلة' : 'بيانات مقدم الطلب'}</h2>
        <p className="mt-1 text-xs leading-6 text-muted">{onBehalf ? 'يظهر الطلب في «طلباتي» لديك ولدى الموظف المختار، ويستطيع كلاكما متابعته.' : 'يُسجل هذا الطلب باسم حسابك الشخصي.'}</p>
        {onBehalf
          ? <div className="form-grid mt-5"><ColleaguePicker selected={colleague} onSelect={selectColleague} disabled={busy} />
            {!chooseDepartment && <label><span className="field-label">القسم</span><input className="field-input" value={departments[0]?.name ?? ''} placeholder="يظهر بعد اختيار الموظف" readOnly aria-readonly="true" /></label>}
            {chooseDepartment && <label><span className="field-label">القسم *</span><select name="departmentId" className="field-input" value={form.departmentId} onChange={change} disabled={busy} required aria-describedby={colleague && !colleague.departments.length ? 'colleague-department-hint' : undefined}><option value="">اختر القسم</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
              {colleague && !colleague.departments.length
                ? <span id="colleague-department-hint" className="mt-1 block text-xs text-muted">لم يحدد هذا الموظف قسمه بعد؛ سيُحفظ القسم الذي تختاره في ملفه الشخصي.</span>
                : <span className="mt-1 block text-xs text-muted">الأقسام المسجلة في ملف الموظف فقط.</span>}</label>}
          </div>
          : <div className="form-grid mt-5"><label><span className="field-label">الاسم</span><input className="field-input" value={profile.data?.fullName ?? ''} readOnly /></label><label><span className="field-label">اسم المستخدم</span><input className="field-input" value={profile.data?.username ?? ''} dir="ltr" readOnly /></label><label><span className="field-label">رقم الهاتف</span><input className="field-input" value={profile.data?.phone ?? ''} dir="ltr" readOnly /></label>
            {departments.length === 1 && <label><span className="field-label">القسم</span><input className="field-input" value={departments[0].name} readOnly /></label>}
            {departments.length > 1 && <label><span className="field-label">القسم *</span><select name="departmentId" className="field-input" value={form.departmentId} onChange={change} disabled={busy} required><option value="">اختر القسم</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
          </div>}
        {!ownProfileReady && <p role="alert" className="mt-4 text-red-700 dark:text-red-300">لا يوجد قسم نشط في ملفك الشخصي. <Link className="underline" to="/profile">صحح ملفك الشخصي</Link> قبل إنشاء الطلب.</p>}
      </div>
      <div className="form-grid mt-6"><label><span className="field-label">تصنيف العطل *</span><select className="field-input" name="category" value={form.category} onChange={change} disabled={busy} required><option value="">اختر التصنيف</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className={!category ? 'dependent-field-disabled' : undefined}><span className="field-label">التصنيف الفرعي</span><select className="field-input" name="subcategory" value={form.subcategory} onChange={change} disabled={!category || busy}><option value="">{category ? 'بدون تصنيف فرعي' : 'اختر التصنيف أولًا'}</option>{category?.subcategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
      <label className="mt-5 block sm:max-w-sm"><span className="field-label">معرّف AnyDesk — اختياري</span><input className="field-input" name="anydeskId" value={form.anydeskId} onChange={change} disabled={busy} dir="ltr" inputMode="text" autoComplete="off" maxLength={64} placeholder="123 456 789" aria-describedby="anydesk-hint" /><span id="anydesk-hint" className="mt-1 block text-xs text-muted">{onBehalf ? 'إن كان برنامج AnyDesk مثبتًا على جهاز الموظف، اكتب الرقم الظاهر فيه ليتمكن فريق الدعم من الاتصال بالجهاز عن بُعد.' : 'إن كان برنامج AnyDesk مثبتًا على جهازك، اكتب الرقم الظاهر فيه ليتمكن فريق الدعم من الاتصال بجهازك عن بُعد.'}</span></label>
      <label className="mt-5 block"><span className="field-label">تفاصيل المشكلة — اختياري</span><textarea className="field-textarea" name="description" value={form.description} onChange={change} disabled={busy} maxLength={4000} /></label>
      <div className="mt-5 flex flex-wrap gap-3"><Button type="submit" disabled={busy || !ownProfileReady}>{busy ? 'جارٍ إرسال الطلب...' : 'إرسال الطلب'}</Button><Button type="button" variant="secondary" onClick={() => navigate('/employee')}>إلغاء</Button></div>
    </form>
  </div>
}
