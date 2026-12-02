export const focusTime = page => page.getByRole('button', { name: /^调整专注时长/ })

/** Use the real keyboard control in the compact preparation picker. Active-session
 * editing still has its explicit numeric field and apply description. */
export async function setPickerMinutes(picker, minutes) {
  const input = picker.locator('#custom-minutes')
  if (await input.count()) { await input.fill(String(minutes)); return }
  const ruler = picker.getByRole('slider')
  const min = Number(await ruler.getAttribute('aria-valuemin'))
  const max = Number(await ruler.getAttribute('aria-valuemax'))
  if (!Number.isInteger(minutes) || minutes < min || minutes > max) throw new RangeError(`Choose ${min}–${max} whole minutes`)
  const fromEnd = max - minutes < minutes - min
  const steps = fromEnd ? max - minutes : minutes - min
  await ruler.press(fromEnd ? 'End' : 'Home')
  for (let index = 0; index < Math.floor(steps / 5); index++) await ruler.press(fromEnd ? 'PageDown' : 'PageUp')
  for (let index = 0; index < steps % 5; index++) await ruler.press(fromEnd ? 'ArrowLeft' : 'ArrowRight')
}

export async function applyPickerMinutes(picker) {
  const compact = picker.getByRole('button', { name: '完成时长调整', exact: true })
  if (await compact.count()) await compact.click()
  else await picker.getByRole('button', { name: '用这个时长', exact: true }).click()
  await picker.waitFor({ state: 'hidden' })
}

export async function prepareMinutes(page, minutes) {
  await focusTime(page).click()
  const picker = page.getByRole('dialog')
  await setPickerMinutes(picker, minutes)
  await applyPickerMinutes(picker)
}
