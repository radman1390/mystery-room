// یادآوریِ «راهنما را دیدم» — برای هر مرورگر، نه هر تب
const SEEN_KEY = 'mystery-room:guide-seen'

export function guideWasSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markGuideSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1')
  } catch {
    /* حافظهٔ مرورگر در دسترس نیست */
  }
}
