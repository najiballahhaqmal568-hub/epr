// Local, isolated profile. Enter a cash partner using the Jalali picker, then change today's rate.
import assert from 'node:assert/strict'
import { localApp } from './local-app.mjs'

const app = await localApp()
const { page } = app
const errors = []
page.on('pageerror', error => errors.push(error.message))
try {
  await page.clock.setFixedTime(new Date(2026, 8, 29, 14, 30))
  const { start, before } = await page.evaluate(async () => {
    const { db } = await import('/src/db.ts')
    const { addExpense } = await import('/src/lib/ops.ts')
    const { addCalendarDays } = await import('/src/lib/format.ts')
    const date = offset => addCalendarDays(Date.now(), offset)
    await db.settings.put({ key: 'partnershipStart', value: date(-10) })
    await db.cashMovements.add({ type: 'openingSet', amount: 50000, date: date(-10) })
    await db.suppliers.add({ kind: 'partner', name: 'مالک', capital: 50000, share: 100, balance: 0 })
    for (const [offset, amount] of [[-3, 10000], [-2, 1000], [0, 2000]]) {
      await addExpense({ date: date(offset), categoryName: 'کرایه', type: 'business', amount })
    }
    return { start: date(-2), before: date(-3) }
  })
  await page.getByRole('navigation').getByRole('button', { name: 'بیشتر', exact: true }).click()
  await page.getByRole('button').filter({ hasText: 'راپورها' }).first().click()
  await page.getByRole('heading', { name: 'راپورها' }).waitFor()
  await page.getByRole('button', { name: /بازکردن/ }).first().click()
  await page.getByRole('button', { name: /شریک جدید/ }).click()
  const modal = page.locator('dialog[open]')
  await modal.getByLabel(/نام شریک/).fill('شریک آزمایشی')
  await modal.getByLabel(/فیصدی سهم از مفاد/).fill('۱۷٫۵')
  await modal.getByLabel(/سرمایهٔ آغاز شراکت/).fill('10000')
  await modal.getByRole('checkbox').check()
  const dateChoice = modal.getByLabel(/شروع سهم در مفاد/)
  assert.equal(await dateChoice.inputValue(), 'today')
  await dateChoice.selectOption('custom')
  const save = modal.getByRole('button', { name: 'ذخیره', exact: true })
  assert.equal(await save.isEnabled(), false)
  const day = modal.getByLabel(/روز شروع سهم/)
  await day.selectOption(String(start))
  await save.click()
  await modal.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: /اصلاح فیصدی سهم.*۱۷/ }).click()
  const rateChoice = modal.getByLabel('شروع فیصدی نو')
  await rateChoice.selectOption('custom')
  assert.equal(await day.locator(`option[value="${before}"]`).evaluate(option => option.disabled), true)
  await rateChoice.selectOption('today')
  await modal.getByLabel(/فیصدی نو \*/).fill('20')
  await modal.getByRole('button', { name: 'ذخیرهٔ فیصدی' }).click()
  await modal.waitFor({ state: 'hidden' })
  await page.getByText('تاریخچهٔ تغییر فیصدی').click()
  await page.getByText(/از ۱۷٫۵٪ به ۲۰٪/).waitFor()
  await page.getByRole('button', { name: /حساب سال شراکت/ }).click()
  await modal.getByText(/سهم: .{0,3}۵۷۵ ؋/).waitFor()
  await modal.getByRole('button', { name: 'بستن', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'خانه', exact: true }).click()
  const card = page.getByRole('article', { name: 'شریک آزمایشی' })
  await card.getByText(/فیصدی فعلی از/).waitFor()
  assert.match(await card.innerText(), /۳٬۰۰۰ ؋/)
  assert.match(await card.innerText(), /۵۷۵ ؋/)
  assert.deepEqual(errors, [])
  console.log('PASS: Jalali join date, disabled earlier dates, share history, dashboard and settlement')
} finally {
  await app.close()
}
