// Fixed-point math preserves the scheduler's eight decimal places across repeated updates.
const scale = 100000000n
export function units(value) {
  if (!/^-?\d{1,12}(\.\d{1,8})?$/.test(String(value))) return null
  const [whole, fraction = ''] = String(value).replace('-', '').split('.')
  return (
    (String(value).startsWith('-') ? -1n : 1n) * (BigInt(whole) * scale + BigInt(fraction.padEnd(8, '0')))
  )
}
export function decimal(n) {
  const abs = n < 0n ? -n : n
  return (n < 0n ? '-' : '') + abs / scale + '.' + String(abs % scale).padStart(8, '0')
}
export const amountText = (n) => decimal(n).replace(/\.?0+$/, '')

export function forecast(rx, now, stock = rx.stock) {
  const remaining = units(stock?.remaining)
  const per = units(rx.quantity)
  if (
    rx.discontinued ||
    stock?.status !== 'tracking' ||
    remaining === null ||
    remaining < 0n ||
    !per ||
    per < 0n ||
    !rx.instants?.length ||
    !rx.instants.every((t, i, a) => Number.isSafeInteger(t) && (!i || t > a[i - 1]))
  )
    return null
  const future = rx.instants.filter((t) => t > now)
  const doses = Number(remaining / per > BigInt(future.length) ? BigInt(future.length) : remaining / per)
  const firstShort = future[doses] ?? null
  const depletion = doses && remaining === per * BigInt(doses) ? future[doses - 1] : null
  const until = firstShort ?? future.at(-1) ?? now
  return {
    doses,
    planned: future.length,
    firstShort,
    depletion,
    durationMs: until - now,
    covers: !firstShort,
    soon: !!firstShort && firstShort - now <= stock.hours * 3600000,
  }
}
