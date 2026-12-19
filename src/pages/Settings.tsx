import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'
import { downloadBackupNow, noteBackupDone, readLastBackupAt } from '../lib/backupReminder'
import { fmtDateShort } from '../lib/format'
import { exportBackup, importBackup, type BackupImportMode } from '../lib/ops'
import { hasPendingCloudRestore, syncNow } from '../lib/sync'
import { Card } from '../components/ui'
import DangerCard from './settings/DangerCard'
import ServerCard from './settings/ServerCard'
import AccountCard from './settings/AccountCard'
import PinCard from './settings/PinCard'
import FontSizeCard from './settings/FontSizeCard'
import DisplayModeCard from './settings/DisplayModeCard'
import ReminderCard from './settings/ReminderCard'
import IntegrityCard from './settings/IntegrityCard'
import YearStartCard from './settings/YearStartCard'
import SyncDetails from '../components/SyncDetails'

export type SettingsSection = 'all' | 'account' | 'backup' | 'reminders' | 'app' | 'year' | 'integrity' | 'danger'

export default function Settings({
  onBack,
  isStaff,
  onLogout,
  section = 'all'
}: {
  onBack?: () => void
  isStaff?: boolean
  onLogout?: () => void
  section?: SettingsSection
}) {
  const mergeFileRef = useRef<HTMLInputElement>(null)
  const replaceFileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const lastBackupAt = useLiveQuery(readLastBackupAt, [])
  const [requested, setRequested] = useState<number | null>(null)
  const showBackup = !isStaff && (section === 'all' || section === 'backup')
  const copies = useLiveQuery(async () => {
    const profile = (await db.settings.get('cachedProfile'))?.value as { role?: string; shop_id?: string } | undefined
    if (profile?.role !== 'owner' || !profile.shop_id || !showBackup) return []
    return db.recoveryCopies.where('shopId').equals(profile.shop_id).reverse().toArray()
  }, [section, isStaff])
  const [restoreBusy, setRestoreBusy] = useState(false)
  const show = (...sections: SettingsSection[]) => section === 'all' || sections.includes(section)
  const titles: Record<SettingsSection, string> = {
    all: 'تنظیمات',
    account: 'همگام‌سازی و حساب کاربری',
    backup: 'بکاپ و بازیابی',
    reminders: 'یادآوری‌ها',
    app: 'تنظیمات اپ',
    year: 'شروع سال مالی',
    integrity: 'کنترل حساب‌ها',
    danger: 'منطقهٔ خطر'
  }

  function downloadJson(json: string, filename: string) {
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  async function backup() {
    try {
      const started = Date.now()
      await downloadBackupNow()
      setRequested(started)
    } catch (error) {
      setMsg(String(error))
    }
  }

  async function restore(file: File, mode: BackupImportMode) {
    if (mode === 'merge') {
      if (!confirm('ادغام امن معلومات فعلی موبایل و سرور را نگه می‌دارد و فقط موارد گمشدهٔ بکاپ را اضافه می‌کند. ادامه می‌دهید؟')) return
    } else {
      const confirmed = confirm(
        'خطر: این بکاپ جای تمام معلومات فعلی سرور و همهٔ موبایل‌ها را می‌گیرد. یک بکاپ اضطراری هم خودکار دانلود می‌شود. برای ادامه «تأیید» را بزنید.'
      )
      if (!confirmed) {
        setMsg('جایگزینی لغو شد؛ هیچ معلوماتی تغییر نکرد.')
        return
      }
    }
    setRestoreBusy(true)
    setMsg('⏳ در حال برگرداندن بکاپ...')
    try {
      const json = await file.text()
      if (mode === 'replace') {
        // Pull once before the destructive restore so the emergency download
        // contains the latest cloud copy visible to this device. After a
        // failed attempt, ordinary sync is intentionally blocked; the local
        // copy is already the selected backup and can be retried safely.
        if (!(await hasPendingCloudRestore())) await syncNow(true)
        downloadJson(
          await exportBackup(),
          `atel-emergency-before-cloud-restore-${new Date().toISOString().slice(0, 10)}.json`
        )
      }
      const restored = await importBackup(json, mode)
      setMsg(
        mode === 'merge'
          ? restored.cloudSynced
            ? '✅ بکاپ به شکل امن ادغام شد؛ معلومات فعلی سرور نگه داشته شد.'
            : 'بکاپ در این دستگاه وارد شد؛ همگام‌سازی هنوز کامل نشده است. وضعیت همگام‌سازی را بررسی کنید.'
          : '✅ بکاپ جای معلومات سرور را گرفت. موبایل‌های دیگر در همگام‌سازی بعدی خودکار تازه می‌شوند.'
      )
    } catch (e) {
      setMsg(`❌ خطا: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setRestoreBusy(false)
    }
  }

  return (
    <div className="p-4">
      <div className="page-heading">
        <div><h1>{titles[section]}</h1></div>
        {onBack && <button onClick={onBack} className="customers-back">برگشت</button>}
      </div>

      {show('account') && <SyncDetails />}
      {show('account') && <AccountCard isStaff={isStaff} onLogout={onLogout} />}
      {show('account') && !isStaff && <ServerCard />}
      {show('reminders') && <ReminderCard />}
      {show('app') && <FontSizeCard />}
      {show('app') && <DisplayModeCard />}
      {show('app') && !isStaff && <PinCard />}
      {show('year') && !isStaff && <YearStartCard />}
      {show('integrity') && !isStaff && <IntegrityCard />}

      {show('backup') && !isStaff && (
        <>
          <Card>
            <p className="mb-1 font-bold text-slate-800">بکاپ اطلاعات</p>
            <p className="mb-3 text-sm text-slate-500">
              هر چند روز یک بار بکاپ بگیرید تا اگر موبایل گم یا خراب شد، اطلاعات از بین نرود.
            </p>
            <p className="mb-3 text-sm font-bold text-slate-700">
              {lastBackupAt === undefined ? '' : lastBackupAt > 0 ? `آخرین بکاپ: ${fmtDateShort(lastBackupAt)}` : 'هنوز بکاپ نگرفته‌اید.'}
            </p>
            <button onClick={backup} className="w-full rounded-xl bg-[var(--action)] py-3 font-bold text-white">
              دانلود فایل بکاپ
            </button>
            {requested !== null && <div className="mt-3 text-sm">
              <p>پس از دیدن فایل در پوشهٔ دانلود، ذخیره شدن آن را تأیید کنید.</p>
              <button className="min-h-12 font-bold text-teal-800" onClick={async () => {
                await noteBackupDone(requested)
                setRequested(null)
              }}>فایل ذخیره شد</button>
              <button className="mx-4 min-h-12" onClick={() => setRequested(null)}>دانلود نشد</button>
            </div>}
            {!!copies?.length && <div className="mt-3 text-sm">
              <p>نسخه‌های پیش از جایگزینی در همین موبایل محفوظ است. پیش از ادغام، سندهای ارسال‌نشده را جداگانه بررسی کنید.</p>
              {copies.map(copy => <button className="block min-h-12 font-bold" key={copy.id}
                onClick={() => downloadJson(copy.json, 'atel-recovery-' + copy.savedAt + '.json')}>
                دانلود نسخهٔ قبلی · {new Date(copy.savedAt).toLocaleString('fa-AF')}
              </button>)}
            </div>}
          </Card>

          <Card>
            <p className="mb-1 font-bold text-slate-800">برگرداندن بکاپ</p>
            <p className="mb-3 text-sm text-slate-500">
              حالت امن معلومات فعلی موبایل و سرور را نگه می‌دارد و فقط موارد گمشدهٔ بکاپ را اضافه می‌کند.
            </p>
            <button
              disabled={restoreBusy}
              onClick={() => mergeFileRef.current?.click()}
              className="w-full rounded-xl bg-[var(--action-tint)] py-3 font-bold text-[var(--action)] disabled:opacity-40"
            >
              ادغام امن بکاپ (پیشنهادی)
            </button>
            <input
              ref={mergeFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void restore(f, 'merge')
                e.target.value = ''
              }}
            />
            <div className="my-3 border-t border-slate-200" />
            <p className="mb-3 text-sm text-red-600">
              فقط وقتی بکاپ باید نسخهٔ رسمی همهٔ موبایل‌ها شود: معلومات فعلی سرور پاک و با بکاپ عوض می‌شود.
            </p>
            <button
              disabled={restoreBusy}
              onClick={() => replaceFileRef.current?.click()}
              className="w-full rounded-xl bg-red-50 py-3 font-bold text-red-700 disabled:opacity-40"
            >
              جایگزینی سرور و همهٔ موبایل‌ها
            </button>
            <input
              ref={replaceFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void restore(f, 'replace')
                e.target.value = ''
              }}
            />
          </Card>
        </>
      )}

      {show('danger') && !isStaff && <DangerCard />}

      {msg && <p className="mt-3 rounded-xl bg-white p-3 text-sm">{msg}</p>}

      <p className="mt-6 text-center text-xs text-slate-400">فروشگاه اتل — سیستم مدیریت</p>
    </div>
  )
}
